// Build-time bench: the esbuild plugin built in `packages/unplugin/dist` against the published plugin, on the same graph.
// Informative: no budget, and no exit code on a ratio. Method: contributing/benchmarks/build-time.md.
// NEOSYRINGE_BUILD_BENCH_SIZES     services of each cell (1000,3000)
// NEOSYRINGE_BUILD_BENCH_RUNS      builds of each side at each size (5)
// NEOSYRINGE_BUILD_BENCH_BASELINE  a folder whose node_modules holds the baseline; unset, it is installed in a temporary folder
// NEOSYRINGE_BUILD_BENCH_REPORT    the JSON report (build-cost-report.json)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { LAYERS, writeGraph } from './lib/build-cost-graph.mjs';

const BASELINE_PACKAGES = ['@djodjonx/neosyringe-plugin@0.7.0', '@djodjonx/neosyringe@0.4.0'];
const ROUTE = 'esbuild plugin, classic binding';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const worker = path.join(root, 'tests/bench/lib/build-cost-worker.mjs');
const esbuild = createRequire(path.join(root, 'packages/unplugin/package.json')).resolve('esbuild');

function positive(name, text, minimum) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < minimum) throw new Error(`${name} must be an integer of at least ${minimum}, got '${text}'`);
  return value;
}

const sizes = (process.env.NEOSYRINGE_BUILD_BENCH_SIZES || '1000,3000')
  .split(',')
  .map((text) => positive('NEOSYRINGE_BUILD_BENCH_SIZES', text, LAYERS));
const runs = positive('NEOSYRINGE_BUILD_BENCH_RUNS', process.env.NEOSYRINGE_BUILD_BENCH_RUNS || '5', 1);
const report = path.resolve(process.env.NEOSYRINGE_BUILD_BENCH_REPORT || 'build-cost-report.json');

const manifest = (directory) => JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));

/** The plugin and the runtime of one side, and the TypeScript its analysis loads. */
function sideOf(plugin, runtime) {
  const { version, exports } = manifest(plugin);
  const core = createRequire(path.join(realpathSync(plugin), 'package.json')).resolve('@djodjonx/neosyringe-core/analyzer');
  return {
    version,
    runtime: realpathSync(runtime),
    entry: path.join(realpathSync(plugin), exports['.'].import.default),
    typescript: createRequire(core)('typescript/package.json').version,
  };
}

function installedSide(folder) {
  const scope = path.join(folder, 'node_modules', '@djodjonx');
  const [plugin, runtime] = [path.join(scope, 'neosyringe-plugin'), path.join(scope, 'neosyringe')];
  if (!existsSync(plugin) || !existsSync(runtime)) throw new Error(`no baseline in ${folder}: its node_modules must hold ${BASELINE_PACKAGES.join(' and ')}`);
  return sideOf(plugin, runtime);
}

/** The published baseline, with the TypeScript of the candidate, installed in `folder`. */
function install(folder, typescript) {
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ private: true }));
  const npm = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', ...BASELINE_PACKAGES, `typescript@${typescript}`], {
    cwd: folder,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (npm.status !== 0) throw new Error(`the baseline did not install: ${npm.stderr || npm.error}`);
  return folder;
}

/** A project of `services` classes that reads the runtime of `side`. */
function projectOf(directory, services, side) {
  writeGraph(directory, services);
  const scope = path.join(directory, 'node_modules', '@djodjonx');
  mkdirSync(scope, { recursive: true });
  symlinkSync(side.runtime, path.join(scope, 'neosyringe'), 'junction');
  return directory;
}

/** One build in one fresh process: its wall time and its file reads. */
function buildOnce(project, side) {
  const start = performance.now();
  const run = spawnSync(process.execPath, [worker, project, side.entry, esbuild], { cwd: project, encoding: 'utf8' });
  const ms = performance.now() - start;
  if (run.status !== 0) throw new Error(`the build of ${project} failed: ${run.stderr}`);
  return { ms: Math.round(ms * 10) / 10, reads: JSON.parse(run.stdout).reads };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function measure(work, services, sides) {
  const projects = {};
  const samples = { baseline: [], candidate: [] };
  for (const [name, side] of Object.entries(sides)) projects[name] = projectOf(path.join(work, `${services}-${name}`), services, side);
  for (let run = 0; run < runs; run += 1) {
    // Interleaved, and each side first one time in two: a machine that drifts drifts on both.
    for (const name of run % 2 === 0 ? ['baseline', 'candidate'] : ['candidate', 'baseline']) {
      samples[name].push(buildOnce(projects[name], sides[name]));
    }
  }
  const wallMs = { baseline: samples.baseline.map((s) => s.ms), candidate: samples.candidate.map((s) => s.ms) };
  return {
    services,
    route: ROUTE,
    wallMs,
    baseline: sides.baseline.version,
    ratio: Math.round((median(wallMs.candidate) / median(wallMs.baseline)) * 10_000) / 10_000,
    reads: { baseline: median(samples.baseline.map((s) => s.reads)), candidate: median(samples.candidate.map((s) => s.reads)) },
  };
}

const work = mkdtempSync(path.join(realpathSync(tmpdir()), 'neosyringe-build-cost-'));
try {
  const candidate = sideOf(path.join(root, 'packages/unplugin'), path.join(root, 'packages/neosyringe'));
  const folder = process.env.NEOSYRINGE_BUILD_BENCH_BASELINE;
  const baseline = installedSide(folder ? path.resolve(folder) : install(path.join(work, 'baseline'), candidate.typescript));
  if (baseline.typescript !== candidate.typescript) {
    throw new Error(`the two sides load different TypeScript: ${baseline.typescript} and ${candidate.typescript}`);
  }
  const cells = sizes.map((services) => measure(work, services, { baseline, candidate }));
  writeFileSync(report, `${JSON.stringify({ cells }, null, 2)}\n`);
  for (const cell of cells) {
    console.log(`${cell.services} services, ${cell.route}: ratio ${cell.ratio} against ${cell.baseline}, `
      + `median ${median(cell.wallMs.candidate)} ms against ${median(cell.wallMs.baseline)} ms, `
      + `reads ${cell.reads.candidate} against ${cell.reads.baseline}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
