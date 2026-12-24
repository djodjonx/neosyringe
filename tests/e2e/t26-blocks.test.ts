import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T26: each build error prints the block of `neosyringe-check` (position, code, message, chain, fix) in every
// bundler. Real builds with the built plugin (packages/unplugin/dist) and the built CLI (packages/cli/dist).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const e2eRequire = createRequire(path.join(ROOT, 'packages/unplugin/package.json'));
const CLI = path.join(ROOT, 'packages/cli/dist/index.mjs');
const LOADER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers/esbuild-ts-loader.cjs');

// The reproduction of the issue: line 12 duplicates `ILogger`, line 13 needs the unregistered `IOther`.
const CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  '',
  'export interface ILogger { log(message: string): void }',
  'export interface IOther { x: number }',
  'export class ConsoleLogger implements ILogger { log(message: string): void { console.log(message); } }',
  'export class NeedsOther { constructor(public other: IOther) {} }',
  '',
  'export const container = defineBuilderConfig({',
  "  name: 'AppContainer',",
  '  injections: [',
  '    { token: useInterface<ILogger>(), provider: ConsoleLogger },',
  '    { token: useInterface<ILogger>(), provider: ConsoleLogger },',
  '    { token: NeedsOther }',
  '  ]',
  '});',
  '',
].join('\n');

const MAIN = [
  "import { container, NeedsOther } from './container';",
  '',
  'console.log(container.resolve(NeedsOther));',
  '',
].join('\n');

// A container with `useInterface()` and no type argument: the analysis throws on it.
const NO_ARGUMENT = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  '',
  'export interface ILogger { log(message: string): void }',
  'export class ConsoleLogger implements ILogger { log(message: string): void { console.log(message); } }',
  '',
  '// The registration below names no type.',
  'export const container = defineBuilderConfig({',
  "  name: 'AppContainer',",
  '  injections: [',
  '    { token: useInterface(), provider: ConsoleLogger }',
  '  ]',
  '});',
  '',
].join('\n');

const DUPLICATE_BLOCK = [
  'src/container.ts:12:7 error NEO_DUPLICATE_PROVIDER',
  "Duplicate registration: 'useInterface<ILogger>()' is already registered.",
  "Fix: Keep one declaration of 'ILogger': remove the duplicate.",
].join('\n');

const MISSING_BLOCK = [
  'src/container.ts:13:7 error NEO_MISSING_PROVIDER',
  "Missing injection: 'IOther' required by 'NeedsOther' is not registered in this builder nor its parents/extends",
  'Dependency chain: NeedsOther -> IOther',
  "Fix: Register 'IOther' in the same container as 'NeedsOther', in a parent container (useContainer) or in an extended partial.",
].join('\n');

const BOTH_BLOCKS = `${DUPLICATE_BLOCK}\n\n${MISSING_BLOCK}`;

const FILES = { 'src/container.ts': CONTAINER, 'src/main.ts': MAIN };

const trees: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of trees.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (error) {
      // Windows keeps the folder of a Rollup build busy after the build; the system cleans its temporary folder. Any other failure is real.
      const code = (error as { code?: string }).code;
      if (process.platform !== 'win32' || (code !== 'EBUSY' && code !== 'EPERM')) throw error;
    }
  }
});

/** The text without the color codes a bundler prints when the terminal supports them (CI does). */
function withoutColors(text: string): string {
  return text.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '');
}

function placeTree(files: Record<string, string>): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 't26-blocks-')));
  trees.push(dir);
  const syringe = path.join(ROOT, 'packages/neosyringe').replace(/\\/g, '/');
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** The blocks `neosyringe-check` prints for the project: the stdout paragraphs that start with `file:line:col error`. */
function cliBlocks(dir: string): string[] {
  const run = spawnSync(process.execPath, [CLI], { cwd: dir, encoding: 'utf8' });
  expect(run.status, run.stdout + run.stderr).toBe(1);
  return (run.stdout + run.stderr)
    .split('\n\n')
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => /^\S+:\d+:\d+ error NEO_/.test(paragraph));
}

interface PluginApi {
  neoSyringePlugin: Record<'esbuild' | 'rollup' | 'vite' | 'webpack', (options?: object) => object>;
}

interface EsbuildFailure {
  text: string;
  location: { file: string; line: number; column: number } | null;
}

async function esbuildFailures(dir: string): Promise<EsbuildFailure[]> {
  const plugin = e2eRequire('./dist/index.cjs') as PluginApi;
  const esbuild = e2eRequire('esbuild') as { build: (options: object) => Promise<unknown> };
  vi.stubEnv('NODE_ENV', 'production');
  try {
    await esbuild.build({
      absWorkingDir: dir,
      entryPoints: [path.join(dir, 'src/main.ts')],
      bundle: true,
      write: false,
      format: 'esm',
      logLevel: 'silent',
      tsconfig: path.join(dir, 'tsconfig.json'),
      plugins: [plugin.neoSyringePlugin.esbuild({ project: path.join(dir, 'tsconfig.json') })],
    });
    return [];
  } catch (error) {
    return (error as { errors?: EsbuildFailure[] }).errors ?? [];
  }
}

// TypeScript for Rollup: the plugin under test is 'pre', this one strips the types after it.
function rollupTypeScript(): object {
  const esbuild = e2eRequire('esbuild') as { transformSync: (code: string, options: object) => { code: string } };
  return {
    name: 't26-typescript',
    resolveId(source: string, importer: string | undefined) {
      if (source === '@djodjonx/neosyringe') return '\0t26-neosyringe';
      if (!importer || !source.startsWith('.')) return null;
      const base = path.resolve(path.dirname(importer), source);
      return existsSync(`${base}.ts`) ? `${base}.ts` : null;
    },
    load(id: string) {
      if (id !== '\0t26-neosyringe') return null;
      return 'export function defineBuilderConfig(config) { return config; }\nexport function useInterface() { return {}; }';
    },
    transform(code: string, id: string) {
      if (!id.endsWith('.ts')) return null;
      return { code: esbuild.transformSync(code, { loader: 'ts', format: 'esm', target: 'es2022' }).code };
    },
  };
}

/** Rollup has no root of its own: the plugin reads the working directory, which is the project in a real build. */
async function rollupFailure(dir: string): Promise<Record<string, unknown>> {
  const plugin = e2eRequire('./dist/index.cjs') as PluginApi;
  const rollup = e2eRequire('rollup') as { rollup: (options: object) => Promise<{ close: () => Promise<void> }> };
  vi.stubEnv('NODE_ENV', 'production');
  const previous = process.cwd();
  process.chdir(dir);
  try {
    const bundle = await rollup.rollup({
      input: path.join(dir, 'src/main.ts'),
      plugins: [plugin.neoSyringePlugin.rollup({ project: path.join(dir, 'tsconfig.json') }), rollupTypeScript()],
      onwarn() {},
    });
    await bundle.close();
  } catch (error) {
    return error as Record<string, unknown>;
  } finally {
    process.chdir(previous);
  }
  throw new Error('the rollup build did not fail');
}

async function viteFailure(dir: string, entry: string): Promise<Record<string, unknown>> {
  const plugin = e2eRequire('./dist/index.cjs') as PluginApi;
  const vite = e2eRequire('vite') as { build: (config: object) => Promise<unknown> };
  vi.stubEnv('NODE_ENV', 'production');
  try {
    await vite.build({
      configFile: false,
      mode: 'production',
      root: dir,
      publicDir: false,
      logLevel: 'silent',
      plugins: [plugin.neoSyringePlugin.vite({ project: path.join(dir, 'tsconfig.json') })],
      build: { lib: { entry: path.join(dir, entry), formats: ['es'], fileName: 'app' }, minify: false, write: false },
    });
  } catch (error) {
    return error as Record<string, unknown>;
  }
  throw new Error('the vite build did not fail');
}

/** The codes an error object carries in `analysisErrors`. Not the message: this reads the property. */
function analysisCodes(error: unknown): string[] {
  const list: unknown = typeof error === 'object' && error !== null && 'analysisErrors' in error ? error.analysisErrors : undefined;
  if (!Array.isArray(list)) return [];
  return list.map((item) => (typeof item === 'object' && item !== null && 'code' in item ? String(item.code) : '?'));
}

interface BundlerStats {
  toString: (options?: object) => string;
  compilation: { errors: { error?: unknown }[] };
}

/**
 * A webpack or Rspack build of the tree, run on the real directory (the module paths are the real ones), never rejected.
 * `entry` is `app.ts`. The stats come back with the loader errors.
 */
async function bundlerStats(kind: 'webpack' | 'rspack', dir: string): Promise<BundlerStats> {
  const plugin = e2eRequire('./dist/index.cjs') as PluginApi & { neoSyringePlugin: Record<'rspack', (options?: object) => object> };
  const config = (): object => ({
    mode: 'production',
    target: 'node',
    context: dir,
    entry: path.join(dir, 'app.ts'),
    output: { path: path.join(dir, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
    resolve: { extensions: ['.ts', '.js'] },
    module: { rules: [{ test: /\.ts$/, use: [LOADER] }] },
    plugins: [plugin.neoSyringePlugin[kind]({ project: path.join(dir, 'tsconfig.json') })],
    // Production mode skips the emit hook on errors, and unplugin runs buildEnd in that hook.
    optimization: { emitOnErrors: true },
    infrastructureLogging: { level: 'error' },
  });
  vi.stubEnv('NODE_ENV', 'production');
  return await new Promise<BundlerStats>((resolve, reject) => {
    if (kind === 'webpack') {
      const webpack = e2eRequire('webpack') as (
        options: object,
        callback: (error: Error | null, stats?: BundlerStats) => void,
      ) => { close: (done: () => void) => void };
      const compiler = webpack(config(), (error, stats) => {
        compiler.close(() => (error || !stats ? reject(error ?? new Error('no stats')) : resolve(stats)));
      });
      return;
    }
    const { rspack } = e2eRequire('@rspack/core') as {
      rspack: (options: object) => {
        run: (callback: (error: Error | null, stats?: BundlerStats) => void) => void;
        close: (done: () => void) => void;
      };
    };
    const compiler = rspack(config());
    compiler.run((error, stats) => {
      compiler.close(() => (error || !stats ? reject(error ?? new Error('no stats')) : resolve(stats)));
    });
  });
}

describe('T26 build errors print the block of the CLI', () => {
  it('T26 esbuild one error per block', async () => {
    const dir = placeTree(FILES);
    const errors = await esbuildFailures(dir);
    expect(errors.map((item) => item.location?.file), errors.map((item) => item.text).join('\n---\n')).toEqual(['src/container.ts', 'src/container.ts']);
    expect(errors.map((item) => item.location?.line)).toEqual([12, 13]);
    expect(errors[0]?.text.startsWith('src/container.ts:12:7 error NEO_DUPLICATE_PROVIDER')).toBe(true);
    expect(errors[1]?.text.startsWith('src/container.ts:13:7 error NEO_MISSING_PROVIDER')).toBe(true);
    for (const item of errors) expect(item.text).toContain('Fix:');
  }, 30_000);

  it('T26 rollup id, loc, both blocks', async () => {
    const dir = placeTree(FILES);
    const container = path.join(dir, 'src/container.ts');
    const error = await rollupFailure(dir);
    expect(error.id).toBe(container);
    // The program names the file with forward slashes, also on Windows.
    expect(error.loc).toEqual({ file: container.replace(/\\/g, '/'), line: 12, column: 6 });
    expect(String(error.message)).toContain(BOTH_BLOCKS);
  }, 30_000);

  it('T26 vite first position, no plugin frame', async () => {
    const dir = placeTree(FILES);
    const error = await viteFailure(dir, 'src/main.ts');
    const message = String(error.message);
    expect(message).toContain('src/container.ts:12:6');
    expect(message).toContain(BOTH_BLOCKS);
    expect(message).not.toContain('at compileWith');
  }, 30_000);

  it('T26 webpack and rspack both blocks, no stack', async () => {
    for (const kind of ['webpack', 'rspack'] as const) {
      const dir = placeTree({ ...FILES, 'app.ts': "import './src/main';\n" });
      const raw = withoutColors((await bundlerStats(kind, dir)).toString({ errors: true }));
      // Rspack draws a frame (`│`, `╰─▶`, `×`) in front of each line of an error: the blocks are read without it.
      const text = raw.split('\n').map((line) => line.replace(/^[\s│╰─▶×]+/, '')).join('\n');
      // webpack 5.114 writes the code of the error in its title: `ERROR[ERR_WEBPACK_MODULE_BUILD] in`.
      const at = text.search(/ERROR(\[\w+\])? in \.\/src\/container\.ts/);
      expect.soft(at, `${kind}: ${text}`).toBeGreaterThanOrEqual(0);
      expect.soft(text.slice(Math.max(at, 0)), kind).toContain(BOTH_BLOCKS);
      // No frame of the plugin, in the text as printed and once the frame of Rspack is removed.
      expect.soft(raw, kind).not.toMatch(/^\s+at /m);
      expect.soft(text, kind).not.toMatch(/^at \S/m);
    }
  }, 60_000);

  it('T26 esbuild block equals CLI block', async () => {
    const dir = placeTree(FILES);
    const errors = await esbuildFailures(dir);
    const blocks = cliBlocks(dir);
    expect(blocks).toEqual([DUPLICATE_BLOCK, MISSING_BLOCK]);
    expect(errors.map((item) => item.text)).toEqual(blocks);
  }, 30_000);

  it('T26 useInterface without argument is NEO_CONFIG_UNSUPPORTED', async () => {
    const dir = placeTree({
      'src/container.ts': NO_ARGUMENT,
      'src/main.ts': "import { container } from './container';\nconsole.log(container);\n",
    });
    const errors = await esbuildFailures(dir);
    const blocks = cliBlocks(dir);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.startsWith('src/container.ts:7:26 error NEO_CONFIG_UNSUPPORTED\n')).toBe(true);
    expect(errors, errors.map((item) => item.text).join('\n---\n')).toHaveLength(1);
    expect(errors[0]?.text).toBe(blocks[0]);
    expect(errors[0]?.text).toContain('\nFix: ');
  }, 30_000);

  it('T26 vite buildEnd usage block and Fix', async () => {
    const dir = placeTree({
      'types.ts': 'export interface ILogger { log(m: string): string }\nexport interface IMissing { x: number }\nexport class ConsoleLogger implements ILogger { log(m: string) { return m; } }\n',
      'container.ts': [
        "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
        "import { ConsoleLogger, type ILogger } from './types';",
        "export const container = defineBuilderConfig({ name: 'A', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });",
        '',
      ].join('\n'),
      'use.ts': [
        "import { useInterface } from '@djodjonx/neosyringe';",
        "import { container } from './container';",
        "import type { IMissing } from './types';",
        'export const broken = () => container.resolve(useInterface<IMissing>());',
        '',
      ].join('\n'),
    });
    const error = await viteFailure(dir, 'use.ts');
    const message = withoutColors(String(error.message));
    // Vite prints the block as it is; on Windows the temporary folder may come through its short name, so a folder may precede `use.ts`.
    expect(message).toMatch(/^(?:.*[\\/])?use\.ts:4:\d+ error NEO_MISSING_PROVIDER$/m);
    expect(message).toContain("\nFix: Register 'IMissing' in this container, in a parent container (useContainer) or in an extended partial.");
  }, 30_000);

  // The two checks below keep what the thrown object carries. They are green on the base: the build already
  // throws an error with `analysisErrors`. Their mutation (drop the property from the error) turns them red.
  it('T26 rollup and vite keep analysisErrors', async () => {
    const dir = placeTree(FILES);
    expect(analysisCodes(await rollupFailure(dir))).toEqual(['NEO_DUPLICATE_PROVIDER', 'NEO_MISSING_PROVIDER']);
    // Vite wraps the error of the transform in a Rolldown error: the codes are read where Rolldown keeps them.
    const wrapped = await viteFailure(dir, 'src/main.ts');
    const carried = [wrapped, wrapped.cause, ...(Array.isArray(wrapped.errors) ? (wrapped.errors as unknown[]) : [])];
    expect(carried.map((item) => analysisCodes(item)).some((codes) => codes.join() === 'NEO_DUPLICATE_PROVIDER,NEO_MISSING_PROVIDER')).toBe(true);
  }, 30_000);

  // Rspack runs the loader in its Rust core: the error crosses as text, so its object cannot be read. The loader
  // (`runInLoader`) is the same code for both, so the webpack object stands for both.
  it('T26 webpack loader keeps analysisErrors', async () => {
    const dir = placeTree({ ...FILES, 'app.ts': "import './src/main';\n" });
    const stats = await bundlerStats('webpack', dir);
    const errors = stats.compilation.errors.map((item) => item.error);
    expect(errors.map((error) => analysisCodes(error))).toEqual([['NEO_DUPLICATE_PROVIDER', 'NEO_MISSING_PROVIDER']]);
  }, 30_000);

  it('T26 esbuild names the invalid container', async () => {
    const dir = placeTree({
      'src/good.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        'export class Fine {}',
        "export const good = defineBuilderConfig({ name: 'Good', injections: [{ token: Fine }] });",
        '',
      ].join('\n'),
      'src/bad.ts': CONTAINER,
      'src/main.ts': "import { good } from './good';\nimport { container } from './bad';\nconsole.log(good, container);\n",
    });
    const errors = await esbuildFailures(dir);
    expect(errors, errors.map((item) => item.text).join('\n---\n')).toHaveLength(2);
    expect(errors.map((item) => item.location?.file)).toEqual(['src/bad.ts', 'src/bad.ts']);
    expect(errors.map((item) => item.text.split('\n')[0])).toEqual([
      'src/bad.ts:12:7 error NEO_DUPLICATE_PROVIDER',
      'src/bad.ts:13:7 error NEO_MISSING_PROVIDER',
    ]);
  }, 30_000);
});

// The plugin called with no bundler context (a hook run as a plain function): there is no `this.error`.
describe('T26 a transform with no bundler context throws the formatted block', () => {
  it('T26 unbound transform throws the block', () => {
    const dir = placeTree(FILES);
    const previous = process.cwd();
    const plugin = e2eRequire('./dist/index.cjs') as {
      neoSyringePlugin: { vite: (options?: object) => { transform(code: string, id: string): unknown } };
    };
    vi.stubEnv('NODE_ENV', 'production');
    process.chdir(dir);
    try {
      const built = plugin.neoSyringePlugin.vite();
      let thrown: unknown;
      try {
        built.transform(CONTAINER, path.join(dir, 'src/container.ts'));
      } catch (error) {
        thrown = error;
      }
      expect(thrown, 'the transform did not throw').toBeInstanceOf(Error);
      expect((thrown as Error).message).toContain(BOTH_BLOCKS);
      expect(analysisCodes(thrown)).toEqual(['NEO_DUPLICATE_PROVIDER', 'NEO_MISSING_PROVIDER']);
    } finally {
      process.chdir(previous);
    }
  });

  it('T26 buildEnd keeps analysisErrors', () => {
    const dir = placeTree({
      'types.ts': 'export interface ILogger { log(m: string): string }\nexport interface IMissing { x: number }\nexport class ConsoleLogger implements ILogger { log(m: string) { return m; } }\n',
      'container.ts': [
        "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
        "import { ConsoleLogger, type ILogger } from './types';",
        "export const container = defineBuilderConfig({ name: 'A', injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }] });",
        '',
      ].join('\n'),
      'use.ts': [
        "import { useInterface } from '@djodjonx/neosyringe';",
        "import { container } from './container';",
        "import type { IMissing } from './types';",
        'export const broken = () => container.resolve(useInterface<IMissing>());',
        '',
      ].join('\n'),
    });
    const previous = process.cwd();
    const plugin = e2eRequire('./dist/index.cjs') as {
      neoSyringePlugin: { vite: (options?: object) => { transform(code: string, id: string): unknown; buildEnd(): void } };
    };
    vi.stubEnv('NODE_ENV', 'production');
    process.chdir(dir);
    try {
      const built = plugin.neoSyringePlugin.vite();
      for (const file of ['container.ts', 'use.ts']) {
        built.transform(readFileSync(path.join(dir, file), 'utf8'), path.join(dir, file));
      }
      let thrown: unknown;
      try {
        built.buildEnd();
      } catch (error) {
        thrown = error;
      }
      expect(thrown, 'buildEnd did not throw').toBeInstanceOf(Error);
      expect(analysisCodes(thrown)).toEqual(['NEO_MISSING_PROVIDER']);
    } finally {
      process.chdir(previous);
    }
  });
});
