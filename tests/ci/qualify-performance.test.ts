import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { receiptOf, runGroups } from '../../scripts/ci/lib/performance-groups.mjs';
import type {
  BuildIdentity,
  GroupsResult,
  MeasureDone,
  MeasureStep,
  PerformanceGroup,
  PerformancePlan,
} from '../../scripts/ci/lib/performance-groups.mjs';

// The runner spawns 60-minute measures. Here only that measure process is a collaborator: the loop, the budget
// script and the checks of the plan run for real, on tiny git roots and small real reports.
vi.setConfig({ testTimeout: 60_000 });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SUMMARY = 'performance-groups.txt';
const METRICS = ['import', 'create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve', 'heapAfterGc', 'build'];
const FLAT = [100, 100, 100, 100, 100];
const NOISY = [80, 90, 100, 110, 120];

// No declaration file for these two modules: they are loaded by a computed specifier and typed here.
interface Provenance {
  buildIdentity(directory: string): BuildIdentity;
  sha256(bytes: Buffer | string): string;
}
interface PlanModule {
  readPerformancePlan(file: string): PerformancePlan;
}
let provenance: Provenance;
let planModule: PlanModule;

beforeAll(async () => {
  const load = (file: string): Promise<unknown> => import(/* @vite-ignore */ pathToFileURL(path.join(root, file)).href);
  provenance = (await load('tests/bench/lib/provenance.mjs')) as Provenance;
  planModule = (await load('scripts/ci/lib/performance-plan.mjs')) as PlanModule;
});

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

/** A clean git root with the two things `buildIdentity` reads, all committed. */
function makeRepo(dir: string, marker: string): string {
  mkdirSync(path.join(dir, 'packages/core/dist'), { recursive: true });
  writeFileSync(path.join(dir, 'pnpm-lock.yaml'), `lock ${marker}\n`);
  writeFileSync(path.join(dir, 'packages/core/dist/index.js'), `export const marker = '${marker}';\n`);
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', marker);
  return git(dir, 'rev-parse', 'HEAD');
}

interface Fixture {
  readonly plan: PerformancePlan;
  readonly candidateRoot: string;
  readonly baselinesDir: string;
  readonly outDir: string;
  readonly baseRoot: string;
  readonly base: BuildIdentity;
  readonly current: BuildIdentity;
}

/** One baseline at `baselinesDir/<sha>`, one candidate, and a plan of one small group per id. */
function fixture(ids: readonly string[]): Fixture {
  const work = mkdtempSync(path.join(tmpdir(), 'qualify-performance-'));
  scratch.push(work);
  const candidateRoot = path.join(work, 'candidate');
  makeRepo(candidateRoot, 'candidate');
  const staging = path.join(work, 'staging');
  const sha = makeRepo(staging, 'baseline');
  const baselinesDir = path.join(work, 'baselines');
  mkdirSync(baselinesDir);
  const baseRoot = path.join(baselinesDir, sha);
  renameSync(staging, baseRoot);
  const groups: PerformanceGroup[] = ids.map(id => ({
    id,
    baselineSha: sha,
    sizes: [10],
    shapes: ['flat'],
    profiles: ['full'],
    modes: ['open'],
  }));
  return {
    plan: { schemaVersion: 1, processes: 5, samples: 7, groups },
    candidateRoot,
    baselinesDir,
    outDir: path.join(work, 'out'),
    baseRoot,
    base: provenance.buildIdentity(baseRoot),
    current: provenance.buildIdentity(candidateRoot),
  };
}

function processes(medians: readonly number[]): unknown {
  const sorted = [...medians].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return {
    unit: 'ns/op',
    processes: medians.map(value => Array.from({ length: 7 }, () => value)),
    processMedians: medians,
    median,
    mad: 0,
  };
}

const keyOf = (group: PerformanceGroup): string => `flat|full|open|${group.sizes[0]}`;

function kTable(group: PerformanceGroup): Record<string, Record<string, number>> {
  return { [keyOf(group)]: Object.fromEntries(METRICS.map(name => [name, 3])) };
}

function measuredReport(
  plan: PerformancePlan,
  group: PerformanceGroup,
  identity: BuildIdentity,
  k: unknown,
  medians: Readonly<Record<string, readonly number[]>>,
  caseError: string | undefined,
): unknown {
  const cell = { shape: 'flat', profile: 'full', mode: 'open', size: group.sizes[0] };
  return {
    environment: {
      node: 'v22.0.0',
      typescript: '5.9.3',
      sha: identity.sourceSha,
      dirty: false,
      cpu: 'test-cpu',
      cores: 4,
      memory: 1000,
      os: 'test',
      flags: '["--expose-gc"]',
      timerResolutionNs: 50_000,
    },
    provenance: { compiler: identity, harnessSha256: 'c'.repeat(64) },
    params: {
      sizes: group.sizes,
      shapes: group.shapes,
      profiles: group.profiles,
      modes: group.modes,
      processes: plan.processes,
      samples: plan.samples,
      buildGroups: `${plan.processes}x${plan.samples}; all sizes`,
      k,
    },
    cases: [
      caseError
        ? { ...cell, error: caseError }
        : {
            ...cell,
            checksum: 1,
            module: { raw: 1, min: 1, gzip: 1, sha256: 'd'.repeat(64) },
            metrics: Object.fromEntries(METRICS.map(name => [name, processes(medians[name] ?? FLAT)])),
          },
    ],
  };
}

/** What the measure double does for one step. A step the script does not name exits 0 with a clean report. */
interface Behaviour {
  readonly status?: number;
  readonly write?: boolean;
  readonly error?: string;
  readonly medians?: Readonly<Record<string, readonly number[]>>;
  readonly caseError?: string;
  /** Runs after the report is written. */
  readonly after?: () => void;
}
type Script = (group: string, name: string) => Behaviour;

function measureDouble(fx: Fixture, script: Script): (step: MeasureStep) => MeasureDone {
  return (step) => {
    const behaviour = script(step.group.id, step.name);
    if (behaviour.error) return { status: null, error: behaviour.error };
    if (behaviour.write !== false) {
      const calibration = step.name.endsWith('calibration');
      const kFile = step.extra['NEOSYRINGE_BENCH_K_FROM'];
      const k = kFile ? (JSON.parse(readFileSync(kFile, 'utf8')) as { params: { k: unknown } }).params.k : kTable(step.group);
      const report = calibration
        ? { params: { processes: fx.plan.processes, samples: fx.plan.samples, k } }
        : measuredReport(fx.plan, step.group, provenance.buildIdentity(step.root), k, behaviour.medians ?? {}, behaviour.caseError);
      writeFileSync(step.report, JSON.stringify(report));
    }
    behaviour.after?.();
    return { status: behaviour.status ?? 0 };
  };
}

function run(fx: Fixture, script: Script = () => ({})): GroupsResult {
  return runGroups({
    plan: fx.plan,
    candidateRoot: fx.candidateRoot,
    baselinesDir: fx.baselinesDir,
    outDir: fx.outDir,
    measure: measureDouble(fx, script),
  });
}

const regression = { ...Object.fromEntries(METRICS.map(name => [name, FLAT])), create: [200, 200, 200, 200, 200] };
const noisy = Object.fromEntries(METRICS.map(name => [name, NOISY]));

describe('qualify-performance runs every group', () => {
  it('first group fails the budget and the three groups are measured', () => {
    const fx = fixture(['first', 'second', 'third']);
    const result = run(fx, (group, name) => (group === 'first' && name === 'candidate' ? { medians: regression } : {}));
    expect(result.lines).toEqual([
      'performance group first: fail',
      'performance group second: pass',
      'performance group third: pass',
    ]);
    expect(result.verdict).toBe('fail');
    expect(result.exitCode).toBe(1);
    expect(result.lines.filter(line => /^verdict\s/.test(line))).toEqual([]);
    for (const id of ['first', 'second', 'third']) {
      expect(existsSync(path.join(fx.outDir, id, 'budget.log')), `${id}: budget.log`).toBe(true);
      expect(existsSync(path.join(fx.outDir, id, 'candidate.json')), `${id}: candidate.json`).toBe(true);
    }
    expect(existsSync(path.join(fx.outDir, 'qualification.json'))).toBe(false);
    expect(receiptOf(result, { sourceSha: fx.current.sourceSha, artifactSet: 'set', planSha256: 'plan' })).toBeNull();
  });

  it('measure exit 1 with an error case still writes budget.log', () => {
    const fx = fixture(['only']);
    const result = run(fx, (_group, name) => (name === 'candidate' ? { status: 1, caseError: 'Error: batch k exceeded' } : {}));
    const log = path.join(fx.outDir, 'only', 'budget.log');
    expect(existsSync(log)).toBe(true);
    expect(readFileSync(log, 'utf8')).toContain('verdict fail');
    expect(result.lines).toEqual(['performance group only: fail: candidate: exit 1']);
    expect(result.verdict).toBe('fail');
  });

  it('missing calibration report makes the group error and the next runs', () => {
    const fx = fixture(['broken', 'next']);
    const result = run(fx, (group, name) => (group === 'broken' && name === 'candidate-calibration' ? { status: 1, write: false } : {}));
    expect(result.lines).toEqual([
      'performance group broken: error: candidate-calibration: no report',
      'performance group next: pass',
    ]);
    expect(result.verdict).toBe('fail');
    expect(existsSync(path.join(fx.outDir, 'next', 'candidate.json'))).toBe(true);
    expect(existsSync(path.join(fx.outDir, 'broken', 'candidate.json'))).toBe(false);
  });

  it('all groups pass gives verdict pass and the receipt fields', () => {
    const fx = fixture(['one', 'two']);
    const result = run(fx);
    expect(result.lines).toEqual(['performance group one: pass', 'performance group two: pass']);
    expect(result.verdict).toBe('pass');
    expect(result.exitCode).toBe(0);
    const sha = (id: string, name: string): string => provenance.sha256(readFileSync(path.join(fx.outDir, id, `${name}.json`)));
    const receipt = receiptOf(result, { sourceSha: fx.current.sourceSha, artifactSet: 'set', planSha256: 'plan' });
    expect(receipt).toStrictEqual({
      schemaVersion: 1,
      sourceSha: fx.current.sourceSha,
      artifactSet: 'set',
      planSha256: 'plan',
      groups: ['one', 'two'].map(id => ({
        id,
        baseline: fx.base,
        candidate: fx.current,
        baselineReportSha256: sha(id, 'baseline'),
        candidateReportSha256: sha(id, 'candidate'),
        verdict: 'pass',
      })),
      verdict: 'pass',
    });
  });

  it('zero group is refused as before', () => {
    const fx = fixture(['unused']);
    const file = path.join(path.dirname(fx.outDir), 'plan.json');
    writeFileSync(file, JSON.stringify({ ...fx.plan, groups: [] }));
    expect(() => planModule.readPerformancePlan(file)).toThrow('performance plan has no groups');
  });

  it('summary file holds the printed lines', () => {
    const fx = fixture(['bad', 'good']);
    const result = run(fx, (group, name) => (group === 'bad' && name === 'candidate' ? { medians: regression } : {}));
    const summary = path.join(fx.outDir, SUMMARY);
    expect(existsSync(summary)).toBe(true);
    expect(readFileSync(summary, 'utf8')).toBe(`${['performance group bad: fail', 'performance group good: pass'].join('\n')}\n`);
    expect(result.lines).toEqual(['performance group bad: fail', 'performance group good: pass']);
  });

  it('build changed refuses the whole run', () => {
    const fx = fixture(['one', 'two']);
    const change = (): void => writeFileSync(path.join(fx.candidateRoot, 'packages/core/dist/index.js'), 'export const marker = "changed";\n');
    expect(() => run(fx, (group, name) => (group === 'two' && name === 'candidate' ? { after: change } : {})))
      .toThrow('build changed during performance qualification');
    expect(existsSync(path.join(fx.outDir, SUMMARY))).toBe(false);
  });

  it('wrong baseline sha refuses the whole run', () => {
    const fx = fixture(['one', 'two']);
    const wrong = 'b'.repeat(40);
    makeRepo(path.join(fx.baselinesDir, wrong), 'elsewhere');
    const groups = [fx.plan.groups[0] as PerformanceGroup, { ...(fx.plan.groups[1] as PerformanceGroup), baselineSha: wrong }];
    const bad: Fixture = { ...fx, plan: { ...fx.plan, groups } };
    expect(() => run(bad)).toThrow('baseline revision mismatch');
    expect(existsSync(path.join(fx.outDir, SUMMARY))).toBe(false);
  });

  it('inconclusive budget gives group inconclusive', () => {
    const fx = fixture(['calm']);
    const result = run(fx, (_group, name) => (name === 'baseline' || name === 'candidate' ? { medians: noisy } : {}));
    expect(result.lines).toEqual(['performance group calm: inconclusive']);
    expect(result.verdict).toBe('fail');
    expect(result.exitCode).toBe(1);
    expect(readFileSync(path.join(fx.outDir, 'calm', 'budget.log'), 'utf8')).toContain('verdict inconclusive');
  });

  it('measure exit 1 with clean report is not pass', () => {
    const fx = fixture(['clean']);
    const result = run(fx, (_group, name) => (name === 'candidate' ? { status: 1 } : {}));
    expect(result.lines).toEqual(['performance group clean: error: candidate: exit 1']);
    expect(result.verdict).toBe('fail');
    expect(result.exitCode).toBe(1);
  });

  it('guide states per-group verdicts and keeps record row', () => {
    const guide = readFileSync(path.join(root, 'contributing/release/qualification.md'), 'utf8');
    expect(guide.split('\n')[240]).toBe(
      '| `bench-budget` | `scripts/ci/qualify-performance.mjs` stops at the first group that is not a pass. The groups of sizes 1000 and 5000 were not measured. | Not measured, never read as passed. Tooling defect #244. |',
    );
    expect(guide).toContain('`scripts/ci/qualify-performance.mjs` measures every group of the plan');
    expect(guide).toContain('`pass`, `fail`, `inconclusive` or `error`');
    expect(guide).toContain(`\`${SUMMARY}\``);
  });
});
