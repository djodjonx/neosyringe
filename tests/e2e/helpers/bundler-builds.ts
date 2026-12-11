import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { neoSyringePlugin } from '../../../packages/unplugin/src/index';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';

// Real Vite, webpack and rspack production builds, using the built plugin
// (packages/unplugin/dist/index.cjs). The factory reads NODE_ENV when it is
// called (packages/unplugin/src/index.ts:66, packages/core/src/generator/DebugConfig.ts:22).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const loaderPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'esbuild-ts-loader.cjs');

export interface BundlerBuild {
  code: string;
}

/**
 * A second build on the same tree. `dir` is kept (the caller removes it).
 * `cache` is the bundler's cache option. Unset: a fresh directory, deleted after the build.
 */
export interface RepeatedBuild {
  dir?: string;
  cache?: object;
}

interface PluginApi {
  neoSyringePlugin: {
    vite: (options: { project: string }) => { name: string };
    webpack: (options: { project: string }) => { apply: (compiler: object) => void };
    rspack: (options: { project: string }) => { apply: (compiler: object) => void };
  };
}

interface ViteChunk {
  type: string;
  code?: string;
}

interface ViteOutput {
  output?: ViteChunk[];
}

interface ViteModule {
  build: (config: object) => Promise<ViteOutput | ViteOutput[]>;
}

interface WebpackCompiler {
  close: (callback: (error: Error | null) => void) => void;
}

interface WebpackModule {
  (config: object, callback: (error: Error | null) => void): WebpackCompiler;
}

interface RspackCompiler {
  close: (callback: (error?: Error | null) => void) => void;
  run: (callback: (error: Error | null) => void) => void;
}

interface RspackModule {
  rspack: (config: object) => RspackCompiler;
}

function place(dir: string, name: string, text: string): void {
  const full = path.join(dir, name);
  mkdirSync(path.dirname(full), { recursive: true });
  // A repeated build must not touch a file whose text is unchanged: a new mtime would bust the cache.
  if (existsSync(full) && readFileSync(full, 'utf8') === text) return;
  writeFileSync(full, text);
}

export interface ViteBuildOptions {
  /** Vite `resolve.alias`. A relative target is joined to the project root. */
  alias?: Record<string, string>;
  /** Extra `compilerOptions.paths`, merged onto the NeoSyringe path. */
  paths?: Record<string, string[]>;
  /** Project-relative lib entry. Default `app.ts`. */
  entry?: string;
  /** Extra `compilerOptions` of the written tsconfig, set after the defaults. `paths` is still merged. */
  compilerOptions?: Record<string, unknown>;
}

function writeProject(
  files: Record<string, string>,
  dir?: string,
  paths?: Record<string, string[]>,
  compilerOptions?: Record<string, unknown>,
): string {
  const root = dir ?? mkdtempSync(path.join(tmpdir(), 't22-bundle-'));
  const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  for (const [name, text] of Object.entries(files)) place(root, name, text);
  // Same paths block as tests/e2e/helpers/t21-bundle.ts:54-64.
  // Passed as `project` (packages/unplugin/src/index.ts:30) and loaded at
  // packages/unplugin/src/session.ts:306-308.
  place(root, 'tsconfig.json', JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      ...compilerOptions,
      paths: { '@djodjonx/neosyringe': [syringe], ...paths },
    },
    include: ['**/*.ts'],
  }));
  return root;
}

function resolvedAlias(root: string, alias: Record<string, string>): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (const [key, target] of Object.entries(alias)) {
    resolved[key] = path.isAbsolute(target) ? target : path.join(root, target);
  }
  return resolved;
}

function chunkCode(result: ViteOutput | ViteOutput[]): string {
  const outputs = Array.isArray(result) ? result : [result];
  return outputs
    .flatMap((item) => item.output ?? [])
    .filter((item) => item.type === 'chunk')
    .map((item) => item.code ?? '')
    .join('\n');
}

export function errorText(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      parts.push(value);
      return;
    }
    if (value == null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Error) parts.push(value.message);
    if ('message' in value && typeof value.message === 'string' && !(value instanceof Error)) {
      parts.push(value.message);
    }
    if ('errors' in value && Array.isArray(value.errors)) {
      for (const item of value.errors) visit(item);
    }
    if ('cause' in value) visit(value.cause);
  };
  visit(error);
  return parts.join('\n');
}

export interface ViteAtBuild {
  code: string;
  warnings: string[];
}

/**
 * A Vite build of a tree the caller already wrote. `project` is passed only when the caller sets it.
 * The working directory is `cwd` for the build and restored afterwards.
 */
export async function buildViteAt(input: {
  dir: string;
  root: string;
  cwd: string;
  project?: string;
  entry: string;
}): Promise<ViteAtBuild> {
  if (!existsSync(input.dir)) throw new Error(`buildViteAt: missing ${input.dir}`);
  const previousCwd = process.cwd();
  const warnings: string[] = [];
  try {
    vi.stubEnv('NODE_ENV', 'production');
    process.chdir(input.cwd);
    const vite = pluginRequire('vite') as ViteModule;
    const entry = path.isAbsolute(input.entry) ? input.entry : path.join(input.root, input.entry);
    const result = await vite.build({
      configFile: false,
      mode: 'production',
      root: input.root,
      publicDir: false,
      logLevel: 'silent',
      plugins: [neoSyringePlugin.vite(input.project === undefined ? {} : { project: input.project })],
      build: {
        lib: {
          entry,
          formats: ['es'],
          fileName: 'app',
        },
        minify: false,
        write: false,
        rollupOptions: {
          onwarn(warning: { message?: string }, handler: (item: { message?: string }) => void) {
            if (typeof warning.message === 'string') warnings.push(warning.message);
            handler(warning);
          },
        },
      },
    });
    return { code: chunkCode(result), warnings };
  } finally {
    process.chdir(previousCwd);
    vi.unstubAllEnvs();
  }
}

export async function buildWithVite(files: Record<string, string>, options?: ViteBuildOptions): Promise<BundlerBuild> {
  const dir = writeProject(files, undefined, options?.paths, options?.compilerOptions);
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
    const vite = pluginRequire('vite') as ViteModule;
    const project = path.join(dir, 'tsconfig.json');
    const result = await vite.build({
      configFile: false,
      mode: 'production',
      root: dir,
      publicDir: false,
      logLevel: 'silent',
      ...(options?.alias ? { resolve: { alias: resolvedAlias(dir, options.alias) } } : {}),
      plugins: [plugin.neoSyringePlugin.vite({ project })],
      build: {
        lib: {
          entry: path.join(dir, options?.entry ?? 'app.ts'),
          formats: ['cjs'],
          fileName: 'app',
        },
        write: false,
      },
    });
    return { code: chunkCode(result) };
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function buildWithWebpack(files: Record<string, string>, options?: RepeatedBuild): Promise<BundlerBuild> {
  const dir = writeProject(files, options?.dir);
  const outDir = path.join(dir, 'dist');
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
    const webpack = pluginRequire('webpack') as WebpackModule;
    const project = path.join(dir, 'tsconfig.json');
    await new Promise<void>((resolve, reject) => {
      let compiler: WebpackCompiler | undefined;
      const finish = (error: unknown): void => {
        const done = (): void => {
          if (error) reject(error instanceof Error ? error : new Error(String(error)));
          else resolve();
        };
        if (!compiler) {
          done();
          return;
        }
        compiler.close(() => done());
      };
      try {
        compiler = webpack({
          mode: 'production',
          target: 'node',
          context: dir,
          entry: path.join(dir, 'app.ts'),
          output: {
            path: outDir,
            filename: 'app.cjs',
            library: { type: 'commonjs2' },
          },
          resolve: {
            extensions: ['.ts', '.js'],
          },
          module: {
            rules: [{
              test: /\.ts$/,
              use: [loaderPath],
            }],
          },
          plugins: [plugin.neoSyringePlugin.webpack({ project })],
          infrastructureLogging: { level: 'error' },
          ...(options?.cache !== undefined ? { cache: options.cache } : {}),
          ...(options !== undefined ? { optimization: { minimize: false } } : {}),
        }, (error) => {
          // Callback error only. A missing provider throws at
          // packages/unplugin/src/index.ts:168. This helper does not read stats.
          finish(error);
        });
      } catch (error) {
        finish(error);
      }
    });
    return { code: readFileSync(path.join(outDir, 'app.cjs'), 'utf8') };
  } finally {
    vi.unstubAllEnvs();
    if (options?.dir === undefined) rmSync(dir, { recursive: true, force: true });
  }
}

export async function buildWithRspack(files: Record<string, string>, options?: RepeatedBuild): Promise<BundlerBuild> {
  const dir = writeProject(files, options?.dir);
  const outDir = path.join(dir, 'dist');
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
    const { rspack } = pluginRequire('@rspack/core') as RspackModule;
    const project = path.join(dir, 'tsconfig.json');
    await new Promise<void>((resolve, reject) => {
      let compiler: RspackCompiler | undefined;
      const finish = (error: unknown): void => {
        const done = (): void => {
          if (error) reject(error instanceof Error ? error : new Error(String(error)));
          else resolve();
        };
        if (!compiler) {
          done();
          return;
        }
        compiler.close(() => done());
      };
      try {
        // rspack(options, callback) closes the compiler before calling the
        // callback in @rspack/core 2.3.1, so this helper calls rspack(options),
        // then run, then close once.
        compiler = rspack({
          mode: 'production',
          target: 'node',
          context: dir,
          entry: path.join(dir, 'app.ts'),
          output: {
            path: outDir,
            filename: 'rspack.cjs',
            library: { type: 'commonjs2' },
          },
          resolve: {
            extensions: ['.ts', '.js'],
          },
          module: {
            rules: [{
              test: /\.ts$/,
              use: [loaderPath],
            }],
          },
          plugins: [plugin.neoSyringePlugin.rspack({ project })],
          infrastructureLogging: { level: 'error' },
          ...(options?.cache !== undefined ? { cache: options.cache } : {}),
          ...(options !== undefined ? { optimization: { minimize: false } } : {}),
        });
        compiler.run((error, stats?: { hasErrors: () => boolean; toString: (options?: object) => string }) => {
          // A missing provider throws in the transform. Rspack reports that on stats, with a null
          // callback error, when a persistent-cache rebuild runs the loader again.
          if (!error && options !== undefined && stats?.hasErrors()) {
            finish(new Error(stats.toString({ errors: true })));
            return;
          }
          finish(error);
        });
      } catch (error) {
        finish(error);
      }
    });
    return { code: readFileSync(path.join(outDir, 'rspack.cjs'), 'utf8') };
  } finally {
    vi.unstubAllEnvs();
    if (options?.dir === undefined) rmSync(dir, { recursive: true, force: true });
  }
}

interface RolldownOutput {
  output: { type: string; fileName: string; code?: string; map?: { toString: () => string } | null }[];
}

interface RolldownBundle {
  generate: (options: object) => Promise<RolldownOutput>;
  close: () => Promise<void>;
}

interface RolldownModule {
  rolldown: (options: object) => Promise<RolldownBundle>;
  watch: (options: object | object[]) => RolldownWatcher;
}

export interface RolldownWatcher {
  on: (name: 'event', handler: (event: { code: string; error?: unknown; result?: { close: () => Promise<void> } }) => void) => void;
  close: () => Promise<void>;
}

export interface RolldownBuildOptions {
  /** Rolldown `resolve.alias`. A relative target is joined to the project root. */
  alias?: Record<string, string>;
  /** Extra `compilerOptions.paths`, merged onto the NeoSyringe path. */
  paths?: Record<string, string[]>;
  /** Minify the chunk. */
  minify?: boolean;
  /** Project-relative entry. Default `app.ts`. */
  entry?: string;
  /** Extra `compilerOptions` of the written tsconfig. */
  compilerOptions?: Record<string, unknown>;
}

export interface RolldownBuild extends BundlerBuild {
  /** The source map of the entry chunk. */
  map: string;
}

/** The input options of a Rolldown build of `dir`: the entry `app.ts`, the plugin from the sources, no TypeScript plugin. */
function rolldownInput(dir: string, options?: RolldownBuildOptions): object {
  return {
    cwd: dir,
    input: path.join(dir, options?.entry ?? 'app.ts'),
    platform: 'node',
    tsconfig: path.join(dir, 'tsconfig.json'),
    logLevel: 'silent',
    ...(options?.alias ? { resolve: { alias: resolvedAlias(dir, options.alias) } } : {}),
    plugins: [neoSyringePlugin.rolldown({ project: path.join(dir, 'tsconfig.json') })],
  };
}

function rolldownOutput(options?: RolldownBuildOptions): object {
  return { format: 'cjs', sourcemap: true, minify: options?.minify === true };
}

/** A Rolldown production build of a project. Rolldown strips the TypeScript itself: no TypeScript plugin is added. */
export async function buildWithRolldown(files: Record<string, string>, options?: RolldownBuildOptions): Promise<RolldownBuild> {
  const dir = writeProject(files, undefined, options?.paths, options?.compilerOptions);
  let bundle: RolldownBundle | undefined;
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const { rolldown } = pluginRequire('rolldown') as RolldownModule;
    bundle = await rolldown(rolldownInput(dir, options));
    const result = await bundle.generate(rolldownOutput(options));
    const chunk = result.output.find((item) => item.type === 'chunk');
    return { code: chunk?.code ?? '', map: chunk?.map?.toString() ?? '' };
  } finally {
    await bundle?.close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A Rolldown build that is expected to fail: the text of its error, `''` when it built. */
export async function rolldownBuildErrors(files: Record<string, string>, options?: RolldownBuildOptions): Promise<string> {
  try {
    await buildWithRolldown(files, options);
    return '';
  } catch (error) {
    return errorText(error);
  }
}

/** A Rolldown watch build of a project the caller owns (`writeProject` is not shared: the caller writes the files). */
export function watchWithRolldown(dir: string): RolldownWatcher {
  const { watch } = pluginRequire('rolldown') as RolldownModule;
  return watch({
    ...rolldownInput(dir),
    output: { dir: path.join(dir, 'dist'), format: 'cjs' },
    watch: { buildDelay: 300 },
  });
}

/** Writes a project the way the builders do (files, tsconfig with the NeoSyringe path) and returns its root. */
export function rolldownProject(files: Record<string, string>): string {
  return writeProject(files);
}

interface BuildStats {
  toString: (options?: object) => string;
}

/**
 * A webpack build that is expected to fail in a loader. It never rejects on stats errors: it returns their text.
 * The entry is `app.ts`. A callback error (no stats) is returned as its own text.
 */
export async function webpackBuildErrors(files: Record<string, string>): Promise<string> {
  const dir = writeProject(files);
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
    const webpack = pluginRequire('webpack') as {
      (config: object, callback: (error: Error | null, stats?: BuildStats) => void): WebpackCompiler;
    };
    const project = path.join(dir, 'tsconfig.json');
    return await new Promise<string>((resolve) => {
      let compiler: WebpackCompiler | undefined;
      const finish = (text: string): void => {
        if (!compiler) {
          resolve(text);
          return;
        }
        compiler.close(() => resolve(text));
      };
      try {
        compiler = webpack({
          mode: 'production',
          target: 'node',
          context: dir,
          entry: path.join(dir, 'app.ts'),
          output: { path: path.join(dir, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
          resolve: { extensions: ['.ts', '.js'] },
          module: { rules: [{ test: /\.ts$/, use: [loaderPath] }] },
          plugins: [plugin.neoSyringePlugin.webpack({ project })],
          // Production mode skips the emit hook on errors, and unplugin runs buildEnd in that hook.
          optimization: { emitOnErrors: true },
          infrastructureLogging: { level: 'error' },
        }, (error, stats) => {
          finish(error ? errorText(error) : stats ? stats.toString({ errors: true }) : '');
        });
      } catch (error) {
        finish(errorText(error));
      }
    });
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The Rspack twin of {@link webpackBuildErrors}: the text of the stats errors, never a rejection. */
export async function rspackBuildErrors(files: Record<string, string>): Promise<string> {
  const dir = writeProject(files);
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
    const { rspack } = pluginRequire('@rspack/core') as RspackModule;
    const project = path.join(dir, 'tsconfig.json');
    return await new Promise<string>((resolve) => {
      let compiler: RspackCompiler | undefined;
      const finish = (text: string): void => {
        if (!compiler) {
          resolve(text);
          return;
        }
        compiler.close(() => resolve(text));
      };
      try {
        compiler = rspack({
          mode: 'production',
          target: 'node',
          context: dir,
          entry: path.join(dir, 'app.ts'),
          output: { path: path.join(dir, 'dist'), filename: 'rspack.cjs', library: { type: 'commonjs2' } },
          resolve: { extensions: ['.ts', '.js'] },
          module: { rules: [{ test: /\.ts$/, use: [loaderPath] }] },
          plugins: [plugin.neoSyringePlugin.rspack({ project })],
          // Production mode skips the emit hook on errors, and unplugin runs buildEnd in that hook.
          optimization: { emitOnErrors: true },
          infrastructureLogging: { level: 'error' },
        });
        compiler.run((error, stats?: BuildStats) => {
          finish(error ? errorText(error) : stats ? stats.toString({ errors: true }) : '');
        });
      } catch (error) {
        finish(errorText(error));
      }
    });
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
}
