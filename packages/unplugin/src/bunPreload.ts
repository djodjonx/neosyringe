import { readFileSync } from 'node:fs';
import { bunRoot } from './bunRoot';
import { startBuild, transformModule } from './hostHooks';
import { createHost } from './hostState';

/**
 * The preload of `bun run` and `bun test`. Bun runs this module before the entry: each TypeScript file it then loads goes
 * through the transform of the build plugin. A file the transform leaves alone is declined, so Bun loads it itself, which
 * Bun 1.5.0 is the first to allow. There is no build config: the project is found from the first TypeScript file, and there
 * is no end of build: an error is thrown while its file loads.
 */

interface Loaded {
  readonly contents: string;
  readonly loader: 'ts' | 'tsx';
}

interface PreloadBuild {
  onLoad(options: { filter: RegExp }, load: (args: { path: string }) => Loaded | undefined): void;
}

interface PreloadBun {
  readonly version: string;
  plugin(plugin: { name: string; setup(build: PreloadBuild): void }): void;
}

/** `Bun`, read from `globalThis`: the package has no Bun types. */
function isPreloadBun(value: unknown): value is PreloadBun {
  return typeof value === 'object' && value !== null
    && 'version' in value && typeof value.version === 'string'
    && 'plugin' in value && typeof value.plugin === 'function';
}

/** The Bun that preloads this module. Throws outside Bun, and on a Bun that cannot decline a file. */
function preloadingBun(): PreloadBun {
  const bun: unknown = Reflect.get(globalThis, 'Bun');
  if (!isPreloadBun(bun)) {
    throw new Error('NeoSyringe: @djodjonx/neosyringe-plugin/bun-preload is a Bun preload. Name it in `preload` of bunfig.toml.');
  }
  const [major = 0, minor = 0] = bun.version.split('.').map(Number);
  if (major < 1 || (major === 1 && minor < 5)) {
    throw new Error(`NeoSyringe: the preload needs Bun 1.5.0 or newer, this is Bun ${bun.version}. Bun.build works from 1.2.22.`);
  }
  return bun;
}

const bun = preloadingBun();
const host = createHost({}, 'bun');
let started = false;

/** One project for the process, so a token has one id. A start that throws runs again at the next file. */
function start(file: string): void {
  if (started) return;
  host.flags.bundlerRoot = bunRoot({ entrypoints: [file] });
  startBuild(host, undefined);
  started = true;
}

/** Synchronous: a `require` of a TypeScript file cannot wait for a loader. */
function load({ path }: { path: string }): Loaded | undefined {
  start(path);
  const result = transformModule(host, {}, readFileSync(path, 'utf8'), path);
  if (result === undefined) return undefined;
  return { contents: result.code, loader: path.endsWith('.tsx') ? 'tsx' : 'ts' };
}

bun.plugin({
  name: 'neosyringe-preload',
  setup(build) {
    // `.mts` and `.cts` are read to refuse a container in one, as a build does.
    build.onLoad({ filter: /\.(ts|tsx|mts|cts)$/ }, load);
  },
});
