import { fileURLToPath } from 'node:url';
import { createUnplugin, type UnpluginOptions } from 'unplugin';
import { type ValidationMode } from '@djodjonx/neosyringe-core/analyzer';
import { bunRoot, type BunBuildConfig } from './bunRoot';
import { followCompiler } from './bundlerCompilation';
import { restoreBundle } from './foldedMap';
import {
  endBuild,
  handleWatchChange,
  runInLoader,
  startBuild,
  transformHook,
  type BundlerLoaderContext,
  type TransformHost,
} from './hostHooks';
import { closeInstance, createHost, type PluginHost } from './hostState';
import { lazyOnce } from './lazy';
import { isRawComponent, sessionStateKey, shouldTransformId } from './session';
import { vitestHook, type VitestHook } from './vitestCache';

// What `neosyringe-check build` reads: the text edits of a plan and the composition of an emitted map with them.
export { applyMappedEdits, rewriteEmittedOutput, siblingSourceName, sourceLocationOf, sourcePositionOf } from './session';
export type { MapSource, SessionFileMap, SessionSourceMap } from './session';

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
   * On Bun a relative path starts at the working directory. When omitted, the search starts at `root` of the build config,
   * else at the common directory of the entry points, and goes upwards.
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

/**
 * The devtools module holds the HTTP middleware and, through it, the HTML renderer of `@djodjonx/neosyringe-ui`.
 * Nothing needs it before a Vite dev server serves the devtools, so it is a separate chunk loaded on the first
 * `configureServer` that asks for it.
 */
const loadDevtools = lazyOnce(() => import('./devtools'));

// webpack and Rspack load this with Node's require. tsdown copies it beside the bundle.
const BUNDLER_LOADER = fileURLToPath(new URL('./bundlerLoader.cjs', import.meta.url));

/** `generateBundle` of Rollup and Vite: the folded modules get a source of their own again. */
function restoreFolded(
  host: PluginHost,
  outputOptions: { dir?: string; file?: string },
  bundle: Record<string, { type: string; fileName: string }>,
): void {
  restoreBundle(host.foldedModules, outputOptions, bundle);
}

function rollupHooks(host: PluginHost): NonNullable<UnpluginOptions['rollup']> {
  return {
    options(input) {
      host.state.keepsLinks = input.preserveSymlinks;
    },
    generateBundle(outputOptions, bundle) {
      restoreFolded(host, outputOptions, bundle);
    },
    closeBundle() {
      if (!this.meta.watchMode) closeInstance(host, 'keep');
    },
    closeWatcher() {
      closeInstance(host, 'free');
    },
  };
}

function rolldownHooks(host: PluginHost): NonNullable<UnpluginOptions['rolldown']> {
  return {
    // Rolldown does not read the `rollup` block. Its `buildStart` is handed no `resolve`.
    options(input) {
      host.state.keepsLinks = input.resolve?.symlinks === false;
    },
    // A closed watch build ends the session, as for Rollup.
    closeWatcher() {
      closeInstance(host, 'free');
    },
  };
}

function viteHooks(host: PluginHost): NonNullable<UnpluginOptions['vite']> & VitestHook {
  /** The open devtools of each dev server, by its client environment. */
  const devtools = new Map<object, { close(): void }>();
  return {
    ...vitestHook(host),
    configResolved(config) {
      host.flags.foldSources = config.command === 'build';
      host.flags.serve = config.command === 'serve';
      host.flags.bundlerRoot = config.root;
      host.state.keepsLinks = config.resolve?.preserveSymlinks;
    },
    generateBundle(outputOptions, bundle) {
      restoreFolded(host, outputOptions, bundle);
    },
    closeBundle() {
      // Vite 5 hands no environment: every server of this instance ends its streams.
      const environment: unknown = 'environment' in this ? this.environment : undefined;
      for (const [key, opened] of devtools) {
        if (environment !== undefined && key !== environment) continue;
        opened.close();
        devtools.delete(key);
      }
      if (host.flags.devServer) closeInstance(host, 'free');
      else if (!this.meta.watchMode) closeInstance(host, 'keep');
    },
    closeWatcher() {
      closeInstance(host, 'free');
    },
    async configureServer(server) {
      host.flags.devServer = true;
      // Vite 5 has none.
      for (const environment of Object.values(server.environments ?? {})) host.servers.set(environment, server.environments);
      if (process.env.NODE_ENV === 'production') return;
      if (host.options.devtools !== true) return;
      // Vite awaits this hook. A failed load rejects it with the load's own error, and the next call loads again.
      // `serving` turns on after the load: a failed load installs no middleware, so no graph may be kept for it.
      const { openDevtools } = await loadDevtools();
      host.flags.serving = true;
      devtools.set(server.environments?.client ?? server, openDevtools(host, server));
      // eslint-disable-next-line no-console
      console.log('[NeoSyringe] Devtools available at /__neosyringe/');
    },
  };
}

/** The webpack and Rspack rule that runs the loader on a module the plugin transforms, no rule for another. */
function loaderRules(
  data: { resource?: string; resourceQuery?: string },
  run: (loader: BundlerLoaderContext, source: string, map: unknown) => { code: string; map: unknown },
): { loader: string; options: { run: typeof run }; ident: string }[] {
  if (data.resource == null) return [];
  const id = data.resource + (data.resourceQuery ?? '');
  // A raw component is for Vite alone.
  if (!shouldTransformId(id) || isRawComponent(id)) return [];
  return [{ loader: BUNDLER_LOADER, options: { run }, ident: 'neosyringe-plugin' }];
}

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
 * import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
 *
 * export default defineConfig({
 *   plugins: [neoSyringePlugin.vite()]
 * });
 * ```
 */
export const neoSyringePlugin = createUnplugin((options: NeoSyringePluginOptions | undefined = {}, meta) => {
  const host = createHost(options, meta.framework);
  const bundlerLoader = meta.framework === 'webpack' || meta.framework === 'rspack';
  // One function per instance: the loader options hold it, and a bundler may compare them.
  const runLoader = (loader: BundlerLoaderContext, source: string, map: unknown) => runInLoader(host, loader, source, map);
  const bundlerUse = (data: { resource?: string; resourceQuery?: string }) => loaderRules(data, runLoader);

  const plugin: UnpluginOptions = {
    name: 'neosyringe-plugin',

    /**
     * Enforce 'pre' to run before esbuild transforms TypeScript.
     */
    enforce: 'pre' as const,

    transformInclude(id) {
      // A raw component is taken under Vite `serve` alone: a build compiles its script as a module of its own.
      return shouldTransformId(id) && (host.flags.serve || !isRawComponent(id));
    },

    buildStart(inputOptions?: unknown) {
      startBuild(host, this, inputOptions);
    },

    /**
     * Re-check resolve / resolveAll / resolveMany against each call's container once every file is known.
     */
    buildEnd(error?: unknown) {
      endBuild(host, this, error);
    },

    watchChange(id, change) {
      handleWatchChange(host, this, id, change);
    },

    rollup: rollupHooks(host),
    rolldown: rolldownHooks(host),

    webpack(compiler) {
      host.flags.bundlerRoot = compiler.context;
      if (meta.framework !== 'webpack') return;
      host.state.keepsLinks = compiler.options.resolve?.symlinks === false;
      followCompiler(host, compiler);
      compiler.options.module.rules.unshift({
        enforce: 'pre',
        use: (data) => bundlerUse(data),
      });
    },
    rspack(compiler) {
      host.flags.bundlerRoot = compiler.context;
      if (meta.framework !== 'rspack') return;
      host.state.keepsLinks = compiler.options.resolve?.symlinks === false;
      followCompiler(host, compiler);
      const rspackRules = compiler.options.module?.rules;
      if (!rspackRules) return;
      rspackRules.unshift({
        enforce: 'pre',
        use: (data) => bundlerUse(data),
      });
    },
    esbuild: {
      config(options) {
        if (options.absWorkingDir) host.flags.bundlerRoot = options.absWorkingDir;
        host.state.keepsLinks = options.preserveSymlinks;
      },
    },
    vite: viteHooks(host),
    bun: {
      // Bun hands no root to a plugin, and one instance may build several projects: each build reads its own.
      setup(build: { config: BunBuildConfig }) {
        if (host.project === undefined) host.flags.bundlerRoot = bunRoot(build.config);
      },
    },
  };
  if (!bundlerLoader) {
    plugin.transform = function transform(this: TransformHost, code: string, id: string) {
      return transformHook(host, this, code, id);
    };
  }
  Object.defineProperty(plugin, sessionStateKey, { value: host.state });
  return plugin;
});
