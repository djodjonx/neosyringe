import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildWithRspack, buildWithWebpack, errorText, type RepeatedBuild } from './helpers/bundler-builds';
import { removeTree } from './helpers/remove-tree';
import { memberBuilding, wiresTo } from './helpers/short-members';

// A container computed from another file. The second build reuses the cache directory.
// The built plugin is packages/unplugin/dist (tests/e2e/helpers/bundler-builds.ts).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const loaderPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers/esbuild-ts-loader.cjs');
const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');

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

/**
 * The deadline of each rollup END wait, in milliseconds. Measured over 40 isolated runs on macOS (the base
 * waits, before the fix): the first END took 99-895 ms and the rebuild END 134-251 ms. 20_000 is the former deadline
 * of the barrel test and leaves 22 times the slowest first END for Windows CI. Two waits per test, so
 * a hung run is named by its own message at 40_000 ms at the latest, inside the 60_000 ms test timeout.
 */
const ROLLUP_WATCH_DEADLINE_MS = 20_000;

interface EndSource {
  on: (event: 'event', handler: (event: { code: string; error?: Error }) => void) => void;
}

/** The pause between two rewrites of the file, while rollup's watcher has not reported a change. */
const ROLLUP_WATCH_ROUND_MS = 250;

/** A text made different on each round, so every rewrite is a change on every file system. */
function round(text: string, number: number): string {
  return `${text}// write ${number}\n`;
}

/** A plugin that tells `onChange` each time rollup's own watcher reports a change of the file called `name`. */
function changeReporter(name: string, onChange: () => void): object {
  return {
    name: 't24-change-reporter',
    watchChange(id: string) {
      if (path.basename(id) === name) onChange();
    },
  };
}

/**
 * Follows the events of a rollup watcher. A run is one START and one END. Rollup adds a file to its own file
 * watcher (ignoreInitial: true) before BUNDLE_END, and the scan of that watcher ends later without an event:
 * a write made in between is lost. So a write is repeated until rollup reports it, and only then is the END awaited.
 */
function watchProbe(source: EndSource) {
  let starts = 0;
  let ends = 0;
  let changes = 0;
  let endsAtFirstChange: number | undefined;
  // the ERROR of the run in flight or of the last run; a START (the next run) clears it
  let failure: Error | undefined;
  const wake = new Set<() => void>();
  const wakeAll = (): void => {
    for (const listener of wake) listener();
  };
  source.on('event', (event) => {
    if (event.code === 'START') {
      starts += 1;
      failure = undefined;
    } else if (event.code === 'END') ends += 1;
    else if (event.code === 'ERROR') failure = event.error ?? new Error('rollup watch error');
    else return;
    wakeAll();
  });
  const expired = (what: string, budgetMs: number, detail: string): Error =>
    new Error(`rollup watch: ${what} did not arrive within ${budgetMs} ms (${detail}${failure ? `; last ERROR: ${failure.message}` : ''})`);
  const until = (what: string, deadlineAt: number, budgetMs: number, done: () => boolean, detail: () => string): Promise<void> =>
    new Promise((resolve, reject) => {
      const finish = (error?: Error): void => {
        clearTimeout(timer);
        wake.delete(check);
        if (error) reject(error);
        else resolve();
      };
      const check = (): void => {
        if (done()) finish();
      };
      const timer = setTimeout(() => finish(expired(what, budgetMs, detail())), Math.max(deadlineAt - Date.now(), 0));
      wake.add(check);
      check();
    });
  const pause = (ms: number): Promise<void> => new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      wake.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    wake.add(done);
  });
  // rollup starts a queued rerun from a timer it sets after the END: let those timers run
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setImmediate(resolve));
  };
  return {
    /** Rollup's watcher saw a write of the file. Call it from `changeReporter`. */
    changed(): void {
      changes += 1;
      endsAtFirstChange ??= ends;
      wakeAll();
    },
    /** The first END: no run in flight, and the run did not fail. */
    async ready(what: string, deadlineMs: number): Promise<void> {
      await until(what, Date.now() + deadlineMs, deadlineMs, () => ends > 0 && starts === ends, () => `${starts} START, ${ends} END`);
      if (failure) throw failure;
    },
    /**
     * Rewrite the file (`write(round)`, a different text each round) until rollup reports a change, then wait for
     * the END of the run it starts. Writing stops at the first change. An END with a run still in flight or a
     * further change pending is not the last one: the wait goes on, so nothing is read while a run still writes.
     * An ERROR of a run that a later run replaces is dropped. The writes and the END share one deadline.
     */
    async rebuilt(what: string, deadlineMs: number, write: (round: number) => void): Promise<void> {
      const deadlineAt = Date.now() + deadlineMs;
      const changesBefore = changes;
      endsAtFirstChange = undefined;
      let writes = 0;
      const detail = (): string => `${writes} writes, ${changes - changesBefore} changes seen, ${starts} START, ${ends} END`;
      while (changes === changesBefore) {
        if (Date.now() >= deadlineAt) throw expired(what, deadlineMs, detail());
        write(writes);
        writes += 1;
        await pause(Math.min(ROLLUP_WATCH_ROUND_MS, Math.max(deadlineAt - Date.now(), 0)));
      }
      let floor = endsAtFirstChange ?? ends;
      for (;;) {
        await until(what, deadlineAt, deadlineMs, () => ends > floor && starts === ends, detail);
        const seen = changes;
        await settle();
        if (starts === ends && changes === seen) break;
        floor = ends;
      }
      if (failure) throw failure;
    },
  };
}

afterEach(async () => {
  for (const dir of dirs.splice(0)) await removeTree(dir);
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

interface RollupWatcher {
  on: (event: 'event', handler: (event: { code: string; error?: Error }) => void) => void;
  close: () => Promise<void>;
}

interface PluginApi {
  neoSyringePlugin: {
    esbuild: (options: { project: string }) => EsbuildPlugin;
    rollup: (options: { project: string }) => object;
    webpack: (options: { project: string }) => { apply: (compiler: object) => void };
  };
}

interface EsbuildPlugin {
  name: string;
  setup: (build: unknown) => void;
}

interface EsbuildContext {
  rebuild: () => Promise<unknown>;
  watch: () => Promise<void>;
  dispose: () => Promise<void>;
}

interface EsbuildApi {
  context: (options: object) => Promise<EsbuildContext>;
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

const EDGE_MODELS = [
  'export class Db { q() { return 1; } }',
  'export class Cache { get() { return 2; } }',
  '',
].join('\n');

/** The type the constructor of UserService names, behind a type-only import: no bundle ever contains types.ts. */
function edgeTypes(target: string): string {
  return [`import type { Db, Cache } from './models';`, `export type Handle = ${target};`, ''].join('\n');
}

const EDGE_SERVICES = [
  "import type { Handle } from './types';",
  'export class UserService { constructor(private handle: Handle) {} }',
  '',
].join('\n');

/** The second parameter names `Extra`, a type-only alias: Db at first, then the class nobody registers. */
const EDGE_SERVICES_EXTRA = [
  "import type { Handle, Extra } from './types';",
  'export class UserService { constructor(private handle: Handle, private extra: Extra) {} }',
  '',
].join('\n');

function edgeExtra(target: string): string {
  return [`import type { Db } from './models';`, `import type { Ghost } from './ghost';`, `export type Handle = Db;`, `export type Extra = ${target};`, ''].join('\n');
}

const EDGE_CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { Db, Cache } from './models';",
  "import { UserService } from './services';",
  "export const container = defineBuilderConfig({ name: 'App', injections: [{ token: Db }, { token: Cache }, { token: UserService }] });",
  '',
].join('\n');

function edgeFiles(dir: string): void {
  place(dir, 'container.ts', EDGE_CONTAINER);
  place(dir, 'models.ts', EDGE_MODELS);
  place(dir, 'types.ts', edgeTypes('Db'));
  place(dir, 'services.ts', EDGE_SERVICES);
  place(dir, 'ghost.ts', 'export class Ghost {}\n');
}

/**
 * A real esbuild context on the built plugin. `latest()` is the bundle text of the last build that ended without errors,
 * `failure()` the error text of the last build, `ends()` the number of builds that ended.
 */
async function openEsbuild(dir: string): Promise<{ context: EsbuildContext; latest: () => string; failure: () => string; ends: () => number }> {
  const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
  const esbuild = pluginRequire('esbuild') as EsbuildApi;
  let latestText = '';
  let failureText = '';
  let ended = 0;
  const context = await esbuild.context({
    absWorkingDir: dir,
    entryPoints: [path.join(dir, 'container.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    alias: { '@djodjonx/neosyringe': path.join(syringe, 'dist/index.mjs') },
    plugins: [
      plugin.neoSyringePlugin.esbuild({ project: path.join(dir, 'tsconfig.json') }),
      {
        name: 't24-latest',
        setup(build: { onEnd: (callback: (result: { errors: { text: string }[]; outputFiles?: { text: string }[] }) => void) => void }) {
          build.onEnd((result) => {
            failureText = result.errors.map((error) => error.text).join('\n');
            if (result.errors.length === 0 && result.outputFiles?.[0]) latestText = result.outputFiles[0].text;
            ended += 1;
          });
        },
      },
    ],
  });
  return { context, latest: () => latestText, failure: () => failureText, ends: () => ended };
}

async function until(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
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
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  });
}

interface WebpackStats {
  hasErrors: () => boolean;
  toString: () => string;
}

interface WebpackWatching {
  invalidate: () => void;
  close: (callback: () => void) => void;
}

type WebpackWatch = (config: object) => {
  hooks: { done: { tap: (name: string, handler: (stats: WebpackStats) => void) => void } };
  watch: (options: object, callback: (error: Error | null) => void) => WebpackWatching;
};

interface WatchedWebpack {
  /** The first build: its bundle is written. */
  ready: () => Promise<void>;
  /** The edit `write(round)` makes is in the written bundle: `UserService` is wired to the Db. */
  rebuilt: (write: (round: number) => void) => Promise<void>;
  /** The text of the written bundle. */
  output: () => string;
}

/**
 * A webpack watch of CONTAINER and SERVICES on the built plugin, closed after `body`. `extraDone` makes webpack
 * build once more, on the old files, from the first `done`.
 */
async function inWebpackWatch(dir: string, options: { extraDone?: boolean }, body: (watched: WatchedWebpack) => Promise<void>): Promise<void> {
  place(dir, 'app.ts', APP);
  place(dir, 'container.ts', CONTAINER);
  place(dir, 'services.ts', SERVICES);
  const project = writeTsconfig(dir, standardTsconfig());
  let watching: WebpackWatching | undefined;
  try {
    vi.stubEnv('NODE_ENV', 'production');
    const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
    const webpack = pluginRequire('webpack') as WebpackWatch;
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
    let builds = 0;
    let pending = 0;
    let failure: Error | undefined;
    const waiters: Array<(error?: Error) => void> = [];
    compiler.hooks.done.tap('t24', (stats) => {
      builds += 1;
      if (options.extraDone && builds === 1) watching?.invalidate();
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
    await body({
      ready: nextDone,
      rebuilt: async (write) => {
        write(0);
        await nextDone();
      },
      output: () => readFileSync(path.join(dir, 'dist', 'app.cjs'), 'utf8'),
    });
  } finally {
    try {
      if (watching) {
        const opened = watching;
        await new Promise<void>((resolve) => opened.close(() => resolve()));
      }
    } finally {
      vi.unstubAllEnvs();
    }
  }
}

describe('t24 dependency invalidation', () => {
  it('t24 webpack filesystem cache picks up a constructor change', async () => {
    const dir = keep();
    const options = webpackCache(dir);
    await buildWithWebpack(filesOf(SERVICES), options);
    const second = await buildWithWebpack(filesOf(SERVICES_DB), options);
    expect(wiresTo(second.code, 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
  }, 60_000);

  it('t24 rspack persistent cache picks up a constructor change', async () => {
    const dir = keep();
    const options = rspackCache(dir);
    await buildWithRspack(filesOf(SERVICES), options);
    const second = await buildWithRspack(filesOf(SERVICES_DB), options);
    expect(wiresTo(second.code, 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
  }, 60_000);

  it('t24 rollup watch rebuild writes the new call', async () => {
    const dir = keep();
    place(dir, 'container.ts', CONTAINER);
    place(dir, 'services.ts', SERVICES);
    const project = writeTsconfig(dir, standardTsconfig());
    let watcher: RollupWatcher | undefined;
    let probe: ReturnType<typeof watchProbe> | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as { watch: (options: object) => RollupWatcher };
      const output = path.join(dir, 'out.cjs');
      watcher = rollup.watch({
        input: path.join(dir, 'container.ts'),
        output: { file: output, format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false },
        plugins: [
          plugin.neoSyringePlugin.rollup({ project }),
          typescriptPlugin(),
          changeReporter('services.ts', () => probe?.changed()),
        ],
        onwarn() {},
      });
      probe = watchProbe(watcher);
      await probe.ready('first END', ROLLUP_WATCH_DEADLINE_MS);
      await probe.rebuilt('second END', ROLLUP_WATCH_DEADLINE_MS, (number) => {
        place(dir, 'services.ts', round(SERVICES_DB, number));
      });
      expect(wiresTo(readFileSync(output, 'utf8'), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
    } finally {
      try {
        await watcher?.close();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  }, 60_000);

  it('t24 rollup watch rebuild survives a write made before the watcher exists', async () => {
    const dir = keep();
    place(dir, 'container.ts', CONTAINER);
    place(dir, 'services.ts', SERVICES);
    const project = writeTsconfig(dir, standardTsconfig());
    let watcher: RollupWatcher | undefined;
    let probe: ReturnType<typeof watchProbe> | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as { watch: (options: object) => RollupWatcher };
      const output = path.join(dir, 'out.cjs');
      // buildEnd runs before rollup adds the file to its watcher: it cannot see this write, so it forces the lost case
      let written = false;
      const lateWrite = {
        name: 't24-late-write',
        buildEnd() {
          if (written) return;
          written = true;
          place(dir, 'services.ts', SERVICES_DB);
        },
      };
      watcher = rollup.watch({
        input: path.join(dir, 'container.ts'),
        output: { file: output, format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false },
        plugins: [
          plugin.neoSyringePlugin.rollup({ project }),
          typescriptPlugin(),
          lateWrite,
          changeReporter('services.ts', () => probe?.changed()),
        ],
        onwarn() {},
      });
      probe = watchProbe(watcher);
      await probe.ready('first END', ROLLUP_WATCH_DEADLINE_MS);
      // the write of buildEnd is lost: the rewrites recover it
      await probe.rebuilt('second END', ROLLUP_WATCH_DEADLINE_MS, (number) => {
        place(dir, 'services.ts', round(SERVICES_DB, number));
      });
      expect(wiresTo(readFileSync(output, 'utf8'), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
    } finally {
      try {
        await watcher?.close();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  }, 60_000);

  it('t24 rollup watch rebuild repeats the rewrite until rollup reports it', async () => {
    const dir = keep();
    place(dir, 'container.ts', CONTAINER);
    place(dir, 'services.ts', SERVICES);
    const project = writeTsconfig(dir, standardTsconfig());
    let watcher: RollupWatcher | undefined;
    let probe: ReturnType<typeof watchProbe> | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as { watch: (options: object) => RollupWatcher };
      const output = path.join(dir, 'out.cjs');
      watcher = rollup.watch({
        input: path.join(dir, 'container.ts'),
        output: { file: output, format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false },
        plugins: [
          plugin.neoSyringePlugin.rollup({ project }),
          typescriptPlugin(),
          changeReporter('services.ts', () => probe?.changed()),
        ],
        onwarn() {},
      });
      probe = watchProbe(watcher);
      await probe.ready('first END', ROLLUP_WATCH_DEADLINE_MS);
      // round 0 changes nothing, as a write lost to the scan would: only a later round can be seen
      let writes = 0;
      await probe.rebuilt('second END', ROLLUP_WATCH_DEADLINE_MS, (number) => {
        writes += 1;
        if (number > 0) place(dir, 'services.ts', round(SERVICES_DB, number));
      });
      expect(writes).toBeGreaterThan(1);
      expect(wiresTo(readFileSync(output, 'utf8'), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
    } finally {
      try {
        await watcher?.close();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  }, 60_000);

  it('t24 rollup watch wait names what it awaited when no rebuild comes', async () => {
    const silent = new EventEmitter();
    const oneEnd = new EventEmitter();
    vi.useFakeTimers();
    try {
      const first = watchProbe(silent).ready('first END', 50).then(() => 'resolved', (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(50);
      const firstOutcome = await Promise.race([first, Promise.resolve('still waiting')]);
      expect(firstOutcome).toContain('first END');
      expect(firstOutcome).not.toContain('second END');

      const probe = watchProbe(oneEnd);
      oneEnd.emit('event', { code: 'START' });
      oneEnd.emit('event', { code: 'END' });
      await probe.ready('first END', 50);
      const second = probe.rebuilt('second END', 50, () => {}).then(() => 'resolved', (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(50);
      const secondOutcome = await Promise.race([second, Promise.resolve('still waiting')]);
      expect(secondOutcome).toContain('second END');
      expect(secondOutcome).not.toContain('first END');
    } finally {
      vi.useRealTimers();
      silent.removeAllListeners();
      oneEnd.removeAllListeners();
    }
  });

  it('t24 webpack watch rebuild writes the new call', async () => {
    const dir = keep();
    place(dir, 'app.ts', APP);
    place(dir, 'container.ts', CONTAINER);
    place(dir, 'services.ts', SERVICES);
    const project = writeTsconfig(dir, standardTsconfig());
    let watching: { close: (callback: () => void) => void } | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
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
      expect(wiresTo(readFileSync(path.join(dir, 'dist', 'app.cjs'), 'utf8'), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
    } finally {
      try {
        if (watching) {
          const opened = watching;
          await new Promise<void>((resolve) => opened.close(() => resolve()));
        }
      } finally {
        vi.unstubAllEnvs();
      }
    }
  }, 60_000);

  it('t24 webpack watch rebuild waits for the new call past an extra done', async () => {
    const dir = keep();
    await inWebpackWatch(dir, { extraDone: true }, async (watched) => {
      await watched.ready();
      await watched.rebuilt((number) => {
        place(dir, 'services.ts', round(SERVICES_DB, number));
      });
      expect(wiresTo(watched.output(), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
    });
  }, 60_000);

  it('t24 webpack watch rebuild repeats the rewrite until the bundle shows it', async () => {
    const dir = keep();
    await inWebpackWatch(dir, { extraDone: true }, async (watched) => {
      await watched.ready();
      // round 0 writes nothing, as an edit the watcher loses: only a later round can be seen
      let writes = 0;
      await watched.rebuilt((number) => {
        writes += 1;
        if (number > 0) place(dir, 'services.ts', round(SERVICES_DB, number));
      });
      expect(wiresTo(watched.output(), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
      expect(writes).toBeGreaterThan(1);
    });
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
    expect(memberBuilding(second.code, 'Mailer'), 'an accessor builds the Mailer of the partial').toBeDefined();
  }, 60_000);

  it('t24 partial behind a barrel rspack', async () => {
    const dir = keep();
    const options = rspackCache(dir);
    await buildWithRspack(partialFiles(PARTIAL), options);
    const second = await buildWithRspack(partialFiles(PARTIAL_MAIL), options);
    expect(memberBuilding(second.code, 'Mailer'), 'an accessor builds the Mailer of the partial').toBeDefined();
  }, 60_000);

  it('t24 partial behind a barrel rollup', async () => {
    const dir = keep();
    place(dir, 'container.ts', CONTAINER_PARTIAL);
    place(dir, 'index.ts', BARREL);
    place(dir, 'partial.ts', PARTIAL);
    place(dir, 'mailer.ts', MAILER);
    const project = writeTsconfig(dir, standardTsconfig());
    let watcher: RollupWatcher | undefined;
    let probe: ReturnType<typeof watchProbe> | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
      const plugin = pluginRequire('./dist/index.cjs') as PluginApi;
      const rollup = pluginRequire('rollup') as { watch: (options: object) => RollupWatcher };
      const output = path.join(dir, 'out.cjs');
      watcher = rollup.watch({
        input: path.join(dir, 'container.ts'),
        output: { file: output, format: 'cjs' },
        treeshake: false,
        watch: { clearScreen: false },
        plugins: [
          plugin.neoSyringePlugin.rollup({ project }),
          typescriptPlugin(),
          changeReporter('partial.ts', () => probe?.changed()),
        ],
        onwarn() {},
      });
      probe = watchProbe(watcher);
      await probe.ready('first END', ROLLUP_WATCH_DEADLINE_MS);
      await probe.rebuilt('second END', ROLLUP_WATCH_DEADLINE_MS, (number) => {
        place(dir, 'partial.ts', round(PARTIAL_MAIL, number));
      });
      expect(memberBuilding(readFileSync(output, 'utf8'), 'Mailer'), 'an accessor builds the Mailer of the partial').toBeDefined();
    } finally {
      try {
        await watcher?.close();
      } finally {
        vi.unstubAllEnvs();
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
        paths: { '@djodjonx/neosyringe': [syringe] },
      },
      include: ['container.ts'],
    }));
    let bundle: { watchFiles: string[]; close: () => Promise<void> } | undefined;
    try {
      vi.stubEnv('NODE_ENV', 'production');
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
        vi.unstubAllEnvs();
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

  it('t24 esbuild rebuild follows a type-only constructor edit', async () => {
    const dir = keep();
    edgeFiles(dir);
    writeTsconfig(dir, standardTsconfig());
    const { context, latest, ends } = await openEsbuild(dir);
    try {
      await context.rebuild();
      expect(wiresTo(latest(), 'UserService', 'Db'), 'UserService is wired to the Db').toBe(true);
      // watch() starts with a build of its own: wait for it, so every later build answers an edit
      await context.watch();
      await until(() => ends() >= 2, 'the first build of the watch');
      // the edit, then the revert: the bundle follows each of them
      place(dir, 'types.ts', edgeTypes('Cache'));
      await until(() => wiresTo(latest(), 'UserService', 'Cache'), 'the bundle takes the edited type');
      expect(wiresTo(latest(), 'UserService', 'Db'), 'no longer wired to the Db').toBe(false);
      place(dir, 'types.ts', edgeTypes('Db'));
      await until(() => wiresTo(latest(), 'UserService', 'Db'), 'the bundle takes the reverted type');
      expect(wiresTo(latest(), 'UserService', 'Cache'), 'no longer wired to the Cache').toBe(false);
    } finally {
      await context.dispose();
    }
  }, 60_000);

  it('t24 esbuild rebuild refuses an unregistered dependency', async () => {
    const dir = keep();
    edgeFiles(dir);
    place(dir, 'types.ts', edgeExtra('Db'));
    place(dir, 'services.ts', EDGE_SERVICES_EXTRA);
    writeTsconfig(dir, standardTsconfig());
    const { context, failure, ends } = await openEsbuild(dir);
    try {
      await context.rebuild();
      expect(failure()).toBe('');
      await context.watch();
      await until(() => ends() >= 2, 'the first build of the watch');
      // the second parameter now names a class no provider registers; only a type-only file changed
      place(dir, 'types.ts', edgeExtra('Ghost'));
      await until(() => failure() !== '', 'the build refuses the unregistered class');
      expect(failure()).toContain('NEO_MISSING_PROVIDER');
      expect(failure()).toContain("Missing injection: 'Ghost'");
    } finally {
      await context.dispose();
    }
  }, 60_000);
});
