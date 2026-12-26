import { mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// webpack and Rspack on the built plugin (packages/unplugin/dist): one build, or a watch build and the builds it starts.

const helpers = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(helpers, '../../..');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));
const loaderPath = path.join(helpers, 'esbuild-ts-loader.cjs');
export const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');

export const KINDS = ['webpack', 'rspack'] as const;
export type Kind = (typeof KINDS)[number];

export interface StatsError {
  message: string;
  moduleName?: string;
  loc?: string;
}

interface Stats {
  hasErrors: () => boolean;
  toJson: (options: object) => { errors?: StatsError[] };
  compilation: { missingDependencies: Iterable<string> };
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

export function write(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/**
 * Dates the files of a project a minute ago. A bundler counts a file written just before it read it as changed, for a while:
 * it would then build the module again by chance, instead of taking it from its cache.
 */
export function backdate(dir: string): void {
  const past = new Date(Date.now() - 60_000);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) backdate(file);
    else if (entry.isFile()) utimesSync(file, past, past);
  }
}

export function compilerOf(kind: Kind, dir: string, extra: object = {}): Compiler {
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
export interface Result {
  fatal: string | undefined;
  errors: StatsError[];
}

export const clean = (result: Result): boolean => result.fatal === undefined && result.errors.length === 0;

function resultOf(error: Error | null, stats: Stats | undefined): Result {
  return { fatal: error?.message, errors: stats?.toJson({ all: false, errors: true }).errors ?? [] };
}

export function build(kind: Kind, dir: string, extra?: object): Promise<Result> {
  const compiler = compilerOf(kind, dir, extra);
  return new Promise((resolve) => {
    compiler.run((error, stats) => compiler.close(() => resolve(resultOf(error, stats))));
  });
}

const DEADLINE_MS = 20_000;
const closing: (() => Promise<void>)[] = [];

/** Closes every watch build of the test. */
export async function closeWatches(): Promise<void> {
  for (const close of closing.splice(0)) await close();
}

/**
 * A watch build. `until` writes the files again, each time with another mark, until a build gives a result `accepts`
 * takes: a write made before the watcher sees the file is lost.
 * `once` writes the files one single time. It gives the first later result `accepts` takes, else the last one, else
 * `undefined` when no build came.
 */
export function watchBuild(kind: Kind, dir: string, extra?: object): {
  first: () => Promise<Result>;
  quiet: () => Promise<void>;
  until: (files: Record<string, string>, accepts: (result: Result) => boolean) => Promise<Result>;
  once: (files: Record<string, string>, accepts: (result: Result) => boolean) => Promise<Result | undefined>;
} {
  const compiler = compilerOf(kind, dir, extra);
  const results: Result[] = [];
  const watching = compiler.watch({ aggregateTimeout: 20 }, (error, stats) => results.push(resultOf(error, stats)));
  closing.push(() => new Promise((resolve) => watching.close(() => compiler.close(() => resolve()))));
  const find = async (accepts: (result: Result) => boolean, from: number, each: (round: number) => void): Promise<Result | undefined> => {
    const end = Date.now() + DEADLINE_MS;
    for (let round = 0; Date.now() < end; round += 1) {
      const found = results.slice(from).find(accepts);
      if (found) return found;
      if (round % 10 === 0) each(round);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return undefined;
  };
  const poll = async (what: string, accepts: (result: Result) => boolean, from: number, each: (round: number) => void): Promise<Result> => {
    const found = await find(accepts, from, each);
    if (found) return found;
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
    once: async (files, accepts) => {
      const from = results.length;
      write(dir, files);
      return await find(accepts, from, () => {}) ?? results.slice(from).at(-1);
    },
  };
}
