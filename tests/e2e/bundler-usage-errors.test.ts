import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { removeTree } from './helpers/remove-tree';

// webpack and Rspack on the built plugin (packages/unplugin/dist): the errors of the resolve calls belong to the compilation,
// in a watch build, in a one-shot build and in a build that reads its modules from a cache on the disk.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const loaderPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'helpers/esbuild-ts-loader.cjs');
const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');

const KINDS = ['webpack', 'rspack'] as const;
type Kind = (typeof KINDS)[number];

interface StatsError {
  message: string;
  moduleName?: string;
  loc?: string;
}

interface Stats {
  hasErrors: () => boolean;
  toJson: (options: object) => { errors?: StatsError[] };
}

type Report = (error: Error | null, stats?: Stats) => void;

interface Watching {
  close: (done: () => void) => void;
}

interface Compiler {
  run: (report: Report) => void;
  watch: (options: object, report: Report) => Watching;
  close: (done: () => void) => void;
}

interface PluginApi {
  neoSyringePlugin: Record<Kind, (options: { project: string }) => object>;
}

const SERVICES = 'export class A { a() { return 1; } }\nexport class B { b() { return 2; } }\n';
const container = (...tokens: string[]): string => [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { A, B } from './services';",
  `export const container = defineBuilderConfig({ name: 'App', injections: [${tokens.map((token) => `{ token: ${token} }`).join(', ')}] });`,
  'export { A, B };',
  '',
].join('\n');
const APP = "import { useB } from './use';\nexport const app = useB();\n";
/** No marker in it: the container is the only file that carries one. */
const USE = "import { container } from './container';\nimport { B } from './services';\nexport const useB = () => container.resolve(B).b();\n";
const MISSING = "NEO_MISSING_PROVIDER: 'B' is not in container 'App'";
const FILES = { 'app.ts': APP, 'use.ts': USE, 'services.ts': SERVICES, 'container.ts': container('A', 'B') };
/** A container of the project itself: no module of this build names NeoSyringe. */
const PLAIN = 'export const container = { resolve: (token: new () => { b: () => number }) => new token() };\n';

const dirs: string[] = [];
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  for (const dir of dirs.splice(0)) await removeTree(dir);
});

function write(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
}

/**
 * Dates the files of a project a minute ago. A bundler counts a file written just before it read it as changed, for a while:
 * it would then build the module again by chance, instead of taking it from its cache.
 */
function backdate(dir: string): void {
  const past = new Date(Date.now() - 60_000);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile()) utimesSync(path.join(dir, entry.name), past, past);
  }
}

function project(files: Record<string, string>): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'usage-errors-')));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'cache'));
  write(dir, files);
  write(dir, {
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, skipLibCheck: true, types: [],
        paths: { '@djodjonx/neosyringe': [syringe], '@/*': ['./*'] },
      },
      include: ['*.ts'],
    }),
  });
  return dir;
}

function compilerOf(kind: Kind, dir: string, extra: object = {}): Compiler {
  const { neoSyringePlugin } = pluginRequire('./dist/index.cjs') as PluginApi;
  const create = kind === 'webpack'
    ? pluginRequire('webpack') as (config: object) => Compiler
    : (pluginRequire('@rspack/core') as { rspack: (config: object) => Compiler }).rspack;
  return create({
    // Development keeps `optimization.emitOnErrors` on: only the plugin can stop the output.
    mode: 'development',
    devtool: false,
    target: 'node',
    context: dir,
    entry: path.join(dir, 'app.ts'),
    output: { path: path.join(dir, 'dist'), filename: 'app.cjs', library: { type: 'commonjs2' } },
    resolve: { extensions: ['.ts', '.js'], alias: { '@': dir } },
    module: { rules: [{ test: /\.ts$/, use: [loaderPath] }] },
    plugins: [neoSyringePlugin[kind]({ project: path.join(dir, 'tsconfig.json') })],
    infrastructureLogging: { level: 'error' },
    ...extra,
  });
}

/** What one build gave to its callback: `fatal` is the error a bundler gives when the build itself broke. */
interface Result {
  fatal: string | undefined;
  errors: StatsError[];
}

function resultOf(error: Error | null, stats: Stats | undefined): Result {
  return { fatal: error?.message, errors: stats?.toJson({ all: false, errors: true }).errors ?? [] };
}

function build(kind: Kind, dir: string, extra?: object): Promise<Result> {
  const compiler = compilerOf(kind, dir, extra);
  return new Promise((resolve) => {
    compiler.run((error, stats) => compiler.close(() => resolve(resultOf(error, stats))));
  });
}

const DEADLINE_MS = 20_000;

/**
 * A watch build. `until` writes the files again, each time with another mark, until a build gives a result `accepts`
 * takes: a write made before the watcher sees the file is lost.
 */
function watchBuild(kind: Kind, dir: string, extra?: object): {
  first: () => Promise<Result>;
  quiet: () => Promise<void>;
  until: (files: Record<string, string>, accepts: (result: Result) => boolean) => Promise<Result>;
} {
  const compiler = compilerOf(kind, dir, extra);
  const results: Result[] = [];
  const watching = compiler.watch({ aggregateTimeout: 20 }, (error, stats) => results.push(resultOf(error, stats)));
  closing.push(() => new Promise((resolve) => watching.close(() => compiler.close(() => resolve()))));
  const poll = async (what: string, accepts: (result: Result) => boolean, from: number, each: (round: number) => void): Promise<Result> => {
    const end = Date.now() + DEADLINE_MS;
    for (let round = 0; Date.now() < end; round += 1) {
      const found = results.slice(from).find(accepts);
      if (found) return found;
      if (round % 10 === 0) each(round);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`${kind}: ${what} never came. Builds: ${JSON.stringify(results.slice(from))}`);
  };
  return {
    first: () => poll('the first build', () => true, 0, () => {}),
    quiet: async () => {
      let seen = -1;
      while (seen !== results.length) {
        seen = results.length;
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    },
    until: (files, accepts) => poll('the build after an edit', accepts, results.length, (round) => {
      write(dir, Object.fromEntries(Object.entries(files).map(([name, text]) => [name, `${text}// ${round}\n`])));
    }),
  };
}

const clean = (result: Result): boolean => result.fatal === undefined && result.errors.length === 0;

/** The one error of a resolve call of B in use.ts, line 3. */
function expectMissing(result: Result): void {
  expect(result.fatal).toBeUndefined();
  expect(result.errors).toHaveLength(1);
  const [error] = result.errors;
  expect(error?.message).toContain('use.ts:3:27 error NEO_MISSING_PROVIDER');
  expect(error?.message).toContain(MISSING);
  expect(error?.moduleName).toMatch(/use\.ts$/);
}

const caches: Record<Kind, (dir: string) => object> = {
  webpack: (dir) => ({ cache: { type: 'filesystem', cacheDirectory: path.join(dir, 'cache') } }),
  rspack: (dir) => ({ cache: { type: 'persistent', storage: { type: 'filesystem', directory: path.join(dir, 'cache') } } }),
};

for (const kind of KINDS) {
  describe(`${kind}: the errors of the resolve calls`, () => {
    it('a watch build reports them as errors of the compilation, goes on, and drops them once the container is right', async () => {
      const dir = project(FILES);
      const watch = watchBuild(kind, dir);
      expect(clean(await watch.first())).toBe(true);
      expectMissing(await watch.until({ 'container.ts': container('A') }, (result) => !clean(result)));
      expect(clean(await watch.until({ 'container.ts': container('A', 'B') }, clean))).toBe(true);
    }, 60_000);

    it('a watch build drops them once no module imports the file', async () => {
      const dir = project({ ...FILES, 'container.ts': container('A') });
      const watch = watchBuild(kind, dir);
      expectMissing(await watch.first());
      expect(clean(await watch.until({ 'app.ts': 'export const app = 1;\n' }, clean))).toBe(true);
    }, 60_000);

    it('a watch build reports them again once a module imports the file again', async () => {
      const dir = project({ ...FILES, 'container.ts': container('A') });
      backdate(dir);
      const watch = watchBuild(kind, dir);
      expectMissing(await watch.first());
      expect(clean(await watch.until({ 'app.ts': 'export const app = 1;\n' }, clean))).toBe(true);
      await watch.quiet();
      // The bundler takes use.ts back from its memory: no loader reads it again.
      expectMissing(await watch.until({ 'app.ts': APP }, (result) => !clean(result)));
    }, 60_000);

    it('a watch build on a cache of the disk reports them once a module becomes a container', async () => {
      const dir = project({ ...FILES, 'container.ts': PLAIN });
      const cache = caches[kind](dir);
      backdate(dir);
      expect(await build(kind, dir, cache)).toEqual({ fatal: undefined, errors: [] });
      const watch = watchBuild(kind, dir, cache);
      expect(clean(await watch.first())).toBe(true);
      await watch.quiet();
      // use.ts comes from the cache in every build of this watch.
      expectMissing(await watch.until({ 'container.ts': container('A') }, (result) => !clean(result)));
    }, 60_000);

    it('a watch build that starts on a refused container builds it again once a file it reads is right', async () => {
      const parent = (...tokens: string[]): string => [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        "import { A } from './services';",
        `export const parent = defineBuilderConfig({ name: 'Parent', injections: [${tokens.map((token) => `{ token: ${token} }`).join(', ')}] });`,
        '',
      ].join('\n');
      // The container alone imports the parent: a loader that fails leaves its module with no import to follow.
      const dir = project({
        ...FILES,
        'services.ts': `${SERVICES}export class NeedsA { constructor(readonly a: A) {} }\n`,
        'parent.ts': parent(),
        'container.ts': [
          "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
          "import { B, NeedsA } from './services';",
          "import { parent } from './parent';",
          "export const container = defineBuilderConfig({ name: 'App', useContainer: parent, injections: [{ token: B }, { token: NeedsA }] });",
          '',
        ].join('\n'),
      });
      const watch = watchBuild(kind, dir);
      const first = await watch.first();
      expect(first.errors.map((error) => error.message).join('\n')).toContain("Missing injection: 'A' required by 'NeedsA'");
      // A watch may build again for files written just before it started: that build would read the new parent by chance.
      await watch.quiet();
      expect(clean(await watch.until({ 'parent.ts': parent('A') }, clean))).toBe(true);
    }, 60_000);

    it('a one-shot build reports them as errors of the compilation and writes no file', async () => {
      const dir = project({ ...FILES, 'container.ts': container('A') });
      expectMissing(await build(kind, dir));
      expect(existsSync(path.join(dir, 'dist'))).toBe(false);
      write(dir, { 'container.ts': container('A', 'B') });
      expect(await build(kind, dir)).toEqual({ fatal: undefined, errors: [] });
      expect(existsSync(path.join(dir, 'dist/app.cjs'))).toBe(true);
    }, 60_000);

    it('a build on a cache of the disk reports them again, for a file it does not read again', async () => {
      // The alias is one of the tsconfig: the check reads the options of the project, not defaults.
      const dir = project({ ...FILES, 'use.ts': USE.replace("'./container'", "'@/container'") });
      const cache = caches[kind](dir);
      expect(await build(kind, dir, cache)).toEqual({ fatal: undefined, errors: [] });
      expect(await build(kind, dir, cache)).toEqual({ fatal: undefined, errors: [] });
      write(dir, { 'container.ts': container('A') });
      expectMissing(await build(kind, dir, cache));
      expectMissing(await build(kind, dir, cache));
    }, 60_000);
  });
}
