import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createUnplugin, type UnpluginOptions } from 'unplugin';
import * as ts from 'typescript';
import { textCallsResolve, type AnalysisError, type ValidationMode } from '@djodjonx/neosyringe-core/analyzer';
import { checkTypeScript, SUPPORTED_TYPESCRIPT, unsupportedTypeScriptMessage } from '@djodjonx/neosyringe-core/context';
import { resolveDebugFlag, resolveTestOverridesFlag } from '@djodjonx/neosyringe-core/generator';
import { canonicalPath, releaseGraphCache } from './analysisCache';
import { usageErrorsAtBuildEnd, type BuildEndUsageReport } from './buildEndUsages';
import { unsupportedRollupPlugin } from './bundlerSupport';
import { firstLocation, formatBuildErrors, isNeoBuildError, type BuildLocation } from './buildErrors';
import { callsCanReachNeoSyringe, hasNeoSyringeMarkers, type FilterMemo } from './markerUtils';
import { restoreBundle, type FoldedModule } from './foldedMap';
import { lazyOnce } from './lazy';
import {
  applyWatchChange,
  closeProjectSession,
  moduleExtension,
  liveSession,
  normalizeModuleId,
  plainJavaScriptExtension,
  programFileName,
  refusedScriptExtension,
  revalidateSessions,
  runCompilationSession,
  sessionStateKey,
  shouldTransformId,
  trackSourceText,
  type SessionState,
} from './session';

/** Options accepted by every bundler entry point (`.vite()`, `.rollup()`, `.webpack()`, `.esbuild()`). */
export interface NeoSyringePluginOptions {
  /**
   * Whether generated containers embed `_graph`/`_dependencyGraph` debug data.
   * Defaults to `false`: only an explicit `true` embeds it. Forced to `false` whenever
   * `process.env.NODE_ENV === 'production'`, with no way to override that —
   * see resolveDebugFlag in @djodjonx/neosyringe-core.
   */
  debug?: boolean;
  /**
   * When true, serves a graph visualization at /__neosyringe/ on the Vite dev-server.
   * Only active during development (Vite serve mode). Has no effect in production builds
   * or with non-Vite bundlers.
   */
  devtools?: boolean;
  /**
   * tsconfig to compile with. Resolved from the bundler root (Vite `root`, webpack/Rspack `context`,
   * esbuild `absWorkingDir`; Rollup: working directory). When omitted, the nearest tsconfig.json from that root.
   */
  project?: string;
  /**
   * Drives the buildEnd usage check only.
   * `strict` reports an unknown NeoSyringe receiver as an error.
   * `compatible` reports that same case as a warning and does not fail the build.
   * Defaults to `strict`.
   * The transform-time Analyzer in session.ts stays strict.
   */
  validation?: ValidationMode;
  /**
   * Enables container.override() / clearOverrides() in the generated container.
   * Defaults to false. Refused when NODE_ENV is production.
   * The flag is fixed at build time; generated code does not read process.
   */
  testOverrides?: boolean;
  /**
   * Adds the optional production observation to every generated container: `observe(sink)` and `stateSnapshot()`, and a
   * start and an end event around each construct, initialize step and dispose. Defaults to false: the output then has no
   * observation code and reads no clock. Unlike `debug` and `testOverrides` it is allowed when NODE_ENV is production,
   * since production is what it is for. The flag is fixed at build time; generated code does not read process.
   */
  observation?: boolean;
}

function ensureFilterMemo(state: SessionState): FilterMemo {
  const existing = state.filterMemo;
  if (existing) return existing;
  const created: FilterMemo = {
    entries: new Map(),
    onParse() {
      state.filterParses = (state.filterParses ?? 0) + 1;
    },
  };
  state.filterMemo = created;
  return created;
}

/** True when the hook context says the build is a watch build (Rollup and Vite: `this.meta.watchMode`). */
function isWatchBuild(context: object | undefined): boolean {
  if (typeof context !== 'object' || context === null || !('meta' in context)) return false;
  const meta = context.meta;
  return typeof meta === 'object' && meta !== null && 'watchMode' in meta && meta.watchMode === true;
}

/** The Vite 6+ environment name of a hook context, when there is one. */
function environmentName(context: object | undefined): string | undefined {
  if (typeof context !== 'object' || context === null || !('environment' in context)) return undefined;
  const environment = context.environment;
  return typeof environment === 'object' && environment !== null && 'name' in environment && typeof environment.name === 'string'
    ? environment.name
    : undefined;
}

/**
 * The devtools module holds the HTTP middleware and, through it, the HTML renderer of `@djodjonx/neosyringe-ui`.
 * Nothing needs it before a Vite dev server serves the devtools, so it is a separate chunk loaded on the first
 * `configureServer` that asks for it.
 */
const loadDevtools = lazyOnce(() => import('./devtools'));

interface TransformHost {
  addWatchFile?(file: string): void;
  warn?(message: string): void;
  /** Rollup and Vite throw from it. esbuild records the error and returns. Absent: the hook runs with no bundler context. */
  error?(error: { message: string; id: string; loc: BuildLocation; analysisErrors?: AnalysisError[]; meta?: unknown }): void;
}

/**
 * The buildEnd failure and its warnings. Dev and build share this text.
 * Warnings stay out of the thrown error. `analysisErrors` on the error omits warnings.
 */
function reportUsageFindings(
  warnings: readonly string[],
  analysisErrors: readonly AnalysisError[],
  root: string,
  warn: ((message: string) => void) | undefined,
): void {
  for (const warning of warnings) {
    if (typeof warn === 'function') warn(warning);
    else console.warn(warning);
  }
  const errors = analysisErrors.filter((error) => error.severity !== 'warning');
  if (errors.length > 0) {
    const failure = new Error(
      `\n${'='.repeat(60)}\n` +
      `NEO-SYRINGE: ${errors.length} invalid resolve call(s) found!\n` +
      `${'='.repeat(60)}\n\n` +
      formatBuildErrors(errors, root) +
      `\n\n${'='.repeat(60)}\n`
    ) as Error & { analysisErrors?: AnalysisError[] };
    failure.analysisErrors = errors;
    throw failure;
  }
}

interface BundlerLoaderContext {
  resource: string;
  addDependency(file: string): void;
  emitWarning(error: Error): void;
}

// webpack and Rspack load this with Node's require. tsdown copies it beside the bundle.
const BUNDLER_LOADER = fileURLToPath(new URL('./bundlerLoader.cjs', import.meta.url));

/**
 * NeoSyringe build plugin for Vite, Rollup, Webpack, and other bundlers.
 *
 * Two transformations:
 * 1. Replaces `useInterface<T>()` calls with their tokenId strings (all files)
 * 2. Replaces `defineBuilderConfig` with generated container code (container files)
 *
 * @example
 * ```typescript
 * // vite.config.ts
 * import { neoSyringePlugin } from '@djodjonx/neosyringe/plugin';
 *
 * export default defineConfig({
 *   plugins: [neoSyringePlugin.vite()]
 * });
 * ```
 */
export const neoSyringePlugin = createUnplugin((options: NeoSyringePluginOptions | undefined = {}, meta) => {
  // Per-build registries — scoped to the factory instance, safe for parallel builds
  const emitDebugHelpers = resolveDebugFlag(options.debug);
  const testOverrides = resolveTestOverridesFlag(options.testOverrides);
  const observation = options.observation === true;
  const project = options.project || undefined;
  // Set by the bundler hook. Rollup never sets it, so each call reads the working directory then.
  let bundlerRoot: string | undefined;
  const rootDir = () => bundlerRoot ?? process.cwd();
  const state: SessionState = {
    registeredTokens: new Set(),
    usedTokens: new Map(),
    generatedContainerVars: new Set(),
    devtoolsGraphs: new Map(),
    cachedSources: new Map(),
    filesParsed: 0,
    graphsBuilt: 0,
    filterParses: 0,
    declarationSources: new Map(),
    // esbuild rebuilds on one instance with no hook that ends a build for good: its sources outlive each session.
    projectSources: meta.framework === 'esbuild' ? new Map() : undefined,
  };
  let serving = false;
  // A Rollup build, and a Vite build, keep ONE source of a transform map: the sources of the other files a copied factory
  // comes from are folded into it, and `generateBundle` gives them a source of their own again (foldedMap.ts). The Vite dev
  // transform chains several sources itself, so it is not folded.
  let foldSources = meta.framework === 'rollup';
  const foldedModules = new Map<string, FoldedModule>();
  const restoreFolded: (options: { dir?: string; file?: string }, bundle: Record<string, { type: string; fileName: string }>) => void =
    (outputOptions, bundle) => restoreBundle(foldedModules, outputOptions, bundle);
  // A Vite dev server runs no `closeWatcher`: its `closeBundle` is the end of the instance.
  let devServer = false;
  const devtoolsActive = (): boolean =>
    serving && options.devtools === true && process.env.NODE_ENV !== 'production';
  const forgetDevtoolsFile = (id: string): void => {
    const key = programFileName(id);
    for (const [graphKey, graph] of state.devtoolsGraphs) {
      if ((graph.sourceFileName ?? '').replace(/\\/g, '/') === key) state.devtoolsGraphs.delete(graphKey);
    }
  };
  // Rollup and Vite each get their own hook object. Both call this.
  const clearCollisions = (): void => {
    state.collisions?.clear();
  };
  // The files that carry a marker or a resolve call, with their text, per bundler environment: buildEnd checks
  // these. The text of every transformed file is kept by the project session of its environment (session.ts).
  const sourceTexts = new Map<string, Map<string, string>>();
  const textsOf = (environment: string | undefined): Map<string, string> => {
    const name = environment ?? '';
    const known = sourceTexts.get(name);
    if (known) return known;
    const created = new Map<string, string>();
    sourceTexts.set(name, created);
    return created;
  };
  // A watch build keeps the usage files between builds: a changed dependency can break a file nobody touched.
  let watching = false;
  // A transform threw during this build: buildEnd must not add usage errors about the file that failed.
  let transformFailed = false;
  let warnedTypeScript = false;
  // dependency file -> module ids, per environment. Vite hard-invalidates these when the file changes.
  const dependents = new Map<string, Map<string, Set<string>>>();
  const closeSession = (declarations: 'keep' | 'free'): void => {
    closeProjectSession(state, declarations);
    state.filterMemo = undefined;
    sourceTexts.clear();
    dependents.clear();
  };
  const hardInvalidateDependents = (context: object, file: string, timestamp: number): void => {
    if (!('environment' in context)) return;
    const environment = context.environment;
    if (typeof environment !== 'object' || environment === null || !('moduleGraph' in environment)) return;
    const moduleGraph = environment.moduleGraph;
    if (typeof moduleGraph !== 'object' || moduleGraph === null || !('getModuleById' in moduleGraph) || !('invalidateModule' in moduleGraph)) return;
    const getModuleById = moduleGraph.getModuleById;
    const invalidateModule = moduleGraph.invalidateModule;
    if (typeof getModuleById !== 'function' || typeof invalidateModule !== 'function') return;
    const ids = dependents.get(environmentName(context) ?? '')?.get(canonicalPath(file));
    if (ids === undefined) return;
    const seen = new Set<object>();
    // 4th argument is isHmr, 5th is softInvalidate (packages/unplugin/node_modules/vite/dist/node/chunks/node.js:36709).
    const softInvalidate = false;
    for (const moduleId of ids) {
      const mod: unknown = getModuleById.call(moduleGraph, moduleId);
      if (typeof mod === 'object' && mod !== null) invalidateModule.call(moduleGraph, mod, seen, timestamp, true, softInvalidate);
    }
  };

  const bundlerLoader = meta.framework === 'webpack' || meta.framework === 'rspack';

  function devUsageReport(fileName: string, code: string, environment: string | undefined): BuildEndUsageReport {
    return usageErrorsAtBuildEnd(new Map([[fileName, code]]), state, options?.validation ?? 'strict', environment);
  }

  function transformModule(this: TransformHost, code: string, id: string) {
    const extension = moduleExtension(id);
    if (refusedScriptExtension(extension)) {
      if (plainJavaScriptExtension(extension) && !code.includes('@djodjonx/neosyringe')) return undefined;
      if (callsCanReachNeoSyringe(code, programFileName(id), {}, ensureFilterMemo(state))) {
        throw new Error(`[NeoSyringe] ${extension} is not supported. Supported extensions: .ts, .tsx.`);
      }
      return undefined;
    }
    if (extension !== '.ts' && extension !== '.tsx') return undefined;
    if (devtoolsActive()) forgetDevtoolsFile(id);
    const environment = environmentName(this);
    const fileName = programFileName(id);
    trackSourceText(state, rootDir(), fileName, code, environment);
    const parsed = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true);
    const markers = hasNeoSyringeMarkers(parsed);
    const usageFile = markers || textCallsResolve(code);
    // A file that stops matching leaves the check: a text kept from an earlier build of a watch would be judged.
    if (usageFile) {
      textsOf(environment).set(fileName, code);
    } else {
      textsOf(environment).delete(fileName);
    }
    // A Vite dev server reaches buildEnd only when it closes. The same check runs on this file while it serves.
    // The guard returns for every other caller, including a test that invokes the hook as a plain function.
    // A Vite dev transform always has a context, so the warning goes through `this.warn`.
    const guardDevUsage = (): void => {
      if (!devServer || !usageFile) return;
      const report = devUsageReport(fileName, code, environment);
      const hostWarn = this.warn;
      const warn = typeof hostWarn === 'function' ? (message: string) => hostWarn.call(this, message) : undefined;
      reportUsageFindings(report.warnings, report.analysisErrors, rootDir(), warn);
    };
    if (!markers) {
      guardDevUsage();
      return;
    }
    ensureFilterMemo(state);

    // Missing tsconfig is an error only when a call can reach a marker.
    if (!project && !state.resolved && !ts.findConfigFile(rootDir(), ts.sys.fileExists, 'tsconfig.json')) {
      const probe: ts.CompilerOptions = {
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        target: ts.ScriptTarget.ES2020,
      };
      if (!callsCanReachNeoSyringe(parsed, fileName, probe, state.filterMemo)) {
        guardDevUsage();
        return undefined;
      }
    }

    const output = runCompilationSession({
      code,
      id,
      project,
      cwd: rootDir(),
      emitDebugHelpers,
      testOverrides,
      observation,
      devtools: devtoolsActive(),
      state,
      errorPrefix: '[neosyringe-plugin]',
      environment,
      foldSources,
      filterSource: parsed,
      warn: (message) => {
        if (typeof this.warn === 'function') this.warn(message);
        else console.warn(message);
      },
    });
    if (output.code === code && output.map == null) {
      guardDevUsage();
      return undefined;
    }
    const session = liveSession(state, environment);
    if (session) {
      const byFile = dependents.get(environment ?? '') ?? new Map<string, Set<string>>();
      dependents.set(environment ?? '', byFile);
      for (const ids of byFile.values()) ids.delete(id);
      const configPath = state.resolved?.configPath;
      for (const name of session.dependenciesOf(programFileName(id), configPath === '' ? undefined : configPath)) {
        const absolute = canonicalPath(name);
        this?.addWatchFile?.(absolute);
        const ids = byFile.get(absolute) ?? new Set<string>();
        ids.add(id);
        byFile.set(absolute, ids);
      }
    }
    if (output.folded) foldedModules.set(id, { id, layout: output.folded });
    else foldedModules.delete(id);
    guardDevUsage();
    return { code: output.code, map: output.map };
  }

  function runInLoader(loader: BundlerLoaderContext, source: string, map: unknown): { code: string; map: unknown } {
    const host: TransformHost = {
      warn: (message) => loader.emitWarning(new Error(message)),
      addWatchFile: (file) => loader.addDependency(path.resolve(file)),
    };
    let result: ReturnType<typeof transformModule>;
    try {
      result = transformModule.call(host, source, loader.resource);
    } catch (error) {
      transformFailed = true;
      throw error;
    }
    if (result == null) return { code: source, map };
    return { code: result.code, map: result.map };
  }

  function bundlerUse(data: { resource?: string; resourceQuery?: string }): { loader: string; options: { run: typeof runInLoader }; ident: string }[] {
    if (data.resource == null || !shouldTransformId(data.resource + (data.resourceQuery ?? ''))) return [];
    return [{ loader: BUNDLER_LOADER, options: { run: runInLoader }, ident: 'neosyringe-plugin' }];
  }

  const plugin: UnpluginOptions = {
    name: 'neosyringe-plugin',

    /**
     * Enforce 'pre' to run before esbuild transforms TypeScript.
     */
    enforce: 'pre' as const,

    transformInclude(id) {
      return shouldTransformId(id);
    },

    buildStart(inputOptions?: unknown) {
      // Rollup hands the input options to the hook: `@rollup/plugin-typescript` would compile the file before this plugin reads it.
      const unsupportedPlugin = unsupportedRollupPlugin(meta.framework, inputOptions);
      if (unsupportedPlugin !== undefined) throw new Error(unsupportedPlugin);
      const typescriptSupport = checkTypeScript(ts.version);
      if (typescriptSupport === 'unsupported') {
        throw new Error(unsupportedTypeScriptMessage(ts.version));
      }
      if (typescriptSupport === 'unknown' && !warnedTypeScript) {
        warnedTypeScript = true;
        const message = `[neosyringe-plugin] typescript ${ts.version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`;
        const host = this as { warn?: (message: string) => void } | undefined;
        if (typeof host?.warn === 'function') host.warn(message);
        else console.warn(message);
      }
      if (isWatchBuild(this)) watching = true;
      transformFailed = false;
      // One revalidation of every file per build: the watcher events are not trusted alone.
      revalidateSessions(state);
    },

    /**
     * Re-check resolve / resolveAll / resolveMany against each call's container once every file is known.
     */
    buildEnd(error?: unknown) {
      let warnings: string[] = [];
      let analysisErrors: AnalysisError[] = [];
      // A build that already failed (a bundler passes its error, or a transform threw) reports that failure only.
      // The failed file was never registered: checking the other files against it would report it as unknown.
      const failed = error !== undefined || transformFailed;
      try {
        // Each environment is checked on its own session and its own texts. The same finding is reported once.
        const seen = new Set<string>();
        for (const [name, texts] of failed ? [] : sourceTexts) {
          const report = usageErrorsAtBuildEnd(texts, state, options?.validation ?? 'strict', name === '' ? undefined : name);
          for (const text of report.warnings) if (!warnings.includes(text)) warnings.push(text);
          for (const error of report.analysisErrors) {
            const key = `${error.code ?? error.type}\0${error.sourceFile.fileName}\0${error.node.getStart(error.sourceFile)}\0${error.message}`;
            if (seen.has(key)) continue;
            seen.add(key);
            analysisErrors.push(error);
          }
        }
      } finally {
        releaseGraphCache(state);
        state.registeredTokens.clear();
        state.usedTokens.clear();
        state.generatedContainerVars.clear();
        // A build that is not a watch build is over once buildEnd has run: webpack and esbuild have no
        // closeBundle, so the session would otherwise live as long as the process.
        if (!watching) closeSession('keep');
      }

      const host = this as { warn?: (message: string) => void } | undefined;
      // Vite's dev PluginContext.warn reads `this` (`_formatLog`). A bare method loses it when the server closes.
      const hostWarn = host?.warn;
      const warn = typeof hostWarn === 'function' ? (message: string) => hostWarn.call(host, message) : undefined;
      if (!failed) reportUsageFindings(warnings, analysisErrors, rootDir(), warn);
    },

    watchChange(id, change) {
      watching = true;
      if (change.event === 'delete') {
        forgetDevtoolsFile(id);
        releaseGraphCache(state);
        // bind drops this file's keys. The published class has no public release yet.
        state.collisions?.bind(programFileName(id));
        for (const texts of sourceTexts.values()) texts.delete(programFileName(id));
      }
      applyWatchChange(state, normalizeModuleId(id), change.event, rootDir(), project);
      // Vite runs watchChange before hotUpdate, and also when hmr is false
      // (packages/unplugin/node_modules/vite/dist/node/chunks/node.js:24955, :24979).
      hardInvalidateDependents(this, id, Date.now());
    },

    rollup: {
      generateBundle(outputOptions, bundle) {
        restoreFolded(outputOptions, bundle);
      },
      closeBundle() {
        if (!this.meta.watchMode) {
          clearCollisions();
          closeSession('keep');
          foldedModules.clear();
        }
      },
      closeWatcher() {
        clearCollisions();
        closeSession('free');
        foldedModules.clear();
      },
    },

    rolldown: {
      // Rolldown does not read the `rollup` block. A closed watch build ends the session, as for Rollup.
      closeWatcher() {
        clearCollisions();
        closeSession('free');
        foldedModules.clear();
      },
    },

    webpack(compiler) {
      bundlerRoot = compiler.context;
      if (meta.framework !== 'webpack') return;
      compiler.options.module.rules.unshift({
        enforce: 'pre',
        use: (data) => bundlerUse(data),
      });
    },
    rspack(compiler) {
      bundlerRoot = compiler.context;
      if (meta.framework !== 'rspack') return;
      const rspackRules = compiler.options.module?.rules;
      if (!rspackRules) return;
      rspackRules.unshift({
        enforce: 'pre',
        use: (data) => bundlerUse(data),
      });
    },
    esbuild: {
      config(options) {
        if (options.absWorkingDir) bundlerRoot = options.absWorkingDir;
      },
    },
    vite: {
      configResolved(config) {
        foldSources = config.command === 'build';
        bundlerRoot = config.root;
      },
      generateBundle(outputOptions, bundle) {
        restoreFolded(outputOptions, bundle);
      },
      closeBundle() {
        if (devServer) {
          clearCollisions();
          closeSession('free');
          foldedModules.clear();
        } else if (!this.meta.watchMode) {
          clearCollisions();
          closeSession('keep');
          foldedModules.clear();
        }
      },
      closeWatcher() {
        clearCollisions();
        closeSession('free');
        foldedModules.clear();
      },
      async configureServer(server) {
        devServer = true;
        if (process.env.NODE_ENV === 'production') return;
        if (options.devtools !== true) return;
        // Vite awaits this hook. A failed load rejects it with the load's own error, and the next call loads again.
        // `serving` turns on after the load: a failed load installs no middleware, so no graph may be kept for it.
        const { createDevtoolsMiddleware } = await loadDevtools();
        serving = true;
        const middleware = createDevtoolsMiddleware(() => [...state.devtoolsGraphs.values()], server.config.root);
        server.middlewares.use(middleware);
        // eslint-disable-next-line no-console
        console.log('[NeoSyringe] Devtools available at /__neosyringe/');
      },
    },
  };
  if (!bundlerLoader) {
    plugin.transform = function transform(this: TransformHost, code: string, id: string) {
      try {
        return transformModule.call(this, code, id);
      } catch (error) {
        // Set before `this.error`: Rollup and Vite throw from it, and buildEnd must not add usage errors about this file.
        transformFailed = true;
        if (!isNeoBuildError(error) || typeof this?.error !== 'function') throw error;
        if (meta.framework === 'esbuild') {
          // esbuild keeps what `this.error` records only when the transform returns code: one error per block.
          for (const analysisError of error.analysisErrors) {
            this.error({
              message: formatBuildErrors([analysisError], rootDir()),
              id,
              loc: firstLocation([analysisError]),
              // esbuild hands `meta` back as `detail` of its error: the analysis error stays reachable.
              meta: { analysisErrors: [analysisError] },
            });
          }
          return { code, map: null };
        }
        // Rollup and Vite throw from here. A host that returns keeps the error as it is, with the same blocks.
        this.error(error);
        throw error;
      }
    };
  }
  Object.defineProperty(plugin, sessionStateKey, { value: state });
  return plugin;
});
