// #636: the gate takes 14 builds a group, not 7, with a gc() before each. Only the `build` metric moves.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bench = path.join(root, 'tests/bench/runtime-cost.mjs');
const METRICS = ['import', 'create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve', 'heapAfterGc', 'build'];

interface Group {
  readonly id: string;
  readonly baselineSha: string;
  readonly sizes: readonly number[];
  readonly shapes: readonly string[];
  readonly profiles: readonly string[];
  readonly modes: readonly string[];
}
interface Plan {
  readonly schemaVersion: number;
  readonly processes: number;
  readonly samples: number;
  readonly buildSamples?: number;
  readonly groups: readonly Group[];
}
interface PlanModule {
  readPerformancePlan(file: string): Plan;
  groupEnvironment(plan: Plan, group: Group): Record<string, string>;
  assertMeasuredGroup(report: unknown, plan: Plan, group: Group, identity: unknown): void;
}
interface Report {
  readonly params: { readonly samples: number; readonly buildGroups: string };
  readonly cases?: ReadonlyArray<{ readonly metrics: Record<string, { readonly processes: number[][] }> }>;
}

let planModule: PlanModule;
beforeAll(async () => {
  planModule = (await import(/* @vite-ignore */ pathToFileURL(path.join(root, 'scripts/ci/lib/performance-plan.mjs')).href)) as PlanModule;
});

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-build-samples-'));
  scratch.push(dir);
  return dir;
}

/** One `flat minimal open` case of size 1, one process, one sample. No inherited bench variable. */
function runBench(env: Record<string, string>, nodeArgs: readonly string[] = []) {
  const report = path.join(tempDir(), 'report.json');
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEOSYRINGE_BENCH_')));
  const child = spawn(process.execPath, [...nodeArgs, bench], {
    stdio: ['ignore', 'ignore', 'pipe'],
    cwd: root,
    env: {
      ...inherited,
      NEOSYRINGE_BENCH_SIZES: '1',
      NEOSYRINGE_BENCH_SHAPES: 'flat',
      NEOSYRINGE_BENCH_PROFILES: 'minimal',
      NEOSYRINGE_BENCH_MODES: 'open',
      NEOSYRINGE_BENCH_PROCESSES: '1',
      NEOSYRINGE_BENCH_SAMPLES: '1',
      NEOSYRINGE_BENCH_RESOLVE_BATCHES: '1',
      NEOSYRINGE_BENCH_RESOLVE_COUNT: '100',
      NEOSYRINGE_BENCH_REPORT: report,
      ...env,
    },
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
  const read = (): Report => JSON.parse(readFileSync(report, 'utf8')) as Report;
  return new Promise<{ status: number | null; stderr: string; read: () => Report }>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stderr, read }));
  });
}

const calibrate = { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' };

const group: Group = { id: 'g', baselineSha: 'c'.repeat(40), sizes: [10], shapes: ['flat'], profiles: ['full'], modes: ['open'] };
const plan: Plan = { schemaVersion: 1, processes: 5, samples: 7, groups: [group] };
const identity = { sourceSha: 'c'.repeat(40), dirty: false, coreDistSha256: 'a'.repeat(64), lockfileSha256: 'b'.repeat(64) };

/** A measured report of `group`: `build` rows of `build` samples, every other metric of `others`. */
function measured(buildGroups: string, build: number, others = 7): unknown {
  return {
    environment: { sha: identity.sourceSha, dirty: false },
    provenance: { compiler: identity, harnessSha256: 'd'.repeat(64) },
    params: { processes: 5, samples: 7, buildGroups },
    cases: [{
      shape: 'flat', profile: 'full', mode: 'open', size: 10, checksum: 1, module: { sha256: 'e'.repeat(64) },
      metrics: Object.fromEntries(METRICS.map((name) => [name, {
        processes: Array.from({ length: 5 }, () => Array.from({ length: name === 'build' ? build : others }, () => 100)),
      }])),
    }],
  };
}

function writePlan(extra: Record<string, unknown>): string {
  const file = path.join(tempDir(), 'plan.json');
  writeFileSync(file, JSON.stringify({ ...plan, ...extra }));
  return file;
}

const readJson = (file: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(root, file), 'utf8')) as Record<string, unknown>;

describe('build samples of the bench (#636)', () => {
  it('build count moves build only', async () => {
    const { status, stderr, read } = await runBench({ NEOSYRINGE_BENCH_BUILD_SAMPLES: '3', NEOSYRINGE_BENCH_SKIP_HEAP: '1' });
    expect(status, stderr).toBe(0);
    const report = read();
    const metrics = report.cases?.[0]?.metrics ?? {};
    expect(metrics['build']?.processes.map((row) => row.length)).toEqual([3]);
    for (const name of ['create', 'destroy', 'warm-resolve']) {
      expect(metrics[name]?.processes.map((row) => row.length), name).toEqual([1]);
    }
    expect(report.params.samples).toBe(1);
    expect(report.params.buildGroups).toBe('5x3; size>=1000 is 1x3');
  }, 180_000);

  // The runs of one test go at the same time: one after the other they pass the default timeout on a loaded machine.
  it('buildGroups carries the count', async () => {
    const groupsOf = async (env: Record<string, string>): Promise<string> => {
      const { status, stderr, read } = await runBench({ ...calibrate, ...env });
      expect(status, stderr).toBe(0);
      expect(read().params.samples).toBe(1);
      return read().params.buildGroups;
    };
    await expect(Promise.all([
      groupsOf({ NEOSYRINGE_BENCH_BUILD_PROCESSES: '1', NEOSYRINGE_BENCH_BUILD_SAMPLES: '2' }),
      groupsOf({ NEOSYRINGE_BENCH_BUILD_SAMPLES: '2' }),
      groupsOf({}),
    ])).resolves.toEqual(['1x2; all sizes', '5x2; size>=1000 is 1x2', '5x7; size>=1000 is 1x7']);
  });

  it('gc before the clock', async () => {
    const dir = tempDir();
    const log = path.join(dir, 'events.log');
    const preload = path.join(dir, 'events.mjs');
    // In the bench process only: each gc(), and each performance.now() that runtime-cost.mjs itself calls.
    writeFileSync(preload, `
import { writeFileSync } from 'node:fs';
if (process.argv[1]?.endsWith('runtime-cost.mjs')) {
  const events = [];
  const gc = globalThis.gc;
  globalThis.gc = () => { events.push('gc'); gc(); };
  const now = performance.now.bind(performance);
  performance.now = () => {
    if (new Error().stack.split('\\n')[2]?.includes('runtime-cost.mjs')) events.push('clock');
    return now();
  };
  process.on('exit', () => writeFileSync(${JSON.stringify(log)}, events.join(' ')));
}
`);
    const { status, stderr } = await runBench({ ...calibrate, NEOSYRINGE_BENCH_BUILD_SAMPLES: '3' }, ['--expose-gc', '--import', pathToFileURL(preload).href]);
    expect(status, stderr).toBe(0);
    expect(readFileSync(log, 'utf8')).toBe(Array.from({ length: 3 }, () => 'gc clock clock').join(' '));
  });

  it('bad count refused', async () => {
    await Promise.all(['0', '1.5', 'text'].map(async (bad) => {
      const { status, stderr } = await runBench({ ...calibrate, NEOSYRINGE_BENCH_BUILD_SAMPLES: bad });
      expect(stderr, bad).toContain('NEOSYRINGE_BENCH_BUILD_SAMPLES requires integers >= 1');
      expect(status, bad).toBe(1);
    }));
  });

  it('plan buildSamples bounds', () => {
    for (const good of [7, 14]) expect(planModule.readPerformancePlan(writePlan({ buildSamples: good })).buildSamples).toBe(good);
    expect(planModule.readPerformancePlan(writePlan({})).buildSamples).toBeUndefined();
    for (const bad of [6, 0, 7.5, '14', null]) {
      expect(() => planModule.readPerformancePlan(writePlan({ buildSamples: bad })), JSON.stringify(bad)).toThrow('invalid performance buildSamples');
    }
  });

  it('groupEnvironment and buildSamples', () => {
    const today = {
      NEOSYRINGE_BENCH_SIZES: '10',
      NEOSYRINGE_BENCH_SHAPES: 'flat',
      NEOSYRINGE_BENCH_PROFILES: 'full',
      NEOSYRINGE_BENCH_MODES: 'open',
      NEOSYRINGE_BENCH_PROCESSES: '5',
      NEOSYRINGE_BENCH_BUILD_PROCESSES: '5',
      NEOSYRINGE_BENCH_SAMPLES: '7',
    };
    expect(planModule.groupEnvironment({ ...plan, buildSamples: 14 }, group)).toStrictEqual({ ...today, NEOSYRINGE_BENCH_BUILD_SAMPLES: '14' });
    expect(planModule.groupEnvironment(plan, group)).toStrictEqual(today);
    for (const file of ['scripts/ci/performance-plan.json', 'scripts/ci/weekly-matrix-plan.json']) {
      expect(readJson(file), file).not.toHaveProperty('buildSamples');
    }
  });

  it('measured group build samples', () => {
    const wanted: Plan = { ...plan, buildSamples: 14 };
    const check = (report: unknown, of: Plan = wanted) => () => planModule.assertMeasuredGroup(report, of, group, identity);
    expect(check(measured('5x14; all sizes', 14))).not.toThrow();
    expect(check(measured('5x14; all sizes', 15))).not.toThrow();
    expect(check(measured('5x14; all sizes', 13))).toThrow('invalid samples: build');
    expect(check(measured('5x14; all sizes', 7))).toThrow('invalid samples: build');
    expect(check(measured('5x14; all sizes', 14, 6))).toThrow('invalid samples: create');
    expect(check(measured('5x7; all sizes', 14))).toThrow('performance sampling mismatch');
    expect(check(measured('5x7; all sizes', 7), plan)).not.toThrow();
  });

  it('gate plan has 14', () => {
    expect(readJson('scripts/ci/release-gate-plan.json')).toStrictEqual({
      schemaVersion: 1,
      processes: 5,
      samples: 7,
      buildSamples: 14,
      gating: ['build', 'cold-resolve', 'warm-resolve', 'destroy'],
      remeasure: 3,
      groups: [{
        id: 'release-gate',
        baselineSha: 'ba192b457f0efa13149cc7f64a647c7d9b5c86b3',
        sizes: [10, 100],
        shapes: ['flat', 'chain', 'parent'],
        profiles: ['full', 'minimal'],
        modes: ['open'],
      }],
    });
  });

  it('runtime-cost.md states it', () => {
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/runtime-cost.md'), 'utf8');
    const line = doc.split('\n').find((text) => text.startsWith('- `build` :')) ?? '';
    for (const text of [
      'NEOSYRINGE_BENCH_BUILD_SAMPLES', 'buildSamples', '14', 'gc()',
      'ramassage complet toutes les 4 à 6 compilations', 's\'il commence pendant elle',
      '`flat full 100`', 'deux régimes', '10 %', '12 paires sur 272', 'attente artificielle', '5 fois',
    ]) {
      expect(line, text).toContain(text);
    }
    const variables = doc.slice(doc.indexOf('Variables, avec leur défaut'), doc.indexOf('\n## Horloge\n'));
    expect(variables).toContain('- `NEOSYRINGE_BENCH_BUILD_SAMPLES` — ');
  });

  it('RELEASE.md states it', () => {
    const doc = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const from = doc.indexOf('Avant de fusionner, le mainteneur lance la barrière');
    const section = doc.slice(from, doc.indexOf('Fusionner la pull request de release est une action', from));
    for (const text of ['`pnpm release:gate`', '14 compilations', 'calculé', '216 s', '79 s', '9 min', '45 min', '70 min']) {
      expect(section, text).toContain(text);
    }
  });
});
