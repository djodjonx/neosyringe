// overrideMany bench (topic 16). What N `override()` calls cost next to one `overrideMany` of the same N pairs, on a container
// with test overrides, a warm graph (the root is resolved before each install) and a binary tree of `services` classes.
// The containers are produced by the Analyzer and the Generator of the built packages. Build first: the bench refuses a dist
// that is older than the sources it reads. Every case is its own worker process (override-many-worker.mjs), the way
// alias-cost.mjs runs its cases, and nothing is timed before the container gave the value the mocks must give.
//
// Cases: for each graph size in NEOSYRINGE_BENCH_SERVICES (100,1000,5000) and each mock count in NEOSYRINGE_BENCH_MOCKS
// (1,10,100): a sequential `await override(token, factory)` per mock, and one `await overrideMany(entries)`. A mock is a leaf;
// a count larger than the number of leaves is skipped and said so. A sample is one install, then the first resolve of the
// root, in ms; the run is NEOSYRINGE_BENCH_ROUNDS rounds of NEOSYRINGE_BENCH_SAMPLES samples each, one fresh process per
// case and round, the order of the cases rotated every round.
//
// `--suite`: the same two strategies in a real vitest run of NEOSYRINGE_BENCH_SUITE_TESTS (200) generated tests, each
// installing the mocks, resolving the root and calling `clearOverrides()`; the total of the durations of the tests is
// reported per strategy. This is a measure, not a promise: the numbers are those of one machine and one run
// (contributing/benchmarks/topic-16-override-many.md). The script prints numbers and the report header, never a verdict.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = repoRoot();
const require = createRequire(path.join(root, 'packages/unplugin/package.json'));
assertFresh();
const { Analyzer } = require('@djodjonx/neosyringe-core/analyzer');
const { Generator } = require('@djodjonx/neosyringe-core/generator');
const ts = require('typescript');

const here = path.dirname(fileURLToPath(import.meta.url));
const worker = path.join(here, 'override-many-worker.mjs');
const suite = process.argv.includes('--suite');
const serviceCounts = listEnv('NEOSYRINGE_BENCH_SERVICES', '100,1000,5000');
const mockCounts = listEnv('NEOSYRINGE_BENCH_MOCKS', '1,10,100');
const samples = numberEnv('NEOSYRINGE_BENCH_SAMPLES', 5);
const rounds = numberEnv('NEOSYRINGE_BENCH_ROUNDS', 3);
const suiteTests = numberEnv('NEOSYRINGE_BENCH_SUITE_TESTS', 200);
const STRATEGIES = [
  { id: 'sequential', label: 'sequential override()' },
  { id: 'batch', label: 'one overrideMany()' },
];

function repoRoot() {
  let dir = path.resolve(process.cwd());
  for (;;) {
    try {
      readFileSync(path.join(dir, 'pnpm-workspace.yaml'));
      return dir;
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) throw new Error('racine du dépôt introuvable');
      dir = parent;
    }
  }
}

/** The newest mtime of a source file under `dir`. */
function newestSource(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestSource(entryPath) : statSync(entryPath).mtimeMs);
  }
  return newest;
}

/** The bench reads the built core: a dist older than the source it was built from measures another tree. */
function assertFresh() {
  const sources = newestSource(path.join(root, 'packages/core/src'));
  for (const entry of ['@djodjonx/neosyringe-core/analyzer', '@djodjonx/neosyringe-core/generator']) {
    const built = require.resolve(entry);
    if (statSync(built).mtimeMs < sources) throw new Error(`${built} is older than packages/core/src: run pnpm build first`);
  }
}

function numberEnv(name, fallback) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} requires integers >= 1`);
  return value;
}

function listEnv(name, fallback) {
  const values = String(process.env[name] || fallback).split(',').map(Number);
  if (values.some((value) => !Number.isInteger(value) || value < 1)) throw new Error(`${name} requires integers >= 1`);
  return values;
}

const HEAD = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
`;

/** A binary tree of `count` singleton classes: S(i) reads S(2i+1) and S(2i+2), and `sum()` of S0 counts every node. */
function sourceOf(count) {
  const classes = Array.from({ length: count }, (_, index) => {
    const children = [2 * index + 1, 2 * index + 2].filter((child) => child < count);
    const parameters = children.map((child, position) => `readonly c${position}: S${child}`).join(', ');
    const sum = children.map((_, position) => ` + this.c${position}.sum()`).join('');
    return `export class S${index} { constructor(${parameters}) {} sum(): number { return 1${sum}; } }`;
  });
  return `${HEAD}
${classes.join('\n')}
export const box = defineBuilderConfig({
  name: 'OverrideManyBench',
  injections: [${Array.from({ length: count }, (_, index) => `{ token: S${index} }`).join(', ')}],
});
`;
}

let fileCounter = 0;
const workDir = mkdtempSync(path.join(os.tmpdir(), 'neosyringe-override-many-bench-'));

/** The container with test overrides, compiled to CommonJS. */
function compile(source) {
  fileCounter += 1;
  const fileName = `/virtual/override-many-bench/case-${fileCounter}.ts`;
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, strict: true, noImplicitAny: false };
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, languageVersion, onError, shouldCreate) =>
    name === fileName ? ts.createSourceFile(name, source, languageVersion, true) : read(name, languageVersion, onError, shouldCreate);
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (name) => name === fileName || fileExists(name);
  const program = ts.createProgram([fileName], options, host);
  const graph = new Analyzer(program, { root: process.cwd(), validation: 'strict' }).extractAll().find((candidate) => candidate.sourceFileName === fileName);
  if (!graph) throw new Error('missing graph');
  // testOverrides is the 5th argument of the Generator: `override`, `overrideMany` and `clearOverrides` are enabled.
  const generator = new Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides: true });
  const generated = generator.generate();
  const code = `${source.slice(0, graph.variableStatementStart)}${generated}\nexport const box = ${generator.generateInstantiation()};${source.slice(graph.defineBuilderConfigEnd)}`;
  const js = ts.transpileModule(code.replace(/import\s*\{[^}]*\}\s*from\s*'@djodjonx\/neosyringe';\s*/g, ''), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const file = path.join(workDir, `case-${fileCounter}.cjs`);
  writeFileSync(file, js);
  return { file, bytes: Buffer.byteLength(generated) };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

function leavesOf(count) {
  return count - Math.floor(count / 2);
}

/** The cases that fit: a mock is a leaf. */
function plan() {
  const cases = [];
  const skipped = [];
  for (const services of serviceCounts) {
    const compiled = compile(sourceOf(services));
    for (const mocks of mockCounts) {
      if (mocks > leavesOf(services)) {
        skipped.push(`${mocks} mocks on ${services} services (${leavesOf(services)} leaves)`);
        continue;
      }
      for (const strategy of STRATEGIES) {
        cases.push({ services, mocks, strategy, name: `${services}/${mocks} ${strategy.label}`, ...compiled, install: [], resolve: [] });
      }
    }
  }
  return { cases, skipped };
}

/** One case in a process of its own: the worker checks the container, warms up, takes the samples. */
function runWorker(item) {
  const run = spawnSync(process.execPath, [worker, item.file, item.strategy.id, String(item.services), String(item.mocks), item.name], {
    encoding: 'utf8',
    env: { ...process.env, NEOSYRINGE_BENCH_SAMPLES: String(samples) },
  });
  if (run.status !== 0) throw new Error(`${item.name}: ${(run.stderr || run.stdout || 'worker failed').trim()}`);
  const report = JSON.parse(run.stdout.trim().split('\n').pop() ?? '');
  if (report.name !== item.name || !Array.isArray(report.samples)) throw new Error(`${item.name}: unexpected worker report`);
  return report.samples;
}

/** The test file of one strategy: `suiteTests` tests, each installs the mocks, resolves the root and clears the overrides. */
function suiteFiles(item, strategy) {
  const dir = path.join(workDir, `suite-${strategy.id}-${item.services}-${item.mocks}`);
  // The same leaves as `mockIndexes` of override-many-worker.mjs.
  const indexes = Array.from({ length: item.mocks }, (_, index) => Math.floor(item.services / 2) + Math.floor((index * leavesOf(item.services)) / item.mocks));
  const install = strategy.id === 'batch'
    ? 'await box.overrideMany(entries);'
    : 'for (const [token, factory] of entries) await box.override(token, factory);';
  const body = [
    "import { createRequire } from 'node:module';",
    `const loaded = createRequire(import.meta.url)(${JSON.stringify(item.file)});`,
    'const { box, S0 } = loaded;',
    `const entries = ${JSON.stringify(indexes)}.map((index) => [loaded['S' + index], () => ({ sum: () => 1000 + index })]);`,
    `for (let test = 0; test < ${suiteTests}; test += 1) {`,
    "  it('mocks ' + test, async () => {",
    `    ${install}`,
    '    box.resolve(S0).sum();',
    '    await box.clearOverrides();',
    '  });',
    '}',
    '',
  ].join('\n');
  return { dir, body };
}

function runSuite(item, strategy) {
  const { dir, body } = suiteFiles(item, strategy);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'suite.test.mjs'), body);
  writeFileSync(path.join(dir, 'vitest.config.mjs'), "export default { test: { globals: true, include: ['suite.test.mjs'] } };\n");
  const report = path.join(dir, 'report.json');
  const vitestPackage = createRequire(path.join(root, 'package.json')).resolve('vitest/package.json');
  const vitest = path.join(path.dirname(vitestPackage), JSON.parse(readFileSync(vitestPackage, 'utf8')).bin.vitest);
  const run = spawnSync(process.execPath, [vitest, 'run', '--root', dir, '--config', path.join(dir, 'vitest.config.mjs'), '--reporter=json', `--outputFile=${report}`], {
    encoding: 'utf8',
  });
  if (run.status !== 0) throw new Error(`${strategy.label}: vitest failed: ${(run.stderr || run.stdout).trim()}`);
  const results = JSON.parse(readFileSync(report, 'utf8'));
  const tests = results.testResults.flatMap((file) => file.assertionResults);
  if (tests.length !== suiteTests || tests.some((test) => test.status !== 'passed')) throw new Error(`${strategy.label}: the suite did not pass`);
  return tests.reduce((total, test) => total + test.duration, 0);
}

const loadBefore = os.loadavg().map((value) => value.toFixed(2)).join(' ');
const { cases, skipped } = plan();
const started = new Date().toISOString();
const lines = [];
try {
  if (suite) {
    for (const item of cases.filter((candidate) => candidate.strategy.id === 'sequential')) {
      const sequential = runSuite(item, STRATEGIES[0]);
      const batch = runSuite(item, STRATEGIES[1]);
      lines.push(`| ${item.services} | ${item.mocks} | ${suiteTests} | ${sequential.toFixed(1)} | ${batch.toFixed(1)} | ${(batch / sequential).toFixed(2)} |`);
    }
  } else {
    for (let round = 0; round < rounds; round += 1) {
      for (let offset = 0; offset < cases.length; offset += 1) {
        const item = cases[(offset + round) % cases.length];
        for (const sample of runWorker(item)) {
          item.install.push(sample.install);
          item.resolve.push(sample.resolve);
        }
      }
    }
    for (const item of cases) {
      const base = cases.find((other) => other.services === item.services && other.mocks === item.mocks && other.strategy.id === 'sequential');
      const total = median(item.install.map((value, index) => value + (item.resolve[index] ?? 0)));
      const baseTotal = median(base.install.map((value, index) => value + (base.resolve[index] ?? 0)));
      lines.push(`| ${item.services} | ${item.mocks} | ${item.strategy.label} | ${median(item.install).toFixed(2)} | ${median(item.resolve).toFixed(2)} | ${total.toFixed(2)} | ${(total / baseTotal).toFixed(2)} | ${item.bytes} |`);
    }
  }
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
const loadAfter = os.loadavg().map((value) => value.toFixed(2)).join(' ');

const header = suite
  ? `| services | mocks | tests | sequential override() total ms | one overrideMany() total ms | x sequential |
| --- | --- | --- | --- | --- | --- |`
  : `| services | mocks | strategy | install ms (median) | first resolve ms (median) | install + resolve ms (median) | x sequential | generated bytes |
| --- | --- | --- | --- | --- | --- | --- | --- |`;
process.stdout.write([
  suite
    ? `override-many-cost --suite: tests=${suiteTests} (one vitest run per strategy and case)`
    : `override-many-cost: rounds=${rounds} samples=${samples} (one process per case and round, warm graph)`,
  `source: git ${git(['rev-parse', 'HEAD'])} dirty=${git(['status', '--porcelain']).length > 0}`,
  `machine: ${os.cpus()[0]?.model ?? 'unknown'} x${os.cpus().length}, ${os.platform()} ${os.arch()}, node ${process.version}, typescript ${ts.version}`,
  `started: ${started}; ended: ${new Date().toISOString()}`,
  `load average (1 5 15 min) before: ${loadBefore}; after: ${loadAfter}`,
  ...(skipped.length > 0 ? [`skipped: ${skipped.join('; ')}`] : []),
  '',
  header,
  ...lines,
  '',
].join('\n'));
