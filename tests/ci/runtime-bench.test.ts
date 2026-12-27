import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import {
  SAMPLE_MINIMUM_FLOOR_NS,
  benchmarkResolve,
  calibrateCase,
  makeOrder,
  measureCase,
  sampleMinimumNs,
  summarize,
} from '../bench/lib/measure.mjs';
import type { BatchOp, BenchHarness, CheckResult, TimedResult } from '../bench/lib/measure.mjs';
import { readBatchK } from '../bench/lib/batch-k.mjs';
import { compareBudget, distribution } from '../../scripts/ci/lib/performance-budget.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bench = path.join(root, 'tests/bench/runtime-cost.mjs');
const worker = path.join(root, 'tests/bench/runtime-worker.mjs');
const batchKNames = ['create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve'] as const;
const scratch: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't05-runtime-'));
  scratch.push(dir);
  return dir;
}

function asCheck(value: CheckResult | Promise<unknown>): CheckResult | undefined {
  if (typeof value !== 'object' || value === null || value instanceof Promise) return undefined;
  if (!('scopeCounts' in value) || !Array.isArray(value.scopeCounts)) return undefined;
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'number');
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

interface RuntimeEnvironment {
  node: string;
  typescript: string;
  sha: string;
  dirty: boolean;
  cpu: string;
  timerResolutionNs?: number;
}

interface RuntimeParams {
  sizes: number[];
  shapes: string[];
  profiles: string[];
  modes: string[];
  processes: number;
  samples: number;
  sampleMinimumNs?: number;
  k?: unknown;
}

interface RuntimeReport {
  environment: RuntimeEnvironment;
  params: RuntimeParams;
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function isRuntimeReport(value: unknown): value is RuntimeReport {
  if (!isRecord(value) || !isRecord(value.environment) || !isRecord(value.params)) return false;
  const env = value.environment;
  const params = value.params;
  return typeof env.node === 'string'
    && typeof env.typescript === 'string'
    && typeof env.sha === 'string'
    && typeof env.dirty === 'boolean'
    && typeof env.cpu === 'string'
    && isNumberArray(params.sizes)
    && isStringArray(params.shapes)
    && isStringArray(params.profiles)
    && isStringArray(params.modes)
    && typeof params.processes === 'number'
    && typeof params.samples === 'number';
}

function metricRows(report: unknown, name: string): number[][] | undefined {
  if (!isRecord(report) || !Array.isArray(report.cases)) return undefined;
  const item = report.cases[0];
  if (!isRecord(item) || !isRecord(item.metrics)) return undefined;
  const metric = item.metrics[name];
  if (!isRecord(metric) || !Array.isArray(metric.processes)) return undefined;
  const rows: number[][] = [];
  for (const row of metric.processes) {
    if (!isNumberArray(row)) return undefined;
    rows.push(row);
  }
  return rows;
}

function metricField(report: unknown, name: string, field: string): unknown {
  if (!isRecord(report) || !Array.isArray(report.cases)) return undefined;
  const item = report.cases[0];
  if (!isRecord(item) || !isRecord(item.metrics)) return undefined;
  const metric = item.metrics[name];
  if (!isRecord(metric)) return undefined;
  return metric[field];
}

function caseField(report: unknown, name: string): unknown {
  if (!isRecord(report) || !Array.isArray(report.cases)) return undefined;
  const item = report.cases[0];
  if (!isRecord(item)) return undefined;
  return item[name];
}

function idleBatch(): BatchOp {
  return {
    time(_state, k) {
      return Array.from({ length: k }, () => ({ ok: true }));
    },
    check() {},
  };
}

function isTimed(value: CheckResult | TimedResult): value is TimedResult {
  return 'metrics' in value && 'k' in value;
}

function scheduleKeys(report: unknown): string[] | undefined {
  if (!isRecord(report) || !Array.isArray(report.schedule)) return undefined;
  const keys: string[] = [];
  for (const item of report.schedule) {
    if (!isRecord(item) || typeof item.process !== 'number' || typeof item.shape !== 'string') return undefined;
    keys.push(`${item.process}:${item.shape}`);
  }
  return keys;
}

function fixedBatchK(width: number): Record<(typeof batchKNames)[number], number> {
  const row = {
    create: width,
    createScope: width,
    initialize: width,
    destroy: width,
    'cold-resolve': width,
    'warm-resolve': width,
  };
  return row;
}

const tinyBench = {
  NEOSYRINGE_BENCH_PROCESSES: '1',
  NEOSYRINGE_BENCH_SAMPLES: '1',
  NEOSYRINGE_BENCH_RESOLVE_BATCHES: '1',
  NEOSYRINGE_BENCH_RESOLVE_COUNT: '100',
};

function burnHarness(nsPerOp: number) {
  let virtualNs = 0;
  const now = () => virtualNs / 1e6;
  const burn = (ops: number) => {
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

interface WarmupClock {
  readonly now: () => number;
  readonly advance: (ms: number) => void;
}

function warmupClock(): WarmupClock {
  let ms = 0;
  return { now: () => ms, advance(delta) { ms += delta; } };
}

// A create batch whose time() lasts cost(call) ms on a virtual clock. Other hooks may move the clock too.
function warmupOp(clock: WarmupClock, cost: (call: number) => number, hooks: Partial<BatchOp> = {}) {
  const state = { calls: 0 };
  const op: BatchOp = {
    ...hooks,
    time(_state, k) {
      state.calls += 1;
      clock.advance(cost(state.calls));
      return Array.from({ length: k }, () => ({ ok: true }));
    },
    check: hooks.check ?? (() => {}),
  };
  return { op, state };
}

// A k where the calls minimum of the warmup (20000) is already met by two batches.
const WARM_K = 20_000;

// Only the create metric runs at k; the other metrics keep k = 1.
async function measureCreate(
  clock: WarmupClock,
  op: BatchOp,
  options: { minimumNs?: number; gc?: () => void; k?: number } = {},
) {
  const result = await measureCase({
    now: clock.now,
    gc: options.gc ?? (() => {}),
    minimumNs: options.minimumNs ?? SAMPLE_MINIMUM_FLOOR_NS,
    samples: 7,
    batches: 7,
    count: 1,
    fixedK: { ...fixedBatchK(1), create: options.k ?? 1 },
    createHarness: () => ({
      shape: 'flat',
      size: 1,
      scopeDisposeCounts: () => [1],
      resolve: (index) => ({ value: index }),
      heapAfterGc: () => 1,
      batches: {
        create: op,
        createScope: idleBatch(),
        initialize: idleBatch(),
        destroy: idleBatch(),
        'cold-resolve': idleBatch(),
      },
    }),
  });
  if (!isTimed(result)) throw new Error('missing metrics');
  return result;
}

// A warm-resolve whose batch of perBatch resolves lasts cost(batch) ms on a virtual clock:
// the clock moves once per batch, on its first resolve. state.calls counts batches.
// The first resolve of batch wrongBatch returns a wrong instance. perBatch 1 is one resolve per batch.
function warmResolve(clock: WarmupClock, cost: (batch: number) => number, wrongBatch?: number, perBatch = 1) {
  const state = { calls: 0, resolves: 0 };
  const resolve = (index: number) => {
    const first = state.resolves % perBatch === 0;
    state.resolves += 1;
    if (first) {
      state.calls += 1;
      clock.advance(cost(state.calls));
    }
    return { value: first && state.calls === wrongBatch ? 99 : index };
  };
  return { resolve, state };
}

function runWarmResolve(clock: WarmupClock, resolve: (index: number) => { value: number }, fixedCount?: number) {
  return benchmarkResolve({
    resolve,
    size: 1,
    count: 1,
    batches: 7,
    now: clock.now,
    minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
    ...(fixedCount === undefined ? {} : { fixedCount }),
  });
}

function runBench(reportPath: string, env: Record<string, string>) {
  return spawnSync(process.execPath, [bench], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...process.env,
      NEOSYRINGE_BENCH_SIZES: '10',
      NEOSYRINGE_BENCH_SHAPES: 'flat',
      NEOSYRINGE_BENCH_PROFILES: 'full',
      NEOSYRINGE_BENCH_MODES: 'open',
      NEOSYRINGE_BENCH_PROCESSES: '5',
      NEOSYRINGE_BENCH_SAMPLES: '7',
      NEOSYRINGE_BENCH_RESOLVE_COUNT: '1000',
      NEOSYRINGE_BENCH_RESOLVE_BATCHES: '7',
      NEOSYRINGE_BENCH_REPORT: reportPath,
      ...env,
    },
  });
}

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('runtime bench', () => {
  it('benchmarkResolve wrong instance', () => {
    expect(() => benchmarkResolve({
      resolve: () => ({ value: 0 }),
      size: 2,
      count: 8,
      batches: 1,
    })).toThrow('incorrect resolution');
  });

  it('makeOrder guards', () => {
    expect(() => makeOrder(0, 1)).toThrow('positive sizes required');
    expect(() => makeOrder(1, 0)).toThrow('positive sizes required');
    expect(() => makeOrder(1.5, 1)).toThrow('positive sizes required');
  });

  it('summarize', () => {
    expect(summarize([1, 2, 3])?.median).toBe(2);
    expect(summarize([1, 2])?.median).toBe(1.5);
    expect(() => summarize([])).toThrow('finite samples required');
    expect(() => summarize([NaN])).toThrow('finite samples required');
  });

  it('positive batches', () => {
    expect(() => benchmarkResolve({
      resolve: (index) => ({ value: index }),
      size: 1,
      count: 1,
      batches: 0,
    })).toThrow('positive batches required');
  });

  it('perCall guard', () => {
    expect(() => benchmarkResolve({
      resolve: (index) => ({ value: index }),
      size: 1,
      count: 1,
      batches: 1,
      perCall: 0,
    })).toThrow('positive sizes required');
  });

  it('warm resolve divides by perCall', () => {
    let tick = 0;
    const now = () => {
      tick += 1;
      return tick;
    };
    const resolve = (index: number) => ({ value: index });
    const once = benchmarkResolve({
      resolve, size: 4, count: 20, batches: 1, perCall: 1, now, minimumNs: 0,
    });
    const scaled = benchmarkResolve({
      resolve, size: 4, count: 20, batches: 1, perCall: 10, now, minimumNs: 0,
    });
    expect(once.median / scaled.median).toBe(10);
  });

  it('cold resolve wrong instance', async () => {
    const harness: BenchHarness = {
      shape: 'flat',
      size: 1,
      coldIndex: 0,
      scopeDisposeCounts: () => [1],
      resolve: (index) => ({ value: index }),
      heapAfterGc: () => 1,
      batches: {
        create: idleBatch(),
        createScope: idleBatch(),
        initialize: idleBatch(),
        destroy: idleBatch(),
        'cold-resolve': {
          time(_state, k) {
            return Array.from({ length: k }, () => ({ value: 99 }));
          },
          check(item) {
            if (typeof item !== 'object' || item === null || !('value' in item) || item.value !== 0) {
              throw new Error('incorrect resolution');
            }
          },
        },
      },
    };
    const pending = measureCase({
      createHarness: () => harness,
      samples: 1,
      batches: 1,
      count: 1,
      minimumNs: 0,
    });
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toThrow('incorrect resolution');
  });

  it('sample minimum is at least 1 ms and 1000 ticks', () => {
    expect(sampleMinimumNs(41.67)).toBe(SAMPLE_MINIMUM_FLOOR_NS);
    expect(sampleMinimumNs(2_000)).toBe(2_000_000);
    expect(() => sampleMinimumNs(0)).toThrow('positive timer resolution required');
  });

  it('batch size grows until the sample reaches the minimum', async () => {
    let virtualMs = 0;
    const stepMs = 0.01;
    const now = () => virtualMs;
    const op = (): BatchOp => ({
      time(_state, k) {
        const items = [];
        for (let index = 0; index < k; index += 1) {
          virtualMs += stepMs;
          items.push({ ok: true });
        }
        return items;
      },
      check(item) {
        if (typeof item !== 'object' || item === null || !('ok' in item) || item.ok !== true) {
          throw new Error('bad batch object');
        }
      },
    });
    const pending = measureCase({
      now,
      minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
      samples: 2,
      batches: 1,
      count: 1,
      createHarness: () => ({
        shape: 'flat',
        size: 4,
        scopeDisposeCounts: () => [1],
        resolve: (index) => {
          virtualMs += stepMs;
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
      }),
    });
    const result = await pending;
    if (!isTimed(result)) throw new Error('missing metrics');
    const timed = ['create', 'createScope', 'initialize', 'destroy', 'cold-resolve'] as const;
    for (const name of timed) {
      const width = result.k[name];
      expect(width).toBeGreaterThan(1);
      for (const sample of result.metrics[name].samples) {
        expect(sample * width).toBeGreaterThanOrEqual(SAMPLE_MINIMUM_FLOOR_NS);
      }
    }
    const warmK = result.k['warm-resolve'];
    expect(warmK).toBeGreaterThan(1);
    for (const sample of result.metrics['warm-resolve'].samples) {
      expect(sample * warmK).toBeGreaterThanOrEqual(SAMPLE_MINIMUM_FLOOR_NS);
    }
  });

  it('one bad object in a batch is refused', async () => {
    let virtualMs = 0;
    const stepMs = 0.01;
    const now = () => virtualMs;
    const good = (): BatchOp => ({
      time(_state, k) {
        for (let index = 0; index < k; index += 1) virtualMs += stepMs;
        return Array.from({ length: k }, () => ({ ok: true }));
      },
      check() {},
    });
    const pending = measureCase({
      now,
      minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
      samples: 1,
      batches: 1,
      count: 1,
      createHarness: () => ({
        shape: 'flat',
        size: 2,
        scopeDisposeCounts: () => [1],
        resolve: (index) => {
          virtualMs += stepMs;
          return { value: index };
        },
        heapAfterGc: () => 1,
        batches: {
          create: {
            time(_state, k) {
              const items = [];
              for (let index = 0; index < k; index += 1) {
                virtualMs += stepMs;
                items.push({ ok: !(k > 1 && index === k - 1) });
              }
              return items;
            },
            check(item) {
              if (typeof item !== 'object' || item === null || !('ok' in item) || item.ok !== true) {
                throw new Error('bad batch object');
              }
            },
          },
          createScope: good(),
          initialize: good(),
          destroy: good(),
          'cold-resolve': good(),
        },
      }),
    });
    await expect(pending).rejects.toThrow('bad batch object');
  });

  it('a batch length mismatch is refused', async () => {
    const pending = measureCase({
      minimumNs: 0,
      samples: 1,
      batches: 1,
      count: 1,
      createHarness: () => ({
        shape: 'flat',
        size: 1,
        scopeDisposeCounts: () => [1],
        resolve: (index) => ({ value: index }),
        heapAfterGc: () => 1,
        batches: {
          create: {
            time() {
              return [];
            },
            check() {},
          },
          createScope: idleBatch(),
          initialize: idleBatch(),
          destroy: idleBatch(),
          'cold-resolve': idleBatch(),
        },
      }),
    });
    await expect(pending).rejects.toThrow('batch length mismatch');
  });

  it('scope release check', () => {
    const ok = asCheck(measureCase({
      createHarness: () => ({ shape: 'flat', size: 2, scopeDisposeCounts: () => [1, 1] }),
    }));
    expect(ok?.scopeCounts).toEqual([1, 1]);
    expect(() => measureCase({
      createHarness: () => ({ shape: 'flat', size: 1, scopeDisposeCounts: () => [0] }),
    })).toThrow('scope singleton not disposed exactly once');
    expect(() => measureCase({
      createHarness: () => ({ shape: 'flat', size: 1, scopeDisposeCounts: () => [2] }),
    })).toThrow('scope singleton not disposed exactly once');
  });

  it('parent borrow check', () => {
    expect(() => measureCase({
      createHarness: () => ({
        shape: 'parent',
        size: 2,
        scopeDisposeCounts: () => [1],
        parentDisposeCounts: () => [1],
      }),
    })).toThrow('parent instance disposed by child destroy');
  });

  it('report environment', () => {
    const dir = tempDir();
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, {});
    expect(run.status).toBe(0);
    const report = readJson(reportPath);
    if (!isRuntimeReport(report)) throw new Error('invalid runtime report');
    expect(report.environment.node).toBe(process.version);
    expect(report.environment.typescript).toBe(ts.version);
    expect(report.environment.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(typeof report.environment.dirty).toBe('boolean');
    expect(report.environment.cpu.length).toBeGreaterThan(0);
    expect(report.params).toMatchObject({
      sizes: [10],
      shapes: ['flat'],
      profiles: ['full'],
      modes: ['open'],
      processes: 5,
      samples: 7,
    });
    expect(report.environment.timerResolutionNs).toBeGreaterThan(0);
    expect(report.params.sampleMinimumNs).toBeGreaterThanOrEqual(SAMPLE_MINIMUM_FLOOR_NS);
    if (!isRecord(report.params.k)) throw new Error('missing batch k');
    const row = report.params.k['flat|full|open|10'];
    if (!isRecord(row)) throw new Error('missing batch k');
    for (const name of ['create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve']) {
      const value = row[name];
      if (typeof value !== 'number') throw new Error(`missing batch k ${name}`);
      expect(value).toBeGreaterThan(0);
    }
    expect(metricRows(report, 'warm-resolve')?.[0]?.length).toBe(7);
    expect(metricRows(report, 'build')?.length).toBe(5);
    expect(metricRows(report, 'build')?.[0]?.length).toBe(7);
    expect(metricRows(report, 'initialize')?.[0]?.length).toBe(7);
    const warmK = row['warm-resolve'];
    if (typeof warmK !== 'number') throw new Error('missing batch k warm-resolve');
    expect(warmK).toBeGreaterThanOrEqual(1000);
    expect(caseField(report, 'resolveCount')).toBe(warmK);
    expect(caseField(report, 'error')).toBeUndefined();
    expect(typeof metricField(report, 'create', 'shortSamples')).toBe('number');
  }, 180_000);

  it('P29 the dispatch threshold reaches the generated code and the report, and a bad value is refused', () => {
    const dir = tempDir();
    const written = (value: string | undefined): unknown => {
      const reportPath = path.join(dir, `dispatch-${value ?? 'unset'}.json`);
      const env = value === undefined ? tinyBench : { ...tinyBench, NEOSYRINGE_BENCH_DISPATCH_LINEAR_MAX: value };
      const run = runBench(reportPath, env);
      expect(run.status, run.stderr).toBe(0);
      return readJson(reportPath);
    };
    const moduleHash = (report: unknown): string => {
      const module = isRecord(report) && Array.isArray(report.cases) && isRecord(report.cases[0]) ? report.cases[0].module : undefined;
      if (!isRecord(module) || typeof module.sha256 !== 'string') throw new Error('missing module hash');
      return module.sha256;
    };
    // scripts/ci/lib/performance-budget.mjs:34-38,51-58 compares `params` minus `k` and four fields of `environment`: nothing else.
    const comparable = (report: unknown): string => {
      if (!isRecord(report) || !isRecord(report.params)) throw new Error('missing params');
      const rest = { ...report.params };
      delete rest.k;
      return JSON.stringify(rest);
    };
    const echoed = (report: unknown): unknown => (isRecord(report) ? report.config : undefined);
    const always = written('0');
    const never = written('Infinity');
    const unset = written(undefined);
    expect(echoed(always)).toEqual({ dispatchLinearMax: '0' });
    expect(echoed(never)).toEqual({ dispatchLinearMax: 'Infinity' });
    expect(echoed(unset)).toBeUndefined();
    // Ten providers are under the default threshold: 'Infinity' is the module of an unset run, '0' writes the table.
    expect(moduleHash(never)).toBe(moduleHash(unset));
    expect(moduleHash(always)).not.toBe(moduleHash(never));
    expect(moduleHash(always)).not.toBe(moduleHash(unset));
    expect(comparable(always)).toBe(comparable(unset));
    expect(comparable(never)).toBe(comparable(unset));
    for (const bad of ['abc', '-1', '1.5']) {
      const run = runBench(path.join(dir, `bad-${bad}.json`), { ...tinyBench, NEOSYRINGE_BENCH_DISPATCH_LINEAR_MAX: bad });
      expect(run.status, bad).not.toBe(0);
      expect(run.stderr, bad).toContain('NEOSYRINGE_BENCH_DISPATCH_LINEAR_MAX');
    }
  }, 180_000);

  it('size-only reports module.min without timing and keeps params', () => {
    const dir = tempDir();
    const sizeOnlyPath = path.join(dir, 'size-only.json');
    const sizeOnly = runBench(sizeOnlyPath, { ...tinyBench, NEOSYRINGE_BENCH_SIZE_ONLY: '1' });
    expect(sizeOnly.status, sizeOnly.stderr).toBe(0);
    const report = readJson(sizeOnlyPath);
    if (!isRecord(report) || !Array.isArray(report.cases) || !isRecord(report.cases[0])) throw new Error('missing case');
    const first = report.cases[0];
    const sizeOnlyModule = isRecord(first.module) ? first.module : undefined;
    expect(typeof sizeOnlyModule?.min).toBe('number');
    expect(sizeOnlyModule?.min).toBeGreaterThan(0);
    expect(first.error).toBeUndefined();
    // No timing: no metric, no build time.
    expect(first.metrics).toBeUndefined();
    expect(first.buildMs).toBeUndefined();
    expect(isRecord(report.params) ? Object.keys(report.params).sort() : undefined).toEqual([
      'buildGroups', 'caseOrder', 'k', 'modes', 'multiResolveCount', 'processes', 'profiles', 'resolveBatches',
      'resolveCount', 'sampleMinimumNs', 'samples', 'shapes', 'sizes',
    ]);
    // The same bytes as the timed run.
    const fullPath = path.join(dir, 'full.json');
    const full = runBench(fullPath, tinyBench);
    expect(full.status, full.stderr).toBe(0);
    const timed = readJson(fullPath);
    const timedModule = isRecord(timed) && Array.isArray(timed.cases) && isRecord(timed.cases[0]) ? timed.cases[0].module : undefined;
    expect(isRecord(timedModule) ? timedModule.min : undefined).toBe(sizeOnlyModule?.min);
  }, 180_000);

  it('the heap skip drops heapAfterGc only when asked and keeps the report params', () => {
    const dir = tempDir();
    const measured = (name: string, env: Record<string, string>): RuntimeReport => {
      const reportPath = path.join(dir, `${name}.json`);
      const run = runBench(reportPath, { ...tinyBench, ...env });
      expect(run.status, run.stderr).toBe(0);
      const report = readJson(reportPath);
      if (!isRuntimeReport(report)) throw new Error('invalid runtime report');
      return report;
    };
    const skipped = measured('skipped', { NEOSYRINGE_BENCH_SKIP_HEAP: '1' });
    const read = measured('read', {});
    expect(metricRows(skipped, 'heapAfterGc')).toBeUndefined();
    expect(metricRows(skipped, 'create'), 'the timed worker still ran').toHaveLength(1);
    expect(metricRows(read, 'heapAfterGc')).toHaveLength(1);
    // `k` is what each run calibrated.
    expect({ ...skipped.params, k: undefined }).toEqual({ ...read.params, k: undefined });
  }, 180_000);

  it('compile failure is reported', () => {
    const dir = tempDir();
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, { NEOSYRINGE_BENCH_BROKEN: '1' });
    expect(run.status).toBe(1);
    const report = readJson(reportPath);
    expect(typeof caseField(report, 'error')).toBe('string');
    expect(String(caseField(report, 'error')).length).toBeGreaterThan(0);
  }, 180_000);

  it('case order alternates by process', () => {
    const dir = tempDir();
    const reportPath = path.join(dir, 'runtime-report.json');
    // Only the order is asserted: the smallest sample counts, and no heap worker ('report environment' runs it).
    const run = runBench(reportPath, {
      ...tinyBench,
      NEOSYRINGE_BENCH_PROCESSES: '5',
      NEOSYRINGE_BENCH_SHAPES: 'flat,chain',
      NEOSYRINGE_BENCH_SKIP_HEAP: '1',
    });
    expect(run.status).toBe(0);
    expect(scheduleKeys(readJson(reportPath))).toEqual([
      '0:flat', '0:chain',
      '1:chain', '1:flat',
      '2:flat', '2:chain',
      '3:chain', '3:flat',
      '4:flat', '4:chain',
    ]);
  }, 180_000);

  it('a fixed k records a short sample', async () => {
    const clock = burnHarness(1000);
    const result = await measureCase({
      now: clock.now,
      gc: () => {},
      minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
      samples: 2,
      batches: 2,
      count: 10,
      fixedK: fixedBatchK(10),
      createHarness: clock.createHarness,
    });
    if (!isTimed(result)) throw new Error('missing metrics');
    expect(result.k.create).toBe(10);
    expect(result.k['warm-resolve']).toBe(10);
    expect(result.metrics.create.samples).toHaveLength(2);
    expect(result.metrics.create.shortSamples).toBe(2);
    expect(result.metrics['warm-resolve'].samples).toHaveLength(2);
    expect(result.metrics['warm-resolve'].shortSamples).toBe(2);
  });

  it('gc runs after prepare and before the timer', async () => {
    const events: string[] = [];
    let virtualMs = 0;
    const now = () => virtualMs;
    const op = (name: string): BatchOp => ({
      prepare() {
        events.push(`${name}:prepare`);
      },
      time(_state, k) {
        events.push(`${name}:time`);
        virtualMs += 0.01;
        return Array.from({ length: k }, () => ({ ok: true }));
      },
      check() {
        events.push(`${name}:check`);
      },
      release() {
        events.push(`${name}:release`);
      },
    });
    await measureCase({
      now,
      gc: () => {
        events.push('gc');
      },
      minimumNs: 0,
      samples: 1,
      batches: 1,
      count: 1,
      fixedK: fixedBatchK(1),
      createHarness: () => ({
        shape: 'flat',
        size: 2,
        scopeDisposeCounts: () => [1],
        resolve: (index) => ({ value: index }),
        heapAfterGc: () => 1,
        batches: {
          create: op('create'),
          createScope: op('createScope'),
          initialize: op('initialize'),
          destroy: op('destroy'),
          'cold-resolve': op('cold-resolve'),
        },
      }),
    });
    const start = events.indexOf('create:prepare');
    expect(events.slice(start, start + 5)).toEqual([
      'create:prepare',
      'gc',
      'create:time',
      'create:check',
      'create:release',
    ]);
  });

  it('a measurement worker without k is refused', () => {
    const env = { ...process.env };
    delete env.NEOSYRINGE_BENCH_BATCH_K;
    delete env.NEOSYRINGE_BENCH_CALIBRATE;
    const run = spawnSync(process.execPath, [worker, path.join(root, 'package.json')], {
      encoding: 'utf8',
      cwd: root,
      env,
    });
    expect(run.status).not.toBe(0);
    expect(`${run.stdout}\n${run.stderr}`).toContain('missing batch k');
  });

  it('prescribed k is stable across a snap boundary', async () => {
    const input = {
      minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
      samples: 1,
      batches: 1,
      count: 1,
    };
    const slow = burnHarness(2100);
    const fast = burnHarness(1900);
    const aloneSlow = await calibrateCase({ ...input, now: slow.now, createHarness: slow.createHarness });
    const aloneFast = await calibrateCase({ ...input, now: fast.now, createHarness: fast.createHarness });
    expect(aloneSlow.k.create).toBe(1000);
    expect(aloneFast.k.create).toBe(10_000);
    expect(aloneSlow.k['warm-resolve']).toBe(1000);
    expect(aloneFast.k['warm-resolve']).toBe(10_000);
    const prescribed = fixedBatchK(10_000);
    const lockedSlow = await calibrateCase({
      ...input,
      now: slow.now,
      createHarness: slow.createHarness,
      fixedK: prescribed,
    });
    const lockedFast = await calibrateCase({
      ...input,
      now: fast.now,
      createHarness: fast.createHarness,
      fixedK: prescribed,
    });
    expect(lockedSlow.k).toEqual(lockedFast.k);
    expect(lockedSlow.k.create).toBe(10_000);
    expect(lockedFast.k['warm-resolve']).toBe(10_000);
  });

  it('a locked k whose probe covers the minimum once is kept', async () => {
    for (const nsPerOp of [1900, 1000]) {
      const clock = burnHarness(nsPerOp);
      const input = {
        now: clock.now,
        minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
        samples: 1,
        batches: 1,
        count: 1,
        fixedK: fixedBatchK(1000),
        createHarness: clock.createHarness,
      };
      const found = await calibrateCase(input);
      expect(found.k).toEqual(fixedBatchK(1000));
      const fresh = burnHarness(nsPerOp);
      const result = await measureCase({ ...input, now: fresh.now, createHarness: fresh.createHarness });
      if (!isTimed(result)) throw new Error('missing metrics');
      expect(result.k).toEqual(fixedBatchK(1000));
      expect(result.metrics.create.shortSamples).toBe(0);
      expect(result.metrics['warm-resolve'].shortSamples).toBe(0);
    }
  });

  it('a prescribed k that is too small is refused', async () => {
    const clock = burnHarness(900);
    const pending = calibrateCase({
      now: clock.now,
      minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
      samples: 1,
      batches: 1,
      count: 1,
      fixedK: fixedBatchK(1000),
      createHarness: clock.createHarness,
    });
    await expect(pending).rejects.toThrow('batch k exceeded');
  });

  it('K_FROM keeps params.k', async () => {
    const dir = tempDir();
    const firstPath = path.join(dir, 'a.json');
    const firstClock = burnHarness(2100);
    const options = { minimumNs: SAMPLE_MINIMUM_FLOOR_NS, samples: 7, batches: 7, count: 100 };
    const first = await calibrateCase({ ...options, now: firstClock.now, createHarness: firstClock.createHarness });
    const prescribed = Object.fromEntries(Object.entries(first.k).map(([name, k]) => [name, k * 10]));
    writeFileSync(firstPath, JSON.stringify({ params: { k: { 'flat|full|open|10': prescribed } } }));
    const fixedK = readBatchK(firstPath)?.['flat|full|open|10'];
    expect(fixedK).toEqual(prescribed);
    // A faster second process must retain the file's exact k, independently of host load.
    const nextClock = burnHarness(1000);
    const calibration = await calibrateCase({ ...options, now: nextClock.now, createHarness: nextClock.createHarness, fixedK });
    expect(calibration.k).toEqual(prescribed);
    const clock = burnHarness(1000);
    const measured = await measureCase({ ...options, now: clock.now, createHarness: clock.createHarness, fixedK });
    if (!isTimed(measured)) throw new Error('missing metrics');
    expect(measured.k).toEqual(prescribed);
    for (const name of batchKNames) expect(measured.metrics[name]?.shortSamples, name).toBe(0);
  });

  it('K_FROM rejects a k that cannot reach the minimum', () => {
    const dir = tempDir();
    const source = path.join(dir, 'k.json');
    const reportPath = path.join(dir, 'out.json');
    writeFileSync(source, `${JSON.stringify({ params: { k: { 'flat|full|open|10': fixedBatchK(1) } } })}\n`);
    const run = runBench(reportPath, { ...tinyBench, NEOSYRINGE_BENCH_K_FROM: source });
    expect(run.status).toBe(1);
    expect(String(caseField(readJson(reportPath), 'error'))).toContain('batch k exceeded');
  }, 180_000);

  it('K_FROM missing case is an error', () => {
    const dir = tempDir();
    const source = path.join(dir, 'k.json');
    const reportPath = path.join(dir, 'out.json');
    writeFileSync(source, `${JSON.stringify({ params: { k: {} } })}\n`);
    const run = runBench(reportPath, { ...tinyBench, NEOSYRINGE_BENCH_K_FROM: source });
    expect(run.status).toBe(1);
    expect(String(caseField(readJson(reportPath), 'error'))).toContain('missing batch k');
  }, 180_000);

  // Warmup rule: at least 2 batches, a summed time() duration of 100 x SAMPLE_MINIMUM_FLOOR_NS (100 ms),
  // and 20000 calls (discarded x k; discarded x count for warm-resolve), within a bound of 200 batches.
  // The tests below that carry no calls minimum of their own run at WARM_K, where two batches meet it.
  it('a batch metric discards slow warmup batches until the target and keeps 7', async () => {
    const clock = warmupClock();
    const { op, state } = warmupOp(clock, (call) => (call <= 5 ? 20 : call));
    const result = await measureCreate(clock, op, { k: WARM_K });
    expect(state.calls).toBe(12);
    expect(result.metrics.create.samples).toEqual([6, 7, 8, 9, 10, 11, 12].map((ms) => (ms * 1e6) / WARM_K));
  });

  it('warm-resolve at a fixed count discards by time and calibration keeps two batches', () => {
    // One batch is WARM_K resolves: the clock moves once per batch and state.calls counts batches.
    const fixedClock = warmupClock();
    const fixed = warmResolve(fixedClock, (call) => (call <= 5 ? 20 : call), undefined, WARM_K);
    const measured = runWarmResolve(fixedClock, fixed.resolve, WARM_K);
    expect(fixed.state.calls).toBe(12);
    expect(measured.samples).toEqual([6, 7, 8, 9, 10, 11, 12].map((ms) => (ms * 1e6) / WARM_K));
    expect(measured.count).toBe(WARM_K);
    // Without a fixed count the search path keeps its two warmup batches.
    const searchClock = warmupClock();
    const searched = warmResolve(searchClock, () => 20);
    const found = runWarmResolve(searchClock, searched.resolve);
    expect(searched.state.calls).toBe(9);
    expect(found.samples).toHaveLength(7);
    // A short warmup batch still grows the count and restarts the attempt.
    const growClock = warmupClock();
    const grown = warmResolve(growClock, () => 0.1);
    expect(runWarmResolve(growClock, grown.resolve).count).toBe(100);
  });

  it('warmup discards two batches when the target is met in one or minimumNs is 0, more otherwise', async () => {
    const metTarget = warmupClock();
    const one = warmupOp(metTarget, () => 100);
    await measureCreate(metTarget, one.op, { k: WARM_K });
    expect(one.state.calls).toBe(2 + 7);
    // minimumNs 0 at a small k: the calls minimum is not applied either.
    const noMinimum = warmupClock();
    const zero = warmupOp(noMinimum, () => 1);
    await measureCreate(noMinimum, zero.op, { minimumNs: 0 });
    expect(zero.state.calls).toBe(2 + 7);
    const slow = warmupClock();
    const more = warmupOp(slow, () => 30);
    await measureCreate(slow, more.op, { k: WARM_K });
    expect(more.state.calls).toBe(4 + 7);
  });

  it('a target reached exactly at a batch end stops warmup there', async () => {
    const exact = warmupClock();
    const atEnd = warmupOp(exact, () => 25);
    await measureCreate(exact, atEnd.op, { k: WARM_K });
    expect(atEnd.state.calls).toBe(4 + 7);
    const under = warmupClock();
    const justUnder = warmupOp(under, (call) => (call === 1 ? 24 : 25));
    await measureCreate(under, justUnder.op, { k: WARM_K });
    expect(justUnder.state.calls).toBe(5 + 7);
    const exactWarm = warmupClock();
    const warm = warmResolve(exactWarm, () => 25, undefined, WARM_K);
    runWarmResolve(exactWarm, warm.resolve, WARM_K);
    expect(warm.state.calls).toBe(4 + 7);
  });

  it('warmup stops at 200 batches and keeps the samples', async () => {
    const idle = warmupClock();
    const never = warmupOp(idle, () => 0);
    const result = await measureCreate(idle, never.op, { k: WARM_K });
    expect(never.state.calls).toBe(200 + 7);
    expect(result.metrics.create.samples).toHaveLength(7);
    const atMinimum = warmupClock();
    const each = warmupOp(atMinimum, () => 1);
    await measureCreate(atMinimum, each.op, { k: WARM_K });
    expect(each.state.calls).toBe(100 + 7);
    const warmClock = warmupClock();
    const warm = warmResolve(warmClock, () => 0, undefined, WARM_K);
    const measured = runWarmResolve(warmClock, warm.resolve, WARM_K);
    expect(warm.state.calls).toBe(200 + 7);
    expect(measured.samples).toHaveLength(7);
  });

  it('prepare, check and release time does not count toward warmup', async () => {
    const clock = warmupClock();
    const { op, state } = warmupOp(clock, () => 1, {
      prepare() { clock.advance(500); },
      check() { clock.advance(500); },
      release() { clock.advance(500); },
    });
    await measureCreate(clock, op, { gc: () => clock.advance(500), k: WARM_K });
    expect(state.calls).toBe(100 + 7);
  });

  it('a wrong instance in a warmup batch after the second is refused', async () => {
    const clock = warmupClock();
    const bad = warmupOp(clock, () => 1, {
      check(item) {
        if (typeof item !== 'object' || item === null || !('ok' in item) || item.ok !== true) {
          throw new Error('bad batch object');
        }
      },
    });
    const flawed: BatchOp = {
      ...bad.op,
      time(state, k) {
        const items = bad.op.time(state, k);
        if (bad.state.calls !== 3) return items;
        return Array.from({ length: k }, () => ({ ok: false }));
      },
    };
    await expect(measureCreate(clock, flawed)).rejects.toThrow('bad batch object');
    expect(bad.state.calls).toBe(3);
    const warmClock = warmupClock();
    const warm = warmResolve(warmClock, () => 1, 3);
    expect(() => runWarmResolve(warmClock, warm.resolve, 1)).toThrow('incorrect resolution');
    expect(warm.state.calls).toBe(3);
  });

  // The k=1 original of the test below, moved to WARM_K. The new one sits beside it, at a k under the minimum.
  it('two cases measured in a row do not share warmup state', async () => {
    const run = async (cost: (call: number) => number) => {
      const clock = warmupClock();
      const { op, state } = warmupOp(clock, cost);
      await measureCreate(clock, op, { k: WARM_K });
      return state.calls;
    };
    expect(await run(() => 100)).toBe(2 + 7);
    expect(await run(() => 30)).toBe(4 + 7);
    expect(await run(() => 100)).toBe(2 + 7);
    const first = warmupClock();
    const a = warmResolve(first, () => 30, undefined, WARM_K);
    runWarmResolve(first, a.resolve, WARM_K);
    const second = warmupClock();
    const b = warmResolve(second, () => 30, undefined, WARM_K);
    runWarmResolve(second, b.resolve, WARM_K);
    expect(a.state.calls).toBe(4 + 7);
    expect(b.state.calls).toBe(4 + 7);
  });

  // A1: 20 batches of 1000 are 20000 calls, whatever the time rule says.
  it('warmup discards until 20000 calls are done at k=1000', async () => {
    const clock = warmupClock();
    const { op, state } = warmupOp(clock, () => 100);
    const result = await measureCreate(clock, op, { k: 1000 });
    expect(state.calls).toBe(20 + 7);
    expect(result.metrics.create.samples).toHaveLength(7);
  });

  // A2: the minimum is reached at discarded x k >= 20000.
  it('warmup calls minimum is met at k=10000 and not at k=9999', async () => {
    const calls = async (k: number) => {
      const clock = warmupClock();
      const { op, state } = warmupOp(clock, () => 100);
      await measureCreate(clock, op, { k });
      return state.calls;
    };
    expect(await calls(10_000)).toBe(2 + 7);
    expect(await calls(9999)).toBe(3 + 7);
    expect(await calls(20_000)).toBe(2 + 7);
  });

  // A3: the time target is met at batch 34. The batches 40 to 199 are slow (tier-up), later ones are not.
  it('a slow batch metric keeps no sample before the calls minimum or the bound', async () => {
    const cost = (call: number) => (call < 40 ? 3 : call < 200 ? 9 : 3);
    const run = async (k: number) => {
      const clock = warmupClock();
      const { op, state } = warmupOp(clock, cost);
      const result = await measureCreate(clock, op, { k });
      return { calls: state.calls, samples: result.metrics.create.samples };
    };
    const at100 = await run(100);
    expect(at100.calls).toBe(200 + 7);
    expect(at100.samples).toEqual(Array.from({ length: 7 }, () => 3e6 / 100));
    // k=101: 199 x 101 = 20099 calls, 198 x 101 = 19998 are not enough.
    const at101 = await run(101);
    expect(at101.calls).toBe(199 + 7);
    expect(at101.samples).toEqual(Array.from({ length: 7 }, () => 3e6 / 101));
    // k=99 cannot reach 20000 calls in 200 batches: the bound stops it, without an error.
    const at99 = await run(99);
    expect(at99.calls).toBe(200 + 7);
    expect(at99.samples).toEqual(Array.from({ length: 7 }, () => 3e6 / 99));
  });

  // A5: red on the base only for the first assertion: at 1 ms per batch the base stops at 100 batches.
  it('warmup at k=1 stops at the bound and minimumNs 0 keeps two batches at any k', async () => {
    const clock = warmupClock();
    const { op, state } = warmupOp(clock, () => 1);
    const result = await measureCreate(clock, op, { k: 1 });
    expect(state.calls).toBe(200 + 7);
    expect(result.metrics.create.samples).toHaveLength(7);
    for (const k of [1, 100, WARM_K]) {
      const noMinimum = warmupClock();
      const zero = warmupOp(noMinimum, () => 1);
      await measureCreate(noMinimum, zero.op, { minimumNs: 0, k });
      expect(zero.state.calls).toBe(2 + 7);
    }
  });

  // A6: the same rule with count, one clock move per batch of count resolves.
  it('warm-resolve at a fixed count discards by calls and the search path keeps two batches', () => {
    const batches = (count: number, cost: (batch: number) => number) => {
      const clock = warmupClock();
      const warm = warmResolve(clock, cost, undefined, count);
      const measured = runWarmResolve(clock, warm.resolve, count);
      return { calls: warm.state.calls, measured };
    };
    expect(batches(1000, () => 100).calls).toBe(20 + 7);
    expect(batches(WARM_K, () => 100).calls).toBe(2 + 7);
    expect(batches(101, () => 3).calls).toBe(199 + 7);
    const at99 = batches(99, () => 3);
    expect(at99.calls).toBe(200 + 7);
    expect(at99.measured.samples).toHaveLength(7);
    // The search path keeps two warmup batches whatever the count.
    const searchClock = warmupClock();
    const searched = warmResolve(searchClock, () => 100);
    runWarmResolve(searchClock, searched.resolve);
    expect(searched.state.calls).toBe(2 + 7);
  });

  // A7: 1 ms per batch. The base stops after 107 batches, the wrong batch 150 is past it.
  it('a wrong instance after the old warmup and samples is refused', async () => {
    const clock = warmupClock();
    const bad = warmupOp(clock, () => 1, {
      check(item) {
        if (typeof item !== 'object' || item === null || !('ok' in item) || item.ok !== true) {
          throw new Error('bad batch object');
        }
      },
    });
    const flawed: BatchOp = {
      ...bad.op,
      time(state, k) {
        const items = bad.op.time(state, k);
        if (bad.state.calls !== 150) return items;
        return Array.from({ length: k }, () => ({ ok: false }));
      },
    };
    await expect(measureCreate(clock, flawed, { k: 100 })).rejects.toThrow('bad batch object');
    expect(bad.state.calls).toBe(150);
    const warmClock = warmupClock();
    const warm = warmResolve(warmClock, () => 1, 150, 100);
    expect(() => runWarmResolve(warmClock, warm.resolve, 100)).toThrow('incorrect resolution');
    expect(warm.state.calls).toBe(150);
  });

  // A8: back to back cases at k=1000 each follow their own time and calls, in either order.
  it('two cases in a row do not share warmup state', async () => {
    const run = async (cost: (call: number) => number) => {
      const clock = warmupClock();
      const { op, state } = warmupOp(clock, cost);
      await measureCreate(clock, op, { k: 1000 });
      return state.calls;
    };
    expect(await run(() => 100)).toBe(20 + 7);
    expect(await run(() => 1)).toBe(100 + 7);
    expect(await run(() => 100)).toBe(20 + 7);
    const batches = (cost: (batch: number) => number) => {
      const clock = warmupClock();
      const warm = warmResolve(clock, cost, undefined, 1000);
      runWarmResolve(clock, warm.resolve, 1000);
      return warm.state.calls;
    };
    expect(batches(() => 100)).toBe(20 + 7);
    expect(batches(() => 1)).toBe(100 + 7);
    expect(batches(() => 100)).toBe(20 + 7);
  });

  it('every measure.mjs line cited in runtime-cost.md points at the code it names', () => {
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/runtime-cost.md'), 'utf8');
    const lines = readFileSync(path.join(root, 'tests/bench/lib/measure.mjs'), 'utf8').split('\n');
    // cited range -> what its first and last line must hold
    const named: Record<string, [RegExp, RegExp]> = {
      '5-7': [/Calibration \(calibrateCase\)/, /one probe under the minimum/],
      '16-17': [/SAMPLE_MINIMUM_TICKS/, /SAMPLE_MINIMUM_FLOOR_NS/],
      '19-30': [/WARMUP_BATCHES = 2/, /^}/],
      '26-30': [/function warmupSettled/, /^}/],
      '59-75': [/function timerResolutionNs/, /return best \* 1e6/],
      '78-82': [/function sampleMinimumNs/, /Math\.max\(SAMPLE_MINIMUM_FLOOR_NS/],
      '85-94': [/function nextK/, /return Math\.min\(snapped, BATCH_CAP\)/],
      '97-100': [/function fits/, /^}/],
      '99': [/slack \? minimumNs \* 2 : minimumNs/, /slack \? minimumNs \* 2 : minimumNs/],
      '102-104': [/function assertCovers/, /^}/],
      '106-108': [/function perOpNs/, /^}/],
      '133': [/incorrect resolution/, /incorrect resolution/],
      '136-139': [/if \(lockCount\)/, /return \{/],
      '147-161': [/fixedCount !== undefined/, /return \{ metric: 'warm-resolve'/],
      '163-179': [/for \(let attempt/, /used = grown/],
      '184-187': [/function verifyScopeRelease/, /^\s*}/],
      '211-214': [/async function takeBatch/, /const started = now\(\)/],
      '212-220': [/const state = typeof op\.prepare/, /return elapsedNs/],
      '218': [/await op\.check/, /await op\.check/],
      '223-238': [/async function measureFixed/, /^}/],
      '234-235': [/shortSamples \+= 1/, /samples\.push\(elapsed \/ k\)/],
      '240-245': [/async function searchK/, /^\s*}/],
      '240-250': [/async function searchK/, /nextK\(k, elapsed/],
    };
    const cited = [...new Set([...doc.matchAll(/measure\.mjs:(\d+(?:-\d+)?)/g)].map((match) => match[1] ?? ''))];
    expect(cited.length).toBeGreaterThan(0);
    const wrong: string[] = [];
    for (const ref of cited) {
      const patterns = named[ref];
      const [from, to = from] = ref.split('-').map(Number);
      if (!patterns || from === undefined) {
        wrong.push(`${ref}: not a known citation`);
        continue;
      }
      if (!patterns[0].test(lines[from - 1] ?? '') || !patterns[1].test(lines[(to ?? from) - 1] ?? '')) {
        wrong.push(`${ref}: ${lines[from - 1]?.trim()} ... ${lines[(to ?? from) - 1]?.trim()}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

// The heap pass: its own worker per case, a fixed number of operations that no clock drives, then the heap reads.
const HEAP_ORDER = ['cold-resolve', 'create', 'createScope', 'initialize', 'destroy'] as const;
const heapK = { create: 2, createScope: 3, initialize: 4, destroy: 5, 'cold-resolve': 6, 'warm-resolve': 7 };

// The shape of a heap pass result, spelled here so the file typechecks on the base too.
interface HeapResult {
  scopeCounts: number[];
  parentCounts: number[];
  k: Record<string, number>;
  metrics: { heapAfterGc: { unit: string; samples: number[] } };
}

// The pass option goes through a variable: the base type of MeasureInput does not name it.
const heapPass = { pass: 'heap' } as const;

interface Tally {
  resolves: number;
  timeCalls: { name: string; k: number }[];
  heapReads: number;
  first?: { resolves: number; timeCalls: { name: string; k: number }[] };
}

interface CountingOptions {
  readonly advance?: (ms: number) => void;
  readonly resolveMs?: number;
  readonly createMs?: number;
  readonly withHeap?: boolean;
}

function countingHarness(tally: Tally, options: CountingOptions = {}): BenchHarness {
  const op = (name: string, ms: number): BatchOp => ({
    time(_state, k) {
      tally.timeCalls.push({ name, k });
      options.advance?.(ms);
      return Array.from({ length: k }, () => ({ ok: true }));
    },
    check() {},
  });
  const harness: BenchHarness = {
    shape: 'flat',
    size: 4,
    scopeDisposeCounts: () => [1],
    resolve(index) {
      tally.resolves += 1;
      options.advance?.(options.resolveMs ?? 0);
      return { value: index };
    },
    batches: {
      create: op('create', options.createMs ?? 0),
      createScope: op('createScope', 0),
      initialize: op('initialize', 0),
      destroy: op('destroy', 0),
      'cold-resolve': op('cold-resolve', 0),
    },
  };
  if (options.withHeap === false) return harness;
  return {
    ...harness,
    heapAfterGc() {
      tally.heapReads += 1;
      tally.first ??= { resolves: tally.resolves, timeCalls: [...tally.timeCalls] };
      return tally.heapReads;
    },
  };
}

function newTally(): Tally {
  return { resolves: 0, timeCalls: [], heapReads: 0 };
}

function expectedHeapCalls() {
  return HEAP_ORDER.flatMap((name) => Array.from({ length: 30 }, () => ({ name, k: heapK[name] })));
}

async function heapRun(tally: Tally, input: { samples?: number; count?: number; now?: () => number; options?: CountingOptions; fixedK?: Record<string, number> }) {
  const result = await measureCase({
    ...heapPass,
    now: input.now,
    gc: () => {},
    minimumNs: SAMPLE_MINIMUM_FLOOR_NS,
    samples: input.samples ?? 2,
    batches: 7,
    count: input.count ?? 3,
    fixedK: input.fixedK ?? heapK,
    createHarness: () => countingHarness(tally, input.options),
  });
  return result as HeapResult;
}

interface WorkerLine {
  flags?: unknown;
  count?: number;
  k?: Record<string, number>;
  metrics?: Record<string, { unit: string; samples: number[] }>;
}

function runPass(file: string, pass: string | undefined, k: Record<string, number>, flags: string[] = ['--expose-gc']): WorkerLine {
  const env: Record<string, string | undefined> = {
    ...process.env,
    NEOSYRINGE_BENCH_BATCH_K: JSON.stringify(k),
    NEOSYRINGE_BENCH_SAMPLES: '7',
    NEOSYRINGE_BENCH_RESOLVE_BATCHES: '1',
    NEOSYRINGE_BENCH_MINIMUM_NS: '1',
    NEOSYRINGE_BENCH_PASS: pass,
  };
  if (pass === undefined) delete env.NEOSYRINGE_BENCH_PASS;
  delete env.NEOSYRINGE_BENCH_CALIBRATE;
  const run = spawnSync(process.execPath, [...flags, worker, file], { encoding: 'utf8', cwd: root, env });
  expect(run.stderr).toBe('');
  expect(run.status).toBe(0);
  const line = run.stdout.trim().split('\n').findLast((item) => item.startsWith('{'));
  if (!line) throw new Error('worker returned no report');
  return JSON.parse(line) as WorkerLine;
}

// A module the real worker loads. The counter module reports how many operations ran before the read.
function benchModule(dir: string, name: string, kind: 'leak' | 'clean' | 'counter'): string {
  const file = path.join(dir, `${name}.mjs`);
  const op = (extra: string) => `{ time(_s, k) { ${extra} return Array.from({ length: k }, () => ({ ok: true })); }, check() {} }`;
  writeFileSync(file, `
const kind = ${JSON.stringify(kind)};
const kept = [];
let ops = 0;
export function createHarness() {
  return {
    shape: 'flat',
    size: 4,
    scopeDisposeCounts: () => [1],
    resolve(index) {
      ops += 1;
      if (kind === 'leak') kept.push(Array.from({ length: 128 }, () => index));
      return { value: index };
    },
    batches: {
      create: ${op('ops += k;')},
      createScope: ${op('ops += k;')},
      initialize: ${op('ops += k;')},
      destroy: ${op('ops += k;')},
      'cold-resolve': ${op('ops += k;')},
    },
    heapAfterGc() {
      if (kind === 'counter') return ops;
      globalThis.gc();
      return process.memoryUsage().heapUsed;
    },
  };
}
`);
  return file;
}

function heapMedians(file: string, k: Record<string, number>, flags?: string[]): number[] {
  const medians: number[] = [];
  for (let index = 0; index < 5; index += 1) {
    const out = runPass(file, 'heap', k, flags);
    expect(Object.keys(out.metrics ?? {})).toEqual(['heapAfterGc']);
    const samples = out.metrics?.heapAfterGc?.samples ?? [];
    expect(samples).toHaveLength(7);
    medians.push(summarize(samples).median);
  }
  return medians;
}

describe('runtime bench heap pass', () => {
  it('the heap pass runs 30 warm-resolve rounds then 30 batches per op before the first sample', async () => {
    const tally = newTally();
    // count 3 is not the shared k of warm-resolve (7): the rounds follow k.
    const result = await heapRun(tally, { samples: 2, count: 3 });
    expect(tally.first?.resolves).toBe(30 * heapK['warm-resolve']);
    expect(tally.first?.timeCalls).toEqual(expectedHeapCalls());
    expect(tally.resolves).toBe(30 * heapK['warm-resolve']);
    expect(tally.timeCalls).toHaveLength(150);
    expect(tally.heapReads).toBe(2);
    expect(result.k).toEqual(heapK);
  });

  it('the heap pass runs the same operations under two clocks and never calls now', async () => {
    const counts: { resolves: number | undefined; calls: unknown; now: number }[] = [];
    // One clock lets the time warmup stop after 2 batches, the other after 200.
    for (const createMs of [500, 0.01]) {
      const tally = newTally();
      let nowCalls = 0;
      let ms = 0;
      await heapRun(tally, {
        now: () => { nowCalls += 1; return ms; },
        options: { advance: (delta) => { ms += delta; }, resolveMs: 0.5, createMs },
      });
      counts.push({ resolves: tally.first?.resolves, calls: tally.first?.timeCalls, now: nowCalls });
    }
    expect(counts[0]?.now).toBe(0);
    expect(counts[1]?.now).toBe(0);
    expect(counts[0]?.resolves).toBe(30 * heapK['warm-resolve']);
    expect(counts[0]).toEqual(counts[1]);
    expect(counts[0]?.calls).toEqual(expectedHeapCalls());
  });

  it('the heap pass returns the heap result shape with 1 and 7 samples', async () => {
    for (const samples of [1, 7]) {
      const tally = newTally();
      const result = await heapRun(tally, { samples });
      expect(result).toEqual({
        scopeCounts: [1],
        parentCounts: [],
        k: heapK,
        metrics: { heapAfterGc: { unit: 'bytes', samples: Array.from({ length: samples }, (_, index) => index + 1) } },
      });
    }
  });

  it('the heap pass refuses a harness without heapAfterGc', async () => {
    const tally = newTally();
    await expect(heapRun(tally, { options: { withHeap: false } })).rejects.toThrow('missing heapAfterGc');
    expect(tally.resolves).toBe(0);
    expect(tally.timeCalls).toEqual([]);
  });

  it('the heap pass refuses a missing fixedK', async () => {
    const missing = newTally();
    await expect(measureCase({
      ...heapPass,
      gc: () => {},
      samples: 2,
      count: 3,
      createHarness: () => countingHarness(missing),
    })).rejects.toThrow('positive sizes required');
    expect(missing.resolves).toBe(0);
    expect(missing.timeCalls).toEqual([]);
    const partial = newTally();
    const { destroy: _destroy, ...withoutDestroy } = heapK;
    await expect(heapRun(partial, { fixedK: withoutDestroy })).rejects.toThrow('positive sizes required');
    expect(partial.resolves).toBe(0);
    expect(partial.timeCalls).toEqual([]);
  });

  it('the timed pass has no heapAfterGc', async () => {
    for (const pass of [undefined, 'time'] as const) {
      const tally = newTally();
      const result = await measureCase({
        ...(pass === undefined ? {} : { pass } as Record<string, unknown>),
        gc: () => {},
        minimumNs: 0,
        samples: 7,
        batches: 7,
        count: 3,
        fixedK: heapK,
        createHarness: () => countingHarness(tally),
      });
      if (!isTimed(result)) throw new Error('missing metrics');
      expect(Object.keys(result.metrics).sort()).toEqual(['cold-resolve', 'create', 'createScope', 'destroy', 'initialize', 'warm-resolve']);
      expect(result.k).toEqual(heapK);
      expect(result.metrics.create.samples).toHaveLength(7);
      expect(tally.heapReads).toBe(0);
    }
  });

  it('a leaking operation fails the heap budget and the same module without it passes', () => {
    const dir = tempDir();
    // 30 * 200 resolve() calls keep 6000 arrays of about 1 KB each: about 6 MB over a heap near 5 MB.
    const k = { create: 10, createScope: 10, initialize: 10, destroy: 10, 'cold-resolve': 10, 'warm-resolve': 200 };
    const leak = benchModule(dir, 'leak', 'leak');
    const clean = benchModule(dir, 'clean', 'clean');
    const row = { metric: 'heapAfterGc', profile: 'full', size: 4 };
    const base = distribution(heapMedians(clean, k));
    const leaking = distribution(heapMedians(leak, k));
    const verdict = compareBudget(base, leaking, row);
    expect(verdict.verdict).toBe('fail');
    expect(verdict.ratio).toBeGreaterThan(1.1);
    const same = compareBudget(base, distribution(heapMedians(clean, k)), row);
    expect(same.verdict).toBe('pass');
  }, 120_000);

  it('the report holds heapAfterGc from a heap worker and the doc states the count', () => {
    const dir = tempDir();
    // The counter module returns how many operations ran before the read.
    const counter = benchModule(dir, 'counter', 'counter');
    const heap = runPass(counter, 'heap', heapK);
    const perOp = Object.values({ ...heapK, 'warm-resolve': 0 }).reduce((sum, value) => sum + 30 * value, 0);
    const expected = 30 * heapK['warm-resolve'] + perOp;
    expect(heap.metrics?.heapAfterGc).toEqual({ unit: 'bytes', samples: Array.from({ length: 7 }, () => expected) });
    expect(Object.keys(heap.metrics ?? {})).toEqual(['heapAfterGc']);
    expect(heap.k).toEqual(heapK);
    const timed = runPass(counter, undefined, heapK);
    expect(Object.keys(timed.metrics ?? {})).toContain('import');
    expect(Object.keys(timed.metrics ?? {})).not.toContain('heapAfterGc');
    expect(timed.k).toEqual(heapK);
    // The real bench: one timed worker then one heap worker per process, and the report merges the heap metric.
    const preload = path.join(dir, 'preload.mjs');
    const log = path.join(dir, 'workers.log');
    writeFileSync(preload, `
import { appendFileSync } from 'node:fs';
if (process.argv[1]?.endsWith('runtime-worker.mjs')) {
  const calibrate = process.env.NEOSYRINGE_BENCH_CALIBRATE === '1';
  appendFileSync(process.env.WORKER_LOG, \`\${calibrate ? 'calibrate' : (process.env.NEOSYRINGE_BENCH_PASS ?? 'time')}\\n\`);
}
`);
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, {
      NODE_OPTIONS: `--import ${pathToFileURL(preload).href}`,
      WORKER_LOG: log,
    });
    expect(run.status).toBe(0);
    expect(readFileSync(log, 'utf8').trim().split('\n')).toEqual([
      'calibrate',
      ...Array.from({ length: 5 }, () => ['time', 'heap']).flat(),
    ]);
    const report = readJson(reportPath);
    expect(metricField(report, 'heapAfterGc', 'unit')).toBe('bytes');
    const rows = metricRows(report, 'heapAfterGc');
    expect(rows).toHaveLength(5);
    for (const row of rows ?? []) expect(row).toHaveLength(7);
    expect(metricField(report, 'heapAfterGc', 'shortSamples')).toBeUndefined();
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/runtime-cost.md'), 'utf8');
    expect(doc).toContain('HEAP_BATCHES = 30');
    expect(doc).toContain('cold-resolve, create, createScope, initialize, destroy');
    expect(doc).toContain('en dernier, dans son propre processus');
  }, 240_000);

  it('a heap worker that reports another k than the timed worker fails the case with heap pass k mismatch', () => {
    const dir = tempDir();
    // The real heap worker runs, then its report is rewritten on the way out: create is one more than the timed k.
    const preload = path.join(dir, 'tamper.mjs');
    writeFileSync(preload, `
if (process.argv[1]?.endsWith('runtime-worker.mjs') && process.env.NEOSYRINGE_BENCH_PASS === 'heap') {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    const text = String(chunk);
    if (!text.startsWith('{')) return write(chunk, ...rest);
    const line = JSON.parse(text);
    line.k.create += 1;
    return write(\`\${JSON.stringify(line)}\\n\`, ...rest);
  };
}
`);
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, { ...tinyBench, NODE_OPTIONS: `--import ${pathToFileURL(preload).href}` });
    expect(run.status).toBe(1);
    expect(caseField(readJson(reportPath), 'error')).toBe('heap pass k mismatch');
  }, 180_000);

  it('the heap worker starts with --expose-gc and --no-flush-bytecode, the timed and calibration workers with --expose-gc only', () => {
    const dir = tempDir();
    const preload = path.join(dir, 'argv.mjs');
    const log = path.join(dir, 'argv.log');
    writeFileSync(preload, `
import { appendFileSync } from 'node:fs';
if (process.argv[1]?.endsWith('runtime-worker.mjs')) {
  const calibrate = process.env.NEOSYRINGE_BENCH_CALIBRATE === '1';
  const pass = calibrate ? 'calibrate' : (process.env.NEOSYRINGE_BENCH_PASS ?? 'time');
  appendFileSync(process.env.WORKER_LOG, \`\${JSON.stringify({ pass, execArgv: process.execArgv })}\\n\`);
}
`);
    const run = runBench(path.join(dir, 'runtime-report.json'), {
      ...tinyBench,
      NODE_OPTIONS: `--import ${pathToFileURL(preload).href}`,
      WORKER_LOG: log,
    });
    expect(run.status).toBe(0);
    const rows = readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as unknown);
    expect(rows).toEqual([
      { pass: 'calibrate', execArgv: ['--expose-gc'] },
      { pass: 'time', execArgv: ['--expose-gc'] },
      { pass: 'heap', execArgv: ['--expose-gc', '--no-flush-bytecode'] },
    ]);
  }, 180_000);

  it("environment.heapFlags is the flags the heap worker printed and environment.flags stays the timed worker's", () => {
    const dir = tempDir();
    // The real heap worker runs, then the flags of its report are rewritten on the way out.
    const preload = path.join(dir, 'flags.mjs');
    writeFileSync(preload, `
if (process.argv[1]?.endsWith('runtime-worker.mjs') && process.env.NEOSYRINGE_BENCH_PASS === 'heap') {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    const text = String(chunk);
    if (!text.startsWith('{')) return write(chunk, ...rest);
    const line = JSON.parse(text);
    line.flags = ['--expose-gc', '--rewritten-by-the-test'];
    return write(\`\${JSON.stringify(line)}\\n\`, ...rest);
  };
}
`);
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, { ...tinyBench, NODE_OPTIONS: `--import ${pathToFileURL(preload).href}` });
    expect(run.status).toBe(0);
    const report = readJson(reportPath);
    if (!isRecord(report) || !isRecord(report.environment)) throw new Error('invalid runtime report');
    expect(report.environment.heapFlags).toBe('["--expose-gc","--rewritten-by-the-test"]');
    expect(report.environment.flags).toBe('["--expose-gc"]');
    // The calibrate-only report is its own literal: it never had heapFlags. The "every case failed" side is asserted in the refuses-the-heap-flag test.
    const calibrated = path.join(dir, 'calibrate-report.json');
    const only = runBench(calibrated, { ...tinyBench, NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
    expect(only.status).toBe(0);
    const calibrateReport = readJson(calibrated);
    if (!isRecord(calibrateReport) || !isRecord(calibrateReport.environment)) throw new Error('invalid runtime report');
    expect(calibrateReport.environment.flags).toBe('["--expose-gc"]');
    expect('heapFlags' in calibrateReport.environment).toBe(false);
  }, 180_000);

  it('a leaking operation still fails the heap budget with the heap flags of the report', () => {
    const dir = tempDir();
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, tinyBench);
    expect(run.status).toBe(0);
    const report = readJson(reportPath);
    if (!isRecord(report) || !isRecord(report.environment) || typeof report.environment.heapFlags !== 'string') {
      throw new Error('missing environment.heapFlags');
    }
    const flags: unknown = JSON.parse(report.environment.heapFlags);
    if (!isStringArray(flags)) throw new Error('invalid environment.heapFlags');
    const k = { create: 10, createScope: 10, initialize: 10, destroy: 10, 'cold-resolve': 10, 'warm-resolve': 200 };
    const leak = benchModule(dir, 'leak', 'leak');
    const clean = benchModule(dir, 'clean', 'clean');
    const row = { metric: 'heapAfterGc', profile: 'full', size: 4 };
    const base = distribution(heapMedians(clean, k, flags));
    const verdict = compareBudget(base, distribution(heapMedians(leak, k, flags)), row);
    expect(verdict.verdict).toBe('fail');
    expect(verdict.ratio).toBeGreaterThan(1.1);
    expect(compareBudget(base, distribution(heapMedians(clean, k, flags)), row).verdict).toBe('pass');
  }, 240_000);

  it('a Node that refuses the heap flag fails the case with its exit code and message', () => {
    const dir = tempDir();
    // Active only for the heap pass whose execArgv holds the flag: the message and the exit code of a Node that refuses it.
    const refuse = path.join(dir, 'refuse.mjs');
    writeFileSync(refuse, `
import { writeSync } from 'node:fs';
if (
  process.argv[1]?.endsWith('runtime-worker.mjs')
  && process.env.NEOSYRINGE_BENCH_PASS === 'heap'
  && process.execArgv.includes('--no-flush-bytecode')
) {
  writeSync(2, 'node: bad option: --no-flush-bytecode\\n');
  process.exit(9);
}
`);
    const reportPath = path.join(dir, 'runtime-report.json');
    const run = runBench(reportPath, { ...tinyBench, NODE_OPTIONS: `--import ${pathToFileURL(refuse).href}` });
    expect(run.status).toBe(1);
    const report = readJson(reportPath);
    expect(caseField(report, 'error')).toBe('heap worker exited 9: node: bad option: --no-flush-bytecode');
    expect(caseField(report, 'metrics')).toBeUndefined();
    // No heap worker succeeded: the report has no heapFlags, not a constant.
    expect(isRecord(report) && isRecord(report.environment) && 'heapFlags' in report.environment).toBe(false);
    // The same message names the other passes.
    for (const name of ['time', 'calibration']) {
      const preload = path.join(dir, `exit-${name}.mjs`);
      writeFileSync(preload, `
import { writeSync } from 'node:fs';
const calibrate = process.env.NEOSYRINGE_BENCH_CALIBRATE === '1';
const pass = calibrate ? 'calibration' : (process.env.NEOSYRINGE_BENCH_PASS ?? 'time');
if (process.argv[1]?.endsWith('runtime-worker.mjs') && pass === ${JSON.stringify(name)}) {
  writeSync(2, 'refused\\n');
  process.exit(7);
}
`);
      const failed = path.join(dir, `${name}.json`);
      const other = runBench(failed, { ...tinyBench, NODE_OPTIONS: `--import ${pathToFileURL(preload).href}` });
      expect(other.status).toBe(1);
      expect(caseField(readJson(failed), 'error')).toBe(`${name} worker exited 7: refused`);
      const failedReport = readJson(failed);
      expect(isRecord(failedReport) && isRecord(failedReport.environment) && 'heapFlags' in failedReport.environment).toBe(false);
    }
  }, 240_000);

  it('the doc says the heap is read with bytecode flushing off and why', () => {
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/runtime-cost.md'), 'utf8');
    expect(doc).toContain('--expose-gc --no-flush-bytecode');
    expect(doc).toContain('un seul côté');
    expect(doc).toContain('environment.heapFlags');
  });
});
