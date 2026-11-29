// One overrideMany-bench case, one process (like alias-worker.mjs): no other case shares its JIT state. The module is the
// compiled container the parent wrote. Nothing is timed before the container gave, for these mocks, the value they must give.
//
// The graph is a binary tree of `services` classes S0..S(n-1): S(i) reads S(2i+1) and S(2i+2) when they exist, and `sum()` of
// S0 counts every node. A mock is a leaf; the mocked leaf k answers `1000 + k`, so a container that ignored an override, or
// applied it to another token, answers another sum.
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const [modulePath, strategy, servicesText, mocksText, name] = process.argv.slice(2);
if (!modulePath || !strategy || !servicesText || !mocksText || !name) {
  throw new Error('usage: override-many-worker.mjs <module> <sequential|batch> <services> <mocks> <case name>');
}
if (strategy !== 'sequential' && strategy !== 'batch') throw new Error(`${name}: strategy is sequential or batch`);
const services = Number(servicesText);
const mocks = Number(mocksText);
const samples = Number(process.env.NEOSYRINGE_BENCH_SAMPLES || 5);
const warmup = 1;

/** The leaves of the tree are the nodes whose first child is out of range. Mocks are spread over them. */
function mockIndexes(count, wanted) {
  const firstLeaf = Math.floor(count / 2);
  const leaves = count - firstLeaf;
  if (wanted > leaves) throw new Error(`${wanted} mocks do not fit on the ${leaves} leaves of ${count} services`);
  return Array.from({ length: wanted }, (_, index) => firstLeaf + Math.floor((index * leaves) / wanted));
}

const loaded = createRequire(import.meta.url)(modulePath);
const { box } = loaded;
const root = loaded.S0;
const indexes = mockIndexes(services, mocks);
const entries = indexes.map((index) => [loaded[`S${index}`], () => ({ sum: () => 1000 + index })]);
const expected = services + indexes.reduce((total, index) => total + 999 + index, 0);

async function install() {
  if (strategy === 'batch') {
    await box.overrideMany(entries);
    return;
  }
  for (const [token, factory] of entries) await box.override(token, factory);
}

async function once() {
  await box.clearOverrides();
  box.resolve(root);
  const started = performance.now();
  await install();
  const installed = performance.now();
  const value = box.resolve(root).sum();
  const resolved = performance.now();
  return { value, install: installed - started, resolve: resolved - installed };
}

const first = await once();
if (first.value !== expected) {
  throw new Error(`${name}: the resolved value differs (expected ${expected}, got ${first.value})`);
}
for (let index = 0; index < warmup; index += 1) await once();
const taken = [];
for (let index = 0; index < samples; index += 1) {
  const sample = await once();
  if (sample.value !== expected) throw new Error(`${name}: the resolved value differs (expected ${expected}, got ${sample.value})`);
  taken.push({ install: sample.install, resolve: sample.resolve });
}
await box.clearOverrides();
process.stdout.write(`${JSON.stringify({ name, samples: taken })}\n`);
