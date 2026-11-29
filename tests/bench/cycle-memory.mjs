// Bench of the heap held by the modular cycle validator (topic 13): dense graphs of N registrations.
// A bench suite, never a unit suite: it reads the heap. It reads the core dist, already built
// (`pnpm --filter @djodjonx/neosyringe-core build`), or the dist named by `--dist <dir>` to compare two builds.
//
//   node --expose-gc tests/bench/cycle-memory.mjs
//   node --expose-gc tests/bench/cycle-memory.mjs --dist packages/core/dist-before
//   NEOSYRINGE_BENCH_CYCLE_SIZES=200,400,800 NEOSYRINGE_BENCH_PROCESSES=5 node --expose-gc tests/bench/cycle-memory.mjs
//
// One child process per repetition, one `CycleValidator.validate` call per child, on a hand-built config graph
// (factory registrations, so no TypeScript program is involved). Two shapes, both complete digraphs:
// - `one-multi`: one multi token of N contributions, every contribution needs that token.
// - `many-tokens`: N distinct multi tokens of one contribution each, every one needs all the others.
// Metrics, per shape and N, the median of the repetitions, in MB. `heapUsed` is always read right after a collection:
// - `search-peak`: the largest `heapUsed` minus the one before the call, over about 40 collections forced during
//   the search (the hook on `Array.prototype.sort` counts calls, one per back edge in the 4459c2a build, so it is
//   only a clock: a build that never sorts is sampled at the end of the search only). It includes the errors built so far.
// - `after-gc`: `heapUsed` after a collection with the result still alive, minus `heapUsed` before the call.
//   This is the size of the result. It is read after `validate` returns, so the search itself is already dead.
// - `search-over-result`: `max(0, search-peak - after-gc)`. What the search held beyond the final result. It is a
//   lower bound: a sample taken before the last errors exist hides the part of the result still to come.
// - `errors`: how many errors the validator returned. It must be equal between two builds on the same shape.
// What none of them sees: a per-back-edge key that is dropped at once (a transient allocation). A forced collection
// frees it, so this bench says nothing about allocation churn.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MB = 1024 * 1024;
const args = process.argv.slice(2);
const root = repoRoot();
const distArg = optionOf('--dist');
const dist = distArg ? path.resolve(distArg) : path.join(root, 'packages/core/dist');
const childSize = optionOf('--child');
const childShape = optionOf('--shape');

function optionOf(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function repoRoot() {
  let dir = path.resolve(process.cwd());
  while (!exists(path.join(dir, 'pnpm-workspace.yaml'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('racine du dépôt introuvable');
    dir = parent;
  }
  return dir;
}

function exists(file) {
  try {
    readFileSync(file);
    return true;
  } catch {
    return false;
  }
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** A config graph the validator reads: only `definition`, `node` and the two maps matter to it. */
function configOf(shape, count) {
  const localInjections = new Map();
  const multiInjections = new Map();
  const info = (tokenId, dependencies) => ({
    __kind: 'info',
    definition: { type: 'factory', tokenId, factoryDependencies: dependencies.map((dep) => ({ tokenId: dep })) },
    node: { bench: tokenId },
    tokenText: tokenId,
  });
  if (shape === 'one-multi') {
    multiInjections.set('Multi', Array.from({ length: count }, () => info('Multi', ['Multi'])));
  } else {
    const tokens = Array.from({ length: count }, (_, index) => `T${index}`);
    for (const token of tokens) multiInjections.set(token, [info(token, tokens)]);
  }
  return { localInjections, multiInjections, sourceFile: { fileName: 'bench.ts' } };
}

async function runChild(shape, count) {
  const gc = globalThis.gc;
  if (typeof gc !== 'function') throw new Error('run with node --expose-gc');
  const { CycleValidator, DependencyAnalyzer } = await import(pathToFileURL(path.join(dist, 'analyzer/index.mjs')).href);
  const validator = new CycleValidator(new DependencyAnalyzer(undefined, undefined));
  const config = configOf(shape, count);
  gc();
  const before = process.memoryUsage().heapUsed;
  const step = Math.max(1, Math.floor((count * count) / 2 / 40));
  const nativeSort = Array.prototype.sort;
  let calls = 0;
  let peak = -Infinity;
  Array.prototype.sort = function sortAndSample(...sortArgs) {
    calls += 1;
    if (calls % step === 0) {
      gc();
      peak = Math.max(peak, process.memoryUsage().heapUsed - before);
    }
    return nativeSort.apply(this, sortArgs);
  };
  let errors;
  try {
    errors = validator.validate(config, {});
  } finally {
    Array.prototype.sort = nativeSort;
  }
  gc();
  const afterGc = process.memoryUsage().heapUsed - before;
  process.stdout.write(`${JSON.stringify({ errors: errors.length, searchPeak: peak, afterGc })}\n`);
}

function runParent() {
  const sizes = (process.env.NEOSYRINGE_BENCH_CYCLE_SIZES || '200,400,800').split(',').map((part) => Number(part.trim()));
  const processes = Number(process.env.NEOSYRINGE_BENCH_PROCESSES || 5);
  const shapes = (process.env.NEOSYRINGE_BENCH_CYCLE_SHAPES || 'one-multi,many-tokens').split(',').map((part) => part.trim());
  for (const value of [...sizes, processes]) {
    if (!Number.isInteger(value) || value < 1) throw new Error('sizes and processes require integers >= 1');
  }
  process.stdout.write(`${JSON.stringify({
    machine: `${os.cpus()[0]?.model ?? 'unknown'} (${os.arch()})`,
    node: process.version,
    dist: path.relative(root, dist),
    processes,
  })}\n`);
  for (const shape of shapes) {
    for (const count of sizes) {
      const searchPeak = [];
      const afterGc = [];
      const overResult = [];
      const counts = new Set();
      for (let run = 0; run < processes; run += 1) {
        const child = spawnSync(
          process.execPath,
          ['--expose-gc', '--max-old-space-size=8192', process.argv[1], '--dist', dist, '--child', String(count), '--shape', shape],
          { encoding: 'utf8', maxBuffer: 1 << 20 },
        );
        if (child.status !== 0) throw new Error(`child ${shape} ${count} failed: ${child.stderr || child.stdout}`);
        const sample = JSON.parse(child.stdout.trim().split('\n').pop());
        // No sample (the search never sorted): the search held nothing that was measured.
        searchPeak.push(Number.isFinite(sample.searchPeak) ? sample.searchPeak / MB : 0);
        afterGc.push(sample.afterGc / MB);
        overResult.push(Math.max(0, searchPeak[searchPeak.length - 1] - afterGc[afterGc.length - 1]));
        counts.add(sample.errors);
      }
      process.stdout.write(`${JSON.stringify({
        shape,
        n: count,
        errors: [...counts],
        'search-peak-mb': Number(median(searchPeak).toFixed(1)),
        'after-gc-mb': Number(median(afterGc).toFixed(1)),
        'search-over-result-mb': Number(median(overResult).toFixed(1)),
        samples: {
          'search-peak-mb': searchPeak.map((v) => Number(v.toFixed(1))),
          'after-gc-mb': afterGc.map((v) => Number(v.toFixed(1))),
          'search-over-result-mb': overResult.map((v) => Number(v.toFixed(1))),
        },
      })}\n`);
    }
  }
}

if (childSize !== undefined) await runChild(childShape ?? 'one-multi', Number(childSize));
else runParent();
