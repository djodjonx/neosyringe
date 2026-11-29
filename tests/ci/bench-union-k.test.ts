import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { assertReport } from '../../scripts/ci/lib/performance-budget.mjs';
import type { BenchEnvironment, BenchReport, MetricReport } from '../../scripts/ci/lib/performance-budget.mjs';
import { SAMPLE_MINIMUM_FLOOR_NS, calibrateCase } from '../bench/lib/measure.mjs';
import type { BatchOp, BenchHarness } from '../bench/lib/measure.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(root, 'tests/bench/union-k.mjs');
const bench = path.join(root, 'tests/bench/runtime-cost.mjs');
const caseKey = 'parent|full|open|10';
const scratch: string[] = [];

const batchNames = ['create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve'] as const;

const environment: BenchEnvironment = {
  node: 'v22.0.0',
  typescript: '5.9.3',
  sha: 'a'.repeat(40),
  dirty: false,
  cpu: 'test-cpu',
  cores: 4,
  memory: 1000,
  os: 'test',
  flags: '["--expose-gc"]',
  timerResolutionNs: 50_000,
};

type KRow = Record<string, number>;
type KTable = Record<string, KRow>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isKTable(value: unknown): value is KTable {
  if (!isRecord(value)) return false;
  return Object.values(value).every((row) => {
    if (!isRecord(row)) return false;
    return Object.values(row).every((item) => typeof item === 'number');
  });
}

/** The pure union. A missing module answers an empty table, so the assertion is the k, not the import. */
async function unionK(tables: readonly KTable[]): Promise<KTable> {
  try {
    const loaded: unknown = await import('../bench/lib/union-k.mjs');
    if (!isRecord(loaded) || typeof loaded.unionK !== 'function') return {};
    const merged: unknown = loaded.unionK(tables);
    return isKTable(merged) ? merged : {};
  } catch {
    return {};
  }
}

function widthRow(width: number): KRow {
  const row: KRow = {};
  for (const name of batchNames) row[name] = width;
  return row;
}

function metric(value: number): MetricReport {
  return {
    unit: 'ns',
    processes: Array.from({ length: 5 }, () => Array.from({ length: 7 }, () => value)),
    processMedians: Array.from({ length: 5 }, () => value),
    median: value,
    mad: 0,
  };
}

function budgetReport(k: KTable): BenchReport {
  return {
    environment,
    params: {
      sizes: [10],
      shapes: ['parent'],
      profiles: ['full'],
      modes: ['open'],
      processes: 5,
      samples: 7,
      resolveCount: 1000,
      resolveBatches: 7,
      k,
    },
    cases: [{
      shape: 'parent',
      profile: 'full',
      mode: 'open',
      size: 10,
      metrics: { create: metric(100) },
    }],
  };
}

function burnHarness(nsPerOp: number): { now: () => number; createHarness: () => BenchHarness } {
  let virtualNs = 0;
  const now = (): number => virtualNs / 1e6;
  const burn = (ops: number): void => {
    virtualNs += ops * nsPerOp;
  };
  const op = (): BatchOp => ({
    prepare() {},
    time(_state, k) {
      burn(k);
      return Array.from({ length: k }, () => ({ ok: true }));
    },
    check() {},
    release() {},
  });
  const createHarness = (): BenchHarness => ({
    shape: 'flat',
    size: 4,
    scopeDisposeCounts: () => [1],
    resolve(index) {
      burn(1);
      return { value: index };
    },
    heapAfterGc: () => 1,
    batches: {
      create: op(),
      createScope: op(),
      initialize: op(),
      destroy: op(),
      'cold-resolve': op(),
    },
  });
  return { now, createHarness };
}

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'l4-union-k-'));
  scratch.push(dir);
  return dir;
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('union k', () => {
  it('P1 union keeps the larger k per case and metric', async () => {
    const slow = { [caseKey]: { create: 10_000 } };
    const fast = { [caseKey]: { create: 100_000 } };
    const merged = await unionK([slow, fast]);
    expect(merged[caseKey]?.create).toBe(100_000);
    const left = budgetReport(slow);
    const right = budgetReport(fast);
    expect(() => assertReport(left, right)).toThrow('params mismatch: k parent|full|open|10');
    const united = budgetReport(merged);
    expect(assertReport(united, united)).toContain('create');
  });

  it('P2 a locked k that is too small for the faster side throws and the union k measures', async () => {
    const base = { 'flat|full|open|10': widthRow(10_000) };
    const slow = { 'flat|full|open|10': widthRow(100_000) };
    const merged = await unionK([base, slow]);
    const input = {
      minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
      samples: 1,
      batches: 1,
      count: 1,
    };
    const small = burnHarness(20);
    const refused = calibrateCase({
      ...input,
      now: small.now,
      createHarness: small.createHarness,
      fixedK: base['flat|full|open|10'],
    });
    await expect(refused).rejects.toThrow('batch k exceeded');
    const covered = burnHarness(20);
    let measuredCreate = 0;
    try {
      const measured = await calibrateCase({
        ...input,
        now: covered.now,
        createHarness: covered.createHarness,
        fixedK: merged['flat|full|open|10'],
      });
      measuredCreate = measured.k.create;
    } catch {
      measuredCreate = 0;
    }
    expect(measuredCreate).toBe(100_000);
  });

  it('P3 a case present on one side only keeps its k and mismatched params exit 1', async () => {
    const merged = await unionK([
      { 'parent|full|open|10': { create: 10_000 } },
      { 'flat|minimal|closed|10': { create: 4_000 } },
    ]);
    expect(merged['parent|full|open|10']?.create).toBe(10_000);
    expect(merged['flat|minimal|closed|10']?.create).toBe(4_000);

    const dir = tempDir();
    const left = path.join(dir, 'left.json');
    const right = path.join(dir, 'right.json');
    writeFileSync(left, `${JSON.stringify({ params: { sizes: [10], k: { 'flat|full|open|10': { create: 8 } } } })}\n`);
    writeFileSync(right, `${JSON.stringify({ params: { sizes: [100], k: { 'flat|full|open|10': { create: 8 } } } })}\n`);
    const run = spawnSync(process.execPath, [cli, left, right], { encoding: 'utf8', cwd: root });
    expect(run.status).toBe(1);
    expect(`${run.stdout}\n${run.stderr}`).toContain('params mismatch');
  });

  it('calibrate-only writes params.k and does not publish an empty cases list', () => {
    const dir = tempDir();
    const reportPath = path.join(dir, 'report.json');
    const run = spawnSync(process.execPath, [bench], {
      encoding: 'utf8',
      cwd: root,
      env: {
        ...process.env,
        NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1',
        NEOSYRINGE_BENCH_SIZES: '10',
        NEOSYRINGE_BENCH_SHAPES: 'flat',
        NEOSYRINGE_BENCH_PROFILES: 'full',
        NEOSYRINGE_BENCH_MODES: 'open',
        NEOSYRINGE_BENCH_PROCESSES: '1',
        NEOSYRINGE_BENCH_SAMPLES: '1',
        NEOSYRINGE_BENCH_RESOLVE_COUNT: '100',
        NEOSYRINGE_BENCH_RESOLVE_BATCHES: '1',
        NEOSYRINGE_BENCH_REPORT: reportPath,
      },
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    const report = readJson(reportPath);
    expect(isRecord(report) && report.calibrateOnly).toBe(true);
    expect(isRecord(report) && 'cases' in report).toBe(false);
    const params = isRecord(report) ? report.params : undefined;
    const k = isRecord(params) ? params.k : undefined;
    const row = isRecord(k) ? k['flat|full|open|10'] : undefined;
    expect(isRecord(row) && typeof row.create === 'number' && row.create >= 1).toBe(true);
  }, 180_000);
});
