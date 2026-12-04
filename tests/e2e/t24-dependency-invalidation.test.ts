import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWithRspack, buildWithWebpack, errorText, type RepeatedBuild } from './helpers/bundler-builds';

// A container computed from another file. The second build reuses the cache directory.
// The built plugin is packages/unplugin/dist (tests/e2e/helpers/bundler-builds.ts).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const loaderPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers/esbuild-ts-loader.cjs');
const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');

/** The text of `new Name(...)`, parentheses balanced, so a later `_get_Db_` in the file does not count. */
function constructorCall(code: string, name: string): string {
  const marker = `new ${name}(`;
  const start = code.indexOf(marker);
  if (start < 0) return '';
  let depth = 0;
  for (let index = start + marker.length - 1; index < code.length; index += 1) {
    const char = code[index];
    if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return code.slice(start, index + 1);
    }
  }
  return '';
}
const dirs: string[] = [];

const SERVICES = [
  'export interface ILogger { log(m: string): void }',
  'export class ConsoleLogger implements ILogger { log(m: string) { console.log(m); } }',
  'export class Db { q() { return 1; } }',
  'export class UserService { constructor(private logger: ILogger) {} }',
  '',
].join('\n');

const SERVICES_DB = [
  'export interface ILogger { log(m: string): void }',
  'export class ConsoleLogger implements ILogger { log(m: string) { console.log(m); } }',
  'export class Db { q() { return 1; } }',
  'export class UserService { constructor(private logger: ILogger, private db: Db) {} }',
  '',
].join('\n');

const SERVICES_BAD = [
  'export interface ILogger { log(m: string): void }',
  'export class ConsoleLogger implements ILogger { log(m: string) { console.log(m); } }',
  'export class Db { q() { return 1; } }',
  'export class Unregistered {}',
  'export class UserService { constructor(public logger: ILogger, public ghost: Unregistered) {} }',
  '',
].join('\n');

const CONTAINER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import { ConsoleLogger, Db, UserService, type ILogger } from './services';",
  'export const container = defineBuilderConfig({ name: \'App\', injections: [',
  '  { token: useInterface<ILogger>(), provider: ConsoleLogger }, { token: Db }, { token: UserService },',
  '] });',
  '',
].join('\n');

const APP = [
  "import { container } from './container';",
  'export { container };',
  '',
].join('\n');

const PARTIAL = [
  "import { definePartialConfig } from '@djodjonx/neosyringe';",
  'export const partial = definePartialConfig({ injections: [] });',
  '',
].join('\n');

const PARTIAL_MAIL = [
  "import { definePartialConfig } from '@djodjonx/neosyringe';",
  "import { Mailer } from './mailer';",
  'export const partial = definePartialConfig({ injections: [{ token: Mailer }] });',
  '',
].join('\n');

const BARREL = "export { partial } from './partial';\n";
const MAILER = 'export class Mailer { send() { return 1; } }\n';
const CONTAINER_PARTIAL = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { partial } from './index';",
  'export const container = defineBuilderConfig({ name: \'App\', extends: [partial], injections: [] });',
  '',
].join('\n');

afterEach(() => {
  // rmSync of .rspack-cache hit ENOTEMPTY on CI (runs 47201142293, 47318763888); retry the removal.
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  dirs.length = 0;
});

function keep(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't24-deps-'));
  dirs.push(dir);
  return dir;
}

function filesOf(services: string): Record<string, string> {
  return { 'app.ts': APP, 'container.ts': CONTAINER, 'services.ts': services };
}

function partialFiles(partial: string): Record<string, string> {
  return {
    'app.ts': APP,
    'container.ts': CONTAINER_PARTIAL,
    'index.ts': BARREL,
    'partial.ts': partial,
    'mailer.ts': MAILER,
  };
}

function webpackCache(dir: string): RepeatedBuild {
  return { dir, cache: { type: 'filesystem', cacheDirectory: path.join(dir, '.cache') } };
}

function rspackCache(dir: string): RepeatedBuild {
  return { dir, cache: { type: 'persistent', storage: { directory: path.join(dir, '.rspack-cache') } } };
}

function restoreEnv(previous: string | undefined): void {
  if (previous === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV');
  else process.env.NODE_ENV = previous;
}

interface RollupWatcher {
  on: (event: 'event', handler: (event: { code: string; error?: Error }) => void) => void;
  close: () => Promise<void>;
}

interface PluginApi {
  neoSyringePlugin: {
    rollup: (options: { project: string }) => object;
    webpack: (options: { project: string }) => { apply: (compiler: object) => void };
  };
}

interface EsbuildTransform {
  transformSync: (code: string, options: { loader: 'ts'; format: 'esm'; target: 'es2022' }) => { code: string };
}

function typescriptPlugin(): object {
  const esbuild = pluginRequire('esbuild') as EsbuildTransform;
  return {
    name: 't24-typescript',
    resolveId(source: string, importer: string | undefined) {
      if (source === '@djodjonx/neosyringe') return '\0t24-neosyringe';
      if (!importer || !source.startsWith('.')) return null;
      const base = path.resolve(path.dirname(importer), source);
      if (existsSync(base)) return base;
      if (existsSync(`${base}.ts`)) return `${base}.ts`;
      return null;
    },
    load(id: string) {
      if (id !== '\0t24-neosyringe') return null;
      return [
        'export function defineBuilderConfig(config) { return config; }',
        'export function definePartialConfig(config) { return config; }',
        'export function useInterface() { return {}; }',
      ].join('\n');
    },
    transform(code: string, id: string) {
      if (!id.endsWith('.ts')) return null;
      return { code: esbuild.transformSync(code, { loader: 'ts', format: 'esm', target: 'es2022' }).code };
    },
  };
}

function place(dir: string, name: string, text: string): void {
  const full = path.join(dir, name);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function writeTsconfig(dir: string, text: string): string {
  const project = path.join(dir, 'tsconfig.json');
  writeFileSync(project, text);
  return project;
}

function standardTsconfig(): string {
  return JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  });
}

describe('t24 dependency invalidation', () => {
  it('t24 webpack filesystem cache picks up a constructor change', async () => {
    const dir = keep();
    const options = webpackCache(dir);
    await buildWithWebpack(filesOf(SERVICES), options);
    const second = await buildWithWebpack(filesOf(SERVICES_DB), options);
    expect(constructorCall(second.code, 'UserService')).toContain('_get_Db_');
  }, 60_000);

  it('t24 rspack persistent cache picks up a constructor change', async () => {
    const dir = keep();
    const options = rspackCache(dir);
    await buildWithRspack(filesOf(SERVICES), options);
    const second = await buildWithRspack(filesOf(SERVICES_DB), options);
    expect(constructorCall(second.code, 'UserService')).toContain('_get_Db_');
  }, 60_000);

  it('t24 rollup watch rebuild writes the new call', async () => {
    const dir = keep();
    place(dir, 'container.ts', CONTAINER);
    place(dir, 'services.ts', SERVICES);
    const project = writeTsconfig(dir, standardTsconfig());
    const previous = process.env.NODE_ENV;
    let watcher: RollupWatcher | undefined;
    try {
      process.env.NODE_ENV = 'production';
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as { watch: (options: object) => RollupWatcher };
      const output = path.join(dir, 'out.cjs');
      watcher = rollup.watch({
        input: path.join(dir, 'container.ts'),
        output: { file: output, format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false },
        plugins: [plugin.neoSyringePlugin.rollup({ project }), typescriptPlugin()],
        onwarn() {},
      });
      let pending = 0;
      const waiters: Array<(error?: Error) => void> = [];
      watcher.on('event', (event) => {
        if (event.code !== 'END' && event.code !== 'ERROR') return;
        const error = event.code === 'ERROR' ? event.error ?? new Error('rollup watch error') : undefined;
        const waiter = waiters.shift();
        if (waiter) waiter(error);
        else if (error) pending = -1;
        else pending += 1;
      });
      const nextEnd = (): Promise<void> => new Promise((resolve, reject) => {
        const settle = (error?: Error): void => {
          if (error) reject(error);
          else resolve();
        };
        if (pending > 0) {
          pending -= 1;
          settle();
          return;
        }
        if (pending < 0) {
          pending = 0;
          reject(new Error('rollup watch error'));
          return;
        }
        waiters.push(settle);
      });
      await nextEnd();
      place(dir, 'services.ts', SERVICES_DB);
      await nextEnd();
      expect(constructorCall(readFileSync(output, 'utf8'), 'UserService')).toContain('_get_Db_');
    } finally {
      try {
        await watcher?.close();
      } finally {
        restoreEnv(previous);
      }
    }
  }, 60_000);

  it('t24 webpack watch rebuild writes the new call', async () => {
    const dir = keep();
    place(dir, 'app.ts', APP);
    place(dir, 'container.ts', CONTAINER);
    place(dir, 'services.ts', SERVICES);
    const project = writeTsconfig(dir, standardTsconfig());
    const previous = process.env.NODE_ENV;
    let watching: { close: (callback: () => void) => void } | undefined;
    try {
      process.env.NODE_ENV = 'production';
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const webpack = pluginRequire('webpack') as (config: object) => {
        hooks: {
          done: { tap: (name: string, handler: (stats: { hasErrors: () => boolean; toString: () => string }) => void) => void };
        };
        watch: (options: object, callback: (error: Error | null) => void) => { close: (callback: () => void) => void };
      };
      const compiler = webpack({
        mode: 'production',
        target: 'node',
        context: dir,
        entry: path.join(dir, 'app.ts'),
        output: { path: path.join(dir, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
        resolve: { extensions: ['.ts', '.js'] },
        module: { rules: [{ test: /\.ts$/, use: [loaderPath] }] },
        plugins: [plugin.neoSyringePlugin.webpack({ project })],
        infrastructureLogging: { level: 'error' },
        optimization: { minimize: false },
        // Without a declared file dependency, an unaffected module is restored and its loader does not run again.
        cache: { type: 'memory' },
        experiments: { cacheUnaffected: true },
      });
      let pending = 0;
      let failure: Error | undefined;
      const waiters: Array<(error?: Error) => void> = [];
      compiler.hooks.done.tap('t24', (stats) => {
        const error = stats.hasErrors() ? new Error(stats.toString()) : failure;
        const waiter = waiters.shift();
        if (waiter) waiter(error);
        else if (error) failure = error;
        else pending += 1;
      });
      const nextDone = (): Promise<void> => new Promise((resolve, reject) => {
        const settle = (error?: Error): void => {
          if (error) reject(error);
          else resolve();
        };
        if (failure) {
          reject(failure);
          return;
        }
        if (pending > 0) {
          pending -= 1;
          settle();
          return;
        }
        waiters.push(settle);
      });
      watching = compiler.watch({}, () => {});
      await nextDone();
      place(dir, 'services.ts', SERVICES_DB);
      await nextDone();
      expect(constructorCall(readFileSync(path.join(dir, 'dist', 'app.cjs'), 'utf8'), 'UserService')).toContain('_get_Db_');
    } finally {
      try {
        if (watching) {
          const opened = watching;
          await new Promise<void>((resolve) => opened.close(() => resolve()));
        }
      } finally {
        restoreEnv(previous);
      }
    }
  }, 60_000);

  it('t24 rspack cached build refuses an unregistered dependency', async () => {
    const dir = keep();
    const options = rspackCache(dir);
    await buildWithRspack(filesOf(SERVICES), options);
    let error: unknown;
    try {
      await buildWithRspack(filesOf(SERVICES_BAD), options);
    } catch (caught) {
      error = caught;
    }
    expect(errorText(error)).toContain("Missing injection: 'Unregistered'");
  }, 60_000);

  it('t24 partial behind a barrel webpack', async () => {
    const dir = keep();
    const options = webpackCache(dir);
    await buildWithWebpack(partialFiles(PARTIAL), options);
    const second = await buildWithWebpack(partialFiles(PARTIAL_MAIL), options);
    expect(second.code).toContain('_get_Mailer_');
  }, 60_000);

  it('t24 partial behind a barrel rspack', async () => {
    const dir = keep();
    const options = rspackCache(dir);
    await buildWithRspack(partialFiles(PARTIAL), options);
    const second = await buildWithRspack(partialFiles(PARTIAL_MAIL), options);
    expect(second.code).toContain('_get_Mailer_');
  }, 60_000);

  it('t24 partial behind a barrel rollup', async () => {
    const dir = keep();
    place(dir, 'container.ts', CONTAINER_PARTIAL);
    place(dir, 'index.ts', BARREL);
    place(dir, 'partial.ts', PARTIAL);
    place(dir, 'mailer.ts', MAILER);
    const project = writeTsconfig(dir, standardTsconfig());
    const previous = process.env.NODE_ENV;
    let watcher: RollupWatcher | undefined;
    try {
      process.env.NODE_ENV = 'production';
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as { watch: (options: object) => RollupWatcher };
      const output = path.join(dir, 'out.cjs');
      watcher = rollup.watch({
        input: path.join(dir, 'container.ts'),
        output: { file: output, format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false },
        plugins: [plugin.neoSyringePlugin.rollup({ project }), typescriptPlugin()],
        onwarn() {},
      });
      let pending = 0;
      const waiters: Array<(error?: Error) => void> = [];
      watcher.on('event', (event) => {
        if (event.code !== 'END' && event.code !== 'ERROR') return;
        const error = event.code === 'ERROR' ? event.error ?? new Error('rollup watch error') : undefined;
        const waiter = waiters.shift();
        if (waiter) waiter(error);
        else if (error) pending = -1;
        else pending += 1;
      });
      const nextEnd = (): Promise<void> => new Promise((resolve, reject) => {
        const settle = (error?: Error): void => {
          if (error) reject(error);
          else resolve();
        };
        if (pending > 0) {
          pending -= 1;
          settle();
          return;
        }
        if (pending < 0) {
          pending = 0;
          reject(new Error('rollup watch error'));
          return;
        }
        waiters.push(settle);
      });
      await nextEnd();
      place(dir, 'partial.ts', PARTIAL_MAIL);
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('rollup watch did not rebuild')), 20_000);
        nextEnd().then(() => {
          clearTimeout(timer);
          resolve();
        }, (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        });
      });
      expect(readFileSync(output, 'utf8')).toContain('_get_Mailer_');
    } finally {
      try {
        await watcher?.close();
      } finally {
        restoreEnv(previous);
      }
    }
  }, 60_000);

  it('t24 tsconfig chain and manifest are declared', async () => {
    const dir = keep();
    const base = path.join(dir, 'tsconfig.base.json');
    const manifest = path.join(dir, 'node_modules/@acme/tokens/package.json');
    place(dir, 'tsconfig.base.json', JSON.stringify({ compilerOptions: { target: 'ES2022' } }));
    place(dir, 'node_modules/@acme/tokens/package.json', JSON.stringify({
      name: '@acme/tokens',
      types: 'index.d.ts',
      neosyringe: { tokensManifest: './tokens.json' },
    }));
    place(dir, 'node_modules/@acme/tokens/tokens.json', JSON.stringify({
      schemaVersion: 1,
      packageName: '@acme/tokens',
      contractVersion: '1',
      tokens: [],
    }));
    place(dir, 'node_modules/@acme/tokens/index.d.ts', 'export interface Marker { readonly id: string }\n');
    place(dir, 'container.ts', [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      "import type { Marker } from '@acme/tokens';",
      'export type Kept = Marker;',
      'export class Local {}',
      "export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Local }] });",
      '',
    ].join('\n'));
    const project = writeTsconfig(dir, JSON.stringify({
      extends: './tsconfig.base.json',
      compilerOptions: {
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        baseUrl: '.',
        paths: { '@djodjonx/neosyringe': [syringe] },
      },
      include: ['container.ts'],
    }));
    const previous = process.env.NODE_ENV;
    let bundle: { watchFiles: string[]; close: () => Promise<void> } | undefined;
    try {
      process.env.NODE_ENV = 'production';
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as {
        rollup: (options: object) => Promise<{ watchFiles: string[]; close: () => Promise<void> }>;
      };
      bundle = await rollup.rollup({
        input: path.join(dir, 'container.ts'),
        treeshake: false,
        plugins: [plugin.neoSyringePlugin.rollup({ project }), typescriptPlugin()],
        onwarn() {},
      });
      const watched = bundle.watchFiles.map((file) => file.replace(/\\/g, '/'));
      expect(watched).toEqual(expect.arrayContaining([
        realpathSync(base).replace(/\\/g, '/'),
        realpathSync(manifest).replace(/\\/g, '/'),
      ]));
    } finally {
      try {
        await bundle?.close();
      } finally {
        restoreEnv(previous);
      }
    }
  }, 60_000);

  it('t24 nothing changed rebuild gives the same bundle text', async () => {
    const dir = keep();
    const options = webpackCache(dir);
    const files = filesOf(SERVICES);
    const first = await buildWithWebpack(files, options);
    const second = await buildWithWebpack(files, options);
    expect(second.code).toBe(first.code);
  }, 60_000);
});
