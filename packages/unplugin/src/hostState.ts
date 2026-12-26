import type { AnalysisError, ValidationMode } from '@djodjonx/neosyringe-core/analyzer';
import { resolveDebugFlag, resolveTestOverridesFlag } from '@djodjonx/neosyringe-core/generator';
import { canonicalPath } from './analysisCache';
import { selectedBinding } from './compilerBinding';
import type { FoldedModule } from './foldedMap';
import type { FilterMemo } from './markerUtils';
import { closeProjectSession, isComponentScript, isRawComponent, programFileName, type SessionState } from './session';

/** What the host reads of the options of the plugin. `NeoSyringePluginOptions` has every one of these members. */
export interface HostOptions {
  debug?: boolean;
  devtools?: boolean;
  project?: string;
  validation?: ValidationMode;
  testOverrides?: boolean;
  observation?: boolean;
}

/** The per-build flags of one plugin instance. Two instances never share this object. */
export interface BuildFlags {
  /** Set by the bundler hook, on Bun by each build. Rollup never sets it, so each call reads the working directory then. */
  bundlerRoot: string | undefined;
  /** A Vite dev server serves the devtools: the graphs of the transformed files are kept for it. */
  serving: boolean;
  /**
   * A Rollup build, and a Vite build, keep ONE source of a transform map: the sources of the other files a copied factory
   * comes from are folded into it, and `generateBundle` gives them a source of their own again (foldedMap.ts). The Vite dev
   * transform chains several sources itself, so it is not folded.
   */
  foldSources: boolean;
  /** A Vite dev server runs no `closeWatcher`: its `closeBundle` is the end of the instance. */
  devServer: boolean;
  /** Vite runs `serve`: the plugin takes a component whole, and checks no resolve call of it. */
  serve: boolean;
  /** A watch build keeps the usage files between builds: a changed dependency can break a file nobody touched. */
  watching: boolean;
  /** A transform threw during this build: buildEnd must not add usage errors about the file that failed. */
  transformFailed: boolean;
  /** The pre-release warning of the TypeScript in use is given once per instance. */
  warnedTypeScript: boolean;
}

/** Everything one plugin instance holds: its settings, its session state and its flags. Per-build registries, safe for parallel builds. */
export interface PluginHost {
  readonly options: HostOptions;
  readonly framework: string;
  readonly project: string | undefined;
  readonly emitDebugHelpers: boolean;
  readonly testOverrides: boolean;
  readonly observation: boolean;
  readonly state: SessionState;
  readonly flags: BuildFlags;
  /** The blocks this build printed: the key of each one -> the module that printed it. */
  readonly reported: Map<string, string>;
  readonly foldedModules: Map<string, FoldedModule>;
  /**
   * The files that carry a marker or a resolve call, with their text, per bundler environment: buildEnd checks
   * these. The text of every transformed file is kept by the project session of its environment (session.ts).
   */
  readonly sourceTexts: Map<string, Map<string, string>>;
  /** dependency file -> module ids, per environment. Vite hard-invalidates these when the file changes. */
  readonly dependents: Map<string, Map<string, Set<string>>>;
  /** Each environment of a Vite dev server -> every environment of that server, by name. Two servers may share one instance. */
  readonly servers: WeakMap<object, Readonly<Record<string, object>>>;
  /** webpack and Rspack: the files the loader read, or the check of the resolve calls. Cleared with `sourceTexts`. */
  readonly readFiles: Set<string>;
  /** webpack and Rspack: the compilation of the build in progress (bundlerCompilation.ts). */
  compiled?: CompiledBuild;
}

/** What the plugin follows of one compilation. */
export interface CompiledBuild {
  /** The module of each TypeScript file, taken from a cache or not. */
  readonly modules: Map<string, object>;
  /** The check of the resolve calls gave errors to the compilation. */
  failed: boolean;
  fail(findings: readonly AnalysisError[]): void;
}

export function createHost(options: HostOptions, framework: string): PluginHost {
  const emitDebugHelpers = resolveDebugFlag(options.debug);
  const testOverrides = resolveTestOverridesFlag(options.testOverrides);
  return {
    options,
    framework,
    project: options.project || undefined,
    emitDebugHelpers,
    testOverrides,
    observation: options.observation === true,
    state: {
      registeredTokens: new Set(),
      usedTokens: new Map(),
      generatedContainerVars: new Set(),
      devtoolsGraphs: new Map(),
      cachedSources: new Map(),
      filesParsed: 0,
      graphsBuilt: 0,
      filterParses: 0,
      filterResolutions: 0,
      filterResolutionPairs: [],
      declarationSources: new Map(),
      // esbuild rebuilds on one instance with no hook that ends a build for good: its sources outlive each session.
      projectSources: framework === 'esbuild' ? new Map() : undefined,
    },
    flags: {
      bundlerRoot: undefined,
      serving: false,
      foldSources: framework === 'rollup',
      devServer: false,
      serve: false,
      watching: false,
      transformFailed: false,
      warnedTypeScript: false,
    },
    reported: new Map(),
    foldedModules: new Map(),
    sourceTexts: new Map(),
    dependents: new Map(),
    servers: new WeakMap(),
    readFiles: new Set(),
  };
}

export function rootDir(host: PluginHost): string {
  return host.flags.bundlerRoot ?? process.cwd();
}

export function devtoolsActive(host: PluginHost): boolean {
  return host.flags.serving && host.options.devtools === true && process.env.NODE_ENV !== 'production';
}

export function ensureFilterMemo(state: SessionState): FilterMemo {
  const existing = state.filterMemo;
  if (existing) return existing;
  const created: FilterMemo = {
    entries: new Map(),
    onParse() {
      state.filterParses = (state.filterParses ?? 0) + 1;
    },
    onResolve(pair) {
      state.filterResolutions = (state.filterResolutions ?? 0) + 1;
      (state.filterResolutionPairs ??= []).push(pair);
    },
  };
  state.filterMemo = created;
  return created;
}

/** The Vite 6+ environment name of a hook context, when there is one. */
export function environmentName(context: object | undefined): string | undefined {
  if (typeof context !== 'object' || context === null || !('environment' in context)) return undefined;
  const environment = context.environment;
  return typeof environment === 'object' && environment !== null && 'name' in environment && typeof environment.name === 'string'
    ? environment.name
    : undefined;
}

export function forgetDevtoolsFile(host: PluginHost, id: string): void {
  const key = programFileName(id);
  for (const [graphKey, graph] of host.state.devtoolsGraphs) {
    if ((graph.sourceFileName ?? '').replace(/\\/g, '/') === key) host.state.devtoolsGraphs.delete(graphKey);
  }
}

/** The texts of the usage files of one bundler environment. */
export function textsOf(host: PluginHost, environment: string | undefined): Map<string, string> {
  const name = environment ?? '';
  const known = host.sourceTexts.get(name);
  if (known) return known;
  const created = new Map<string, string>();
  host.sourceTexts.set(name, created);
  return created;
}

export function closeSession(host: PluginHost, declarations: 'keep' | 'free'): void {
  closeProjectSession(host.state, declarations);
  // What the filter keeps is checked against the disk before reuse: esbuild, which rebuilds after this, keeps it.
  if (declarations === 'free' || host.state.projectSources === undefined) host.state.filterMemo = undefined;
  host.sourceTexts.clear();
  host.readFiles.clear();
  host.dependents.clear();
}

/** The end of a build or of an instance: no collision, no session, no folded module is kept. Rollup and Vite both call this. */
export function closeInstance(host: PluginHost, declarations: 'keep' | 'free'): void {
  host.state.collisions?.clear();
  closeSession(host, declarations);
  host.foldedModules.clear();
  // The compiler process the binding reads with (config, parse, resolution) is the host's to end: the native one is a child
  // process that would otherwise live until this process exits. A read after this starts it again.
  const picked = selectedBinding();
  if (!('unsupported' in picked)) picked.binding.close?.();
}

/** The script modules the Vue plugin serves of a component (`lang="tsx"`): the module graph lists them under its file. */
function scriptModulesOf(moduleGraph: object, component: string): unknown[] {
  if (!('getModulesByFile' in moduleGraph) || typeof moduleGraph.getModulesByFile !== 'function') return [];
  const modules: unknown = moduleGraph.getModulesByFile(component);
  if (!(modules instanceof Set)) return [];
  return [...modules].filter((mod: unknown) => typeof mod === 'object' && mod !== null && 'id' in mod && typeof mod.id === 'string' && isComponentScript(mod.id));
}

/** The module graph of a Vite environment, or undefined when `environment` has none. */
function moduleGraphOf(environment: unknown): object | undefined {
  if (typeof environment !== 'object' || environment === null || !('moduleGraph' in environment)) return undefined;
  const moduleGraph = environment.moduleGraph;
  return typeof moduleGraph === 'object' && moduleGraph !== null ? moduleGraph : undefined;
}

/** Hard-invalidates the module of `id` in `moduleGraph`, and `scripts` with it. */
function invalidateIn(moduleGraph: object, id: string, scripts: unknown[], seen: Set<object>, timestamp: number): void {
  if (!('getModuleById' in moduleGraph) || !('invalidateModule' in moduleGraph)) return;
  const { getModuleById, invalidateModule } = moduleGraph;
  if (typeof getModuleById !== 'function' || typeof invalidateModule !== 'function') return;
  // 4th argument is isHmr, 5th is softInvalidate (packages/unplugin/node_modules/vite/dist/node/chunks/node.js:36709).
  const softInvalidate = false;
  for (const mod of [getModuleById.call(moduleGraph, id) as unknown, ...scripts]) {
    if (typeof mod === 'object' && mod !== null) invalidateModule.call(moduleGraph, mod, seen, timestamp, true, softInvalidate);
  }
}

/** The environments of the Vite dev server of a hook context, by name. The environment of the context alone when no server is known. */
export function serverEnvironments(host: PluginHost, context: object): Readonly<Record<string, object>> {
  const environment = 'environment' in context ? context.environment : undefined;
  if (typeof environment !== 'object' || environment === null) return {};
  return host.servers.get(environment) ?? { [environmentName(context) ?? '']: environment };
}

/**
 * Vite: the modules that depend on `file` are hard-invalidated in the module graph of each environment. Vite itself only
 * soft-invalidates the importers of a changed file: it serves their last code again, and the container is that of the old
 * constructor. A component goes with its script modules (`lang="tsx"`): the ids were written into the component, so they
 * record no dependency.
 */
export function hardInvalidateDependents(host: PluginHost, environments: Readonly<Record<string, object>>, file: string, timestamp: number): void {
  const seen = new Set<object>();
  for (const [name, environment] of Object.entries(environments)) {
    const moduleGraph = moduleGraphOf(environment);
    if (moduleGraph === undefined) continue;
    for (const id of host.dependents.get(name)?.get(canonicalPath(file)) ?? []) {
      invalidateIn(moduleGraph, id, isRawComponent(id) ? scriptModulesOf(moduleGraph, id) : [], seen, timestamp);
    }
  }
}
