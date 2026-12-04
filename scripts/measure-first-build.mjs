#!/usr/bin/env node
// scripts/measure-first-build.mjs
// Time to the first build, memory, and the first access to the devtools, of the built plugin in a fresh node process.
// Measures one checkout that is already built:
//   node scripts/measure-first-build.mjs [--root <checkout>] [--runs 15] [--json] [--allow-stale]
// Scenario `first-build`: `await import(plugin)`, then one esbuild build of a one-container project with the plugin
//   (`neoSyringePlugin.esbuild()`), devtools never asked for. Timed: the import, the first build. RSS after the build.
// Scenario `first-devtools`: the same, then a Vite dev server shape (`configureServer` of `neoSyringePlugin.vite({ devtools: true })`
//   on a fake server, the container transformed) and two GETs of `/__neosyringe/` through the installed middleware.
//   Timed: `configureServer` (it loads the devtools chunk), the first GET (it loads and runs the HTML renderer) and the second GET.
//   RSS after the second GET.
// Each run is one new process: `performance.now()` around each step, medians over `--runs` runs after one run that is not
// counted. No threshold is applied, nothing is compared: the numbers are read by whoever runs it, alone on a quiet machine.
// It does not build. A dist older than its sources is refused (exit 2), unless `--allow-stale` is passed.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, tmpdir, type as osType, release as osRelease, platform as osPlatform } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = (name) => args.indexOf(name);
const valueOf = (name, fallback) => (flag(name) >= 0 ? args[flag(name) + 1] : fallback);
const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(valueOf('--root', here));
const runs = Number(valueOf('--runs', '15'));
const asJson = flag('--json') >= 0;
const allowStale = flag('--allow-stale') >= 0;

if (!Number.isInteger(runs) || runs < 1) {
  console.error(`--runs must be a positive integer, got ${valueOf('--runs', '15')}`);
  process.exit(1);
}

const pluginEntry = path.join(root, 'packages/unplugin/dist/index.mjs');
if (!existsSync(pluginEntry)) {
  console.error(`missing ${pluginEntry}: build ${root} first`);
  process.exit(1);
}

function newestMtime(dir) {
  let newest = 0;
  const pending = [dir];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined || !existsSync(current)) continue;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(full);
      else if (entry.isFile()) newest = Math.max(newest, statSync(full).mtimeMs);
    }
  }
  return newest;
}

/** A dist older than the sources next to it measures a build that is not the checkout. */
function staleDists() {
  const stale = [];
  for (const name of ['core', 'ui', 'unplugin', 'neosyringe']) {
    const entry = path.join(root, 'packages', name, 'dist');
    const source = newestMtime(path.join(root, 'packages', name, 'src'));
    if (!existsSync(entry) || newestMtime(entry) < source) stale.push(path.relative(root, entry));
  }
  return stale;
}

const stale = staleDists();
if (stale.length > 0 && !allowStale) {
  console.error(`stale dist, nothing measured: ${stale.join(', ')} older than its src. Run pnpm build in ${root}.`);
  process.exit(2);
}

const CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface Cache { get(key: string): string }
export class MemoryCache implements Cache { get(key: string): string { return key; } }
export const container = defineBuilderConfig({ injections: [{ token: useInterface<Cache>(), provider: MemoryCache }] });
export const probe = container.resolve(useInterface<Cache>()).get('first-build');
`;

/** A project of one container, in a new temporary directory. The runtime package is mapped to this checkout. */
function writeProject() {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-first-build-')));
  mkdirSync(path.join(dir, 'src'), { recursive: true });
  writeFileSync(path.join(dir, 'src/app.ts'), CONTAINER);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      skipLibCheck: true,
      types: [],
      baseUrl: '.',
      paths: { '@djodjonx/neosyringe': [path.join(root, 'packages/neosyringe/src/index.ts')] },
    },
    include: ['src'],
  }));
  return dir;
}

// The child measures and prints one JSON line. `esbuild` is the one of the plugin package (a dev dependency of this repository).
const CHILD = `
const dir = process.env.M_DIR;
process.chdir(dir);
const scenario = process.env.M_SCENARIO;
const { createRequire } = await import('node:module');
const esbuild = createRequire(process.env.M_PLUGIN_PACKAGE)('esbuild');
const t0 = performance.now();
const { neoSyringePlugin } = await import(process.env.M_ENTRY);
const t1 = performance.now();
await esbuild.build({
  entryPoints: [dir + '/src/app.ts'], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
  alias: { '@djodjonx/neosyringe': process.env.M_RUNTIME },
  plugins: [neoSyringePlugin.esbuild({ project: dir + '/tsconfig.json' })],
});
const t2 = performance.now();
const row = { importMs: t1 - t0, firstBuildMs: t2 - t1 };
if (scenario === 'first-devtools') {
  const plugin = neoSyringePlugin.vite({ project: dir + '/tsconfig.json', devtools: true });
  const used = [];
  const log = console.log;
  console.log = () => {};
  await plugin.configureServer.call(plugin, { config: { root: dir }, middlewares: { use: (fn) => used.push(fn) } });
  console.log = log;
  const t3 = performance.now();
  const source = (await import('node:fs')).readFileSync(dir + '/src/app.ts', 'utf8');
  plugin.transform.call({}, source, dir + '/src/app.ts');
  const get = () => {
    const start = performance.now();
    let body = '';
    used[0]({ url: '/__neosyringe/' }, { setHeader() {}, end(text) { body = text; } }, () => {});
    return { ms: performance.now() - start, bytes: body.length };
  };
  const first = get();
  const second = get();
  row.configureMs = t3 - t2;
  row.firstGetMs = first.ms;
  row.secondGetMs = second.ms;
  row.pageBytes = first.bytes;
}
row.rssMb = process.memoryUsage().rss / 1048576;
console.log(JSON.stringify(row));
`;

function childRun(scenario) {
  const dir = writeProject();
  try {
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', CHILD], {
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'development',
        M_DIR: dir,
        M_SCENARIO: scenario,
        M_ENTRY: pathToFileURL(pluginEntry).href,
        M_PLUGIN_PACKAGE: path.join(root, 'packages/unplugin/package.json'),
        M_RUNTIME: path.join(root, 'packages/neosyringe/dist/index.mjs'),
      },
      maxBuffer: 16 * 1024 * 1024,
    });
    if (result.status !== 0) throw new Error(`scenario ${scenario} child failed\n${result.stdout}\n${result.stderr}`);
    const lines = result.stdout.trim().split('\n');
    return JSON.parse(lines[lines.length - 1] ?? '{}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function stats(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const at = (fraction) => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] ?? Number.NaN;
  return { median: at(0.5), min: sorted[0] ?? Number.NaN, p90: at(0.9) };
}

function measureScenario(scenario, fields) {
  childRun(scenario); // not counted: the first process after a build reads the files from a cold disk cache
  const samples = [];
  for (let index = 0; index < runs; index += 1) samples.push(childRun(scenario));
  const row = { scenario, runs };
  for (const field of fields) row[field] = stats(samples.map((sample) => sample[field]));
  return row;
}

const env = {
  node: process.version,
  os: `${osType()} ${osRelease()} ${osPlatform()}`,
  cpu: `${cpus()[0]?.model ?? 'unknown'} x${cpus().length}`,
  loadavgBefore: loadavg().map((value) => Number(value.toFixed(2))),
  startedAt: new Date().toISOString(),
};

const rows = [
  measureScenario('first-build', ['importMs', 'firstBuildMs', 'rssMb']),
  measureScenario('first-devtools', ['importMs', 'firstBuildMs', 'configureMs', 'firstGetMs', 'secondGetMs', 'pageBytes', 'rssMb']),
];
env.loadavgAfter = loadavg().map((value) => Number(value.toFixed(2)));
env.endedAt = new Date().toISOString();

const report = { root, command: `node scripts/measure-first-build.mjs --root ${root} --runs ${runs}`, env, staleDist: stale, rows };

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const ms = (value) => (Number.isFinite(value) ? value.toFixed(1) : 'n/a');
  console.log(`root ${report.root}`);
  console.log(`node ${env.node} | ${env.os} | ${env.cpu} | loadavg before ${env.loadavgBefore.join(' ')} after ${env.loadavgAfter.join(' ')}`);
  if (stale.length > 0) console.log(`WARNING stale dist (--allow-stale): ${stale.join(', ')}`);
  for (const row of rows) {
    const cells = Object.entries(row)
      .filter(([, value]) => typeof value === 'object')
      .map(([name, value]) => `${name} median ${ms(value.median)} min ${ms(value.min)} p90 ${ms(value.p90)}`);
    console.log(`scenario ${row.scenario} (${row.runs} runs): ${cells.join(' | ')}`);
  }
}
