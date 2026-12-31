import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { receiptOf, runGroups } from '../../scripts/ci/lib/performance-groups.mjs';
import type {
  BuildIdentity,
  GroupRecord,
  GroupsResult,
  MeasureDone,
  MeasureStep,
  PerformanceGroup,
  PerformancePlan,
} from '../../scripts/ci/lib/performance-groups.mjs';

// The release gate is a short plan read through `--gate`. The loop, the budget script and the plan checks run for
// real, on tiny git roots and small real reports. Only the long measure process is a collaborator.
vi.setConfig({ testTimeout: 60_000 });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const budgetCli = path.join(root, 'scripts/ci/performance-budget.mjs');
const gatePlanFile = path.join(root, 'scripts/ci/release-gate-plan.json');
const BASELINE_SHA = 'ba192b457f0efa13149cc7f64a647c7d9b5c86b3';
const METRICS = ['import', 'create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve', 'heapAfterGc', 'build'];
const GATING = ['build', 'cold-resolve', 'warm-resolve', 'destroy'];
const HEADER = 'shape\tprofile\tmode\tsize\tmetric\tbaseline\tcandidate\tratio\tnoise\tverdict';
const FLAT = [100, 100, 100, 100, 100];
const NOISY = [80, 90, 100, 110, 120];

/** The plan as the runner reads it: `gating` is the plan-level list of the metrics that move the verdict. */
type GatePlan = PerformancePlan & { readonly gating?: readonly string[]; readonly remeasure?: number; readonly buildSamples?: number };
const buildSamplesOf = (plan: GatePlan): number => plan.buildSamples ?? plan.samples;

// No declaration file for these modules: they are loaded by a computed specifier and typed here.
interface Provenance {
  buildIdentity(directory: string): BuildIdentity;
  sha256(data: Buffer | string): string;
}
interface PlanModule {
  readPerformancePlan(file: string): GatePlan;
  planFileOf?(argv: readonly string[], base: string): string;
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

function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** The shape of the gate plan, without `gating`: the plan of a run that is not a gate. */
const PLAN_WITHOUT_GATING: GatePlan = {
  schemaVersion: 1,
  processes: 5,
  samples: 7,
  groups: [{
    id: 'release-gate',
    baselineSha: BASELINE_SHA,
    sizes: [10, 100],
    shapes: ['flat', 'chain', 'parent'],
    profiles: ['full', 'minimal'],
    modes: ['open'],
  }],
};

function readGatePlan(): GatePlan {
  expect(existsSync(gatePlanFile), 'scripts/ci/release-gate-plan.json exists').toBe(true);
  return planModule.readPerformancePlan(gatePlanFile);
}

// ---------------------------------------------------------------------------------------------------------------
// The budget script, on two tiny reports.
// ---------------------------------------------------------------------------------------------------------------

interface BudgetCase {
  readonly shape?: string;
  readonly profile?: string;
  readonly size?: number;
  readonly error?: string;
  readonly metrics?: Readonly<Record<string, readonly number[]>>;
}

function metricOf(medians: readonly number[], samples = 7): unknown {
  const sorted = [...medians].sort((a, b) => a - b);
  return {
    unit: 'ns/op',
    processes: medians.map(value => Array.from({ length: samples }, () => value)),
    processMedians: [...medians],
    median: sorted[Math.floor(sorted.length / 2)] ?? 0,
    mad: 0,
  };
}

function budgetReport(cases: readonly BudgetCase[]): unknown {
  return {
    environment: {
      node: 'v22.0.0', typescript: '5.9.3', sha: 'a'.repeat(40), dirty: false, cpu: 'test-cpu', cores: 4,
      memory: 1000, os: 'test', flags: '["--expose-gc"]', timerResolutionNs: 50_000,
    },
    params: { sizes: [10], shapes: ['flat'], profiles: ['full'], modes: ['open'], processes: 5, samples: 7 },
    cases: cases.map(item => ({
      shape: item.shape ?? 'flat',
      profile: item.profile ?? 'full',
      mode: 'open',
      size: item.size ?? 10,
      ...(item.error ? { error: item.error } : {}),
      metrics: Object.fromEntries(Object.entries(item.metrics ?? {}).map(([name, medians]) => [name, metricOf(medians)])),
    })),
  };
}

interface BudgetRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** `gate` undefined: no `--gate` at all. */
function budget(baseline: readonly BudgetCase[], candidate: readonly BudgetCase[], gate?: string, strict = false): BudgetRun {
  const dir = tempDir('release-gate-budget-');
  const left = path.join(dir, 'baseline.json');
  const right = path.join(dir, 'candidate.json');
  writeFileSync(left, JSON.stringify(budgetReport(baseline)));
  writeFileSync(right, JSON.stringify(budgetReport(candidate)));
  const args = [budgetCli, '--baseline', left, '--candidate', right, ...(strict ? ['--strict'] : []), ...(gate === undefined ? [] : ['--gate', gate])];
  const ran = spawnSync(process.execPath, args, { encoding: 'utf8', cwd: root });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

/** The verdict column of the row `shape profile mode size metric`. */
function verdictOf(stdout: string, key: string): string | undefined {
  return stdout.split('\n').find(line => line.startsWith(`${key}\t`))?.split('\t').at(-1);
}

const verdictLines = (stdout: string): string[] => stdout.split('\n').filter(line => line.startsWith('verdict '));
const ROW = 'flat\tfull\topen\t10';
const base = (metrics: Record<string, readonly number[]>): BudgetCase[] => [{ metrics }];

// ---------------------------------------------------------------------------------------------------------------
// The runner on the gate plan: 12 cases, 9 metrics each.
// ---------------------------------------------------------------------------------------------------------------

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
  readonly plan: GatePlan;
  readonly group: PerformanceGroup;
  readonly candidateRoot: string;
  readonly baselinesDir: string;
  readonly outDir: string;
}

/** The gate plan as the file holds it, with only `baselineSha` set to the fixture root. */
function gateFixture(plan: GatePlan = readGatePlan()): Fixture {
  const work = tempDir('release-gate-runner-');
  const candidateRoot = path.join(work, 'candidate');
  makeRepo(candidateRoot, 'candidate');
  const staging = path.join(work, 'staging');
  const sha = makeRepo(staging, 'baseline');
  const baselinesDir = path.join(work, 'baselines');
  mkdirSync(baselinesDir);
  renameSync(staging, path.join(baselinesDir, sha));
  const [first, ...rest] = plan.groups;
  if (!first) throw new Error('the gate plan has no group');
  const group: PerformanceGroup = { ...first, baselineSha: sha };
  return { plan: { ...plan, groups: [group, ...rest] }, group, candidateRoot, baselinesDir, outDir: path.join(work, 'out') };
}

function casesOf(group: PerformanceGroup): Array<{ shape: string; profile: string; mode: string; size: number }> {
  const cells: Array<{ shape: string; profile: string; mode: string; size: number }> = [];
  for (const shape of group.shapes) for (const profile of group.profiles) for (const mode of group.modes) for (const size of group.sizes) {
    cells.push({ shape, profile, mode, size });
  }
  return cells;
}

function measuredReport(
  fx: Fixture,
  identity: BuildIdentity,
  k: unknown,
  medians: Readonly<Record<string, readonly number[]>>,
): unknown {
  const { plan, group } = fx;
  return {
    environment: {
      node: 'v22.0.0', typescript: '5.9.3', sha: identity.sourceSha, dirty: false, cpu: 'test-cpu', cores: 4,
      memory: 1000, os: 'test', flags: '["--expose-gc"]', timerResolutionNs: 50_000,
    },
    provenance: { compiler: identity, harnessSha256: 'c'.repeat(64) },
    params: {
      sizes: group.sizes, shapes: group.shapes, profiles: group.profiles, modes: group.modes,
      processes: plan.processes, samples: plan.samples, buildGroups: `${plan.processes}x${buildSamplesOf(plan)}; all sizes`, k,
    },
    cases: casesOf(group).map(cell => ({
      ...cell,
      checksum: 1,
      module: { raw: 1, min: 1, gzip: 1, sha256: 'd'.repeat(64) },
      metrics: Object.fromEntries(METRICS.map(name => [name, metricOf(medians[name] ?? FLAT, name === 'build' ? buildSamplesOf(plan) : plan.samples)])),
    })),
  };
}

/** The measure double: every step writes a clean report; the `candidate` step carries the given medians. */
function measureDouble(fx: Fixture, candidateMedians: Readonly<Record<string, readonly number[]>>): (step: MeasureStep) => MeasureDone {
  const kTable = Object.fromEntries(casesOf(fx.group).map(cell => [
    `${cell.shape}|${cell.profile}|${cell.mode}|${cell.size}`,
    Object.fromEntries(METRICS.map(name => [name, 3])),
  ]));
  return (step) => {
    const kFile = step.extra['NEOSYRINGE_BENCH_K_FROM'];
    const k = kFile ? (JSON.parse(readFileSync(kFile, 'utf8')) as { params: { k: unknown } }).params.k : kTable;
    const report = step.name.endsWith('calibration')
      ? { params: { processes: fx.plan.processes, samples: fx.plan.samples, k } }
      : measuredReport(fx, provenance.buildIdentity(step.root), k, step.name === 'candidate' ? candidateMedians : {});
    writeFileSync(step.report, JSON.stringify(report));
    return { status: 0 };
  };
}

function runGate(fx: Fixture, candidateMedians: Readonly<Record<string, readonly number[]>>): GroupsResult {
  return runGroups({
    plan: fx.plan,
    candidateRoot: fx.candidateRoot,
    baselinesDir: fx.baselinesDir,
    outDir: fx.outDir,
    measure: measureDouble(fx, candidateMedians),
  });
}

const budgetLogOf = (fx: Fixture): string => readFileSync(path.join(fx.outDir, fx.group.id, 'budget.log'), 'utf8');

// ---------------------------------------------------------------------------------------------------------------

describe('release gate', () => {
  it('the gate plan holds the gate rows', () => {
    const plan = readGatePlan();
    expect(plan.schemaVersion).toBe(1);
    expect(plan.processes).toBe(5);
    expect(plan.samples).toBe(7);
    expect(plan.gating).toEqual(GATING);
    expect(plan.groups).toHaveLength(1);
    const group = plan.groups[0];
    expect(group?.baselineSha).toBe(BASELINE_SHA);
    expect(group?.sizes).toEqual([10, 100]);
    expect(group?.profiles).toEqual(['full', 'minimal']);
    expect(group?.modes).toEqual(['open']);
    expect(group?.shapes).toEqual(['flat', 'chain', 'parent']);
  });

  it('a bad gating list is refused', () => {
    const dir = tempDir('release-gate-plan-');
    const plan = (gating: unknown): string => {
      const file = path.join(dir, `plan-${Math.random().toString(36).slice(2)}.json`);
      const withGating = gating === undefined ? {} : { gating };
      writeFileSync(file, JSON.stringify({
        schemaVersion: 1, processes: 5, samples: 7, ...withGating,
        groups: [{ id: 'g', baselineSha: BASELINE_SHA, sizes: [10], shapes: ['flat'], profiles: ['full'], modes: ['open'] }],
      }));
      return file;
    };
    expect(planModule.readPerformancePlan(plan(undefined)).gating).toBeUndefined();
    expect(planModule.readPerformancePlan(plan(['build', 'destroy'])).gating).toEqual(['build', 'destroy']);
    for (const bad of [[], ['build', 'build'], ['nope'], ['build', 'nope'], 'build']) {
      expect(() => planModule.readPerformancePlan(plan(bad)), JSON.stringify(bad)).toThrow('invalid performance gating');
    }
  });

  it('a gating row over 1.10 fails, one and all gating', () => {
    const regress = base({ create: FLAT, destroy: [125, 125, 125, 125, 125] });
    const still = base({ create: FLAT, destroy: FLAT });
    for (const gate of ['destroy', METRICS.join(',')]) {
      const run = budget(still, regress, gate);
      expect(run.status, gate).toBe(1);
      expect(verdictOf(run.stdout, `${ROW}\tdestroy`), gate).toBe('fail');
      expect(verdictLines(run.stdout), gate).toEqual(['verdict fail']);
    }
    for (const gate of ['', 'nope', 'destroy,nope']) {
      const run = budget(still, regress, gate);
      expect(run.status, JSON.stringify(gate)).toBe(2);
      expect(run.stderr, JSON.stringify(gate)).toContain('invalid performance gating');
      expect(run.stdout, JSON.stringify(gate)).toBe('');
    }
  });

  it('non-gating rows are marked and never move the verdict', () => {
    const slow = [125, 125, 125, 125, 125];
    const marked = budget(base({ create: FLAT, destroy: FLAT }), base({ create: slow, destroy: FLAT }), 'destroy');
    expect(marked.status).toBe(0);
    expect(verdictOf(marked.stdout, `${ROW}\tcreate`)).toBe('fail (not gating)');
    expect(verdictOf(marked.stdout, `${ROW}\tdestroy`)).toBe('pass');
    expect(marked.stdout.split('\n')[0]).toBe(HEADER);
    expect(marked.stdout.split('\n').find(line => line.startsWith(`${ROW}\tcreate\t`))).toBe(`${ROW}\tcreate\t100\t125\t1.250\t0.000\tfail (not gating)`);
    expect(verdictLines(marked.stdout)).toEqual(['verdict pass']);
    // The same regression with no gate list: every metric gates, as today.
    const all = budget(base({ create: FLAT, destroy: FLAT }), base({ create: slow, destroy: FLAT }));
    expect(all.status).toBe(1);
    expect(verdictOf(all.stdout, `${ROW}\tcreate`)).toBe('fail');
    // inconclusive, residual and exempt rows are marked too, and under `--strict` the run stays a pass.
    const noisy = budget(base({ create: FLAT, destroy: FLAT }), base({ create: NOISY, destroy: FLAT }), 'destroy', true);
    expect(verdictOf(noisy.stdout, `${ROW}\tcreate`)).toBe('inconclusive (not gating)');
    expect(verdictLines(noisy.stdout)).toEqual(['verdict pass']);
    expect(noisy.status).toBe(0);
    const residual = [115, 115, 115, 115, 115];
    const minimal = (metrics: Record<string, readonly number[]>): BudgetCase[] => [{ profile: 'minimal', metrics }];
    const cap = budget(minimal({ import: FLAT, destroy: FLAT }), minimal({ import: residual, destroy: FLAT }), 'destroy', true);
    expect(verdictOf(cap.stdout, 'flat\tminimal\topen\t10\timport')).toBe('residual (not gating)');
    expect(cap.status).toBe(0);
    // Sizes 1000 and 5000 publish one build group of fewer than five processes: `exempt`.
    const large: BudgetCase[] = [{ size: 1000, metrics: { build: [100, 100, 100, 100], destroy: FLAT } }];
    const exempt = budget(large, large, 'destroy');
    expect(verdictOf(exempt.stdout, 'flat\tfull\topen\t1000\tbuild')).toBe('exempt (not gating)');
  });

  it('case-level and missing gating metric still fail', () => {
    const full = base({ destroy: FLAT, create: FLAT });
    // a gating metric the candidate lacks
    const missing = budget(full, base({ create: FLAT }), 'destroy');
    expect(missing.status).toBe(1);
    expect(verdictOf(missing.stdout, `${ROW}\tdestroy`)).toBe('fail');
    // a non-gating metric the candidate lacks is marked, the verdict stays pass
    const lost = budget(full, base({ destroy: FLAT }), 'destroy');
    expect(lost.status).toBe(0);
    expect(verdictOf(lost.stdout, `${ROW}\tcreate`)).toBe('fail (not gating)');
    // a case the candidate lacks, and an errored case: metric `-`, never marked
    const twoCases: BudgetCase[] = [{ metrics: { destroy: FLAT } }, { shape: 'chain', metrics: { destroy: FLAT } }];
    const dropped = budget(twoCases, [{ metrics: { destroy: FLAT } }], 'destroy');
    expect(dropped.status).toBe(1);
    expect(verdictOf(dropped.stdout, 'chain\tfull\topen\t10\t-')).toBe('fail');
    const errored = budget(twoCases, [{ metrics: { destroy: FLAT } }, { shape: 'chain', error: 'Error: boom' }], 'destroy');
    expect(errored.status).toBe(1);
    expect(verdictOf(errored.stdout, 'chain\tfull\topen\t10\t-')).toBe('fail');
  });

  // Characterization: this behaviour exists on the base, the test is green there. Its proof is a mutation.
  it('without --gate the output is unchanged', () => {
    const slow = [125, 125, 125, 125, 125];
    const run = budget(base({ create: FLAT, destroy: FLAT }), base({ create: slow, destroy: FLAT }));
    expect(run.stdout).toBe([
      HEADER,
      `${ROW}\tcreate\t100\t125\t1.250\t0.000\tfail`,
      `${ROW}\tdestroy\t100\t100\t1.000\t0.000\tpass`,
      'verdict fail',
      '',
    ].join('\n'));
    expect(run.status).toBe(1);
    // runGroups on a plan with no `gating` spawns the budget with no `--gate`: its budget.log is the plain output.
    const fx = gateFixture(PLAN_WITHOUT_GATING);
    const result = runGate(fx, { create: slow });
    const log = budgetLogOf(fx);
    const groupDir = path.join(fx.outDir, fx.group.id);
    const direct = spawnSync(process.execPath, [
      budgetCli, '--baseline', path.join(groupDir, 'baseline.json'), '--candidate', path.join(groupDir, 'candidate.json'), '--strict',
    ], { encoding: 'utf8', cwd: root });
    expect(log).toBe(`${direct.stdout}\n${direct.stderr}`);
    expect(log).not.toContain('(not gating)');
    expect(log).toContain('verdict fail');
    expect(result.lines).toEqual([`performance group ${fx.group.id}: fail`]);
  });

  it('the runner with the gate plan prints one verdict', () => {
    const slow = [125, 125, 125, 125, 125];
    // (a) a regression on a metric that does not gate: one `verdict pass`, exit 0.
    const passing = gateFixture();
    const passed = runGate(passing, { create: slow });
    expect(passed.lines).toEqual([`performance group ${passing.group.id}: pass`]);
    expect(verdictLines(budgetLogOf(passing))).toEqual(['verdict pass']);
    expect(budgetLogOf(passing)).toContain('fail (not gating)');
    expect(passed.verdict).toBe('pass');
    expect(passed.exitCode).toBe(0);
    // (b) a regression on a gating metric: group fail, one `verdict fail`, exit 1.
    const failing = gateFixture();
    const failed = runGate(failing, { destroy: slow });
    expect(failed.lines).toEqual([`performance group ${failing.group.id}: fail`]);
    expect(verdictLines(budgetLogOf(failing))).toEqual(['verdict fail']);
    expect(failed.verdict).toBe('fail');
    expect(failed.exitCode).toBe(1);
  });

  it('planFileOf picks the plan', () => {
    expect(typeof planModule.planFileOf).toBe('function');
    const pick = (argv: string[]): string | undefined => planModule.planFileOf?.(argv, root);
    expect(pick(['node', 'qualify-performance.mjs', '--gate', '--candidate', 'c', '--out', 'o'])).toBe(path.join(root, 'scripts/ci/release-gate-plan.json'));
    expect(pick(['node', 'qualify-performance.mjs', '--candidate', 'c', '--out', 'o', '--gate'])).toBe(path.join(root, 'scripts/ci/release-gate-plan.json'));
    expect(pick(['node', 'qualify-performance.mjs', '--candidate', 'c', '--out', 'o'])).toBe(path.join(root, 'scripts/ci/performance-plan.json'));
    expect(pick([])).toBe(path.join(root, 'scripts/ci/performance-plan.json'));
  });

  it('qualification.md rows equal the gate plan', () => {
    const text = readFileSync(path.join(root, 'contributing/release/qualification.md'), 'utf8');
    const start = text.indexOf('\n## Release gate\n');
    expect(start, 'qualification.md has a "Release gate" section').toBeGreaterThanOrEqual(0);
    const body = text.slice(start + 1);
    const section = body.slice(0, body.indexOf('\n## ', 4) < 0 ? undefined : body.indexOf('\n## ', 4));
    const plan = readGatePlan();
    const group = plan.groups[0];
    const rows = section
      .split('\n')
      .filter(line => /^\|\s*(flat|chain|diamond|multi|parent)\s*\|/.test(line))
      .map(line => line.slice(1, line.lastIndexOf('|')).split('|').map(cell => cell.trim()).join('|'));
    const wanted = group ? casesOf(group).map(cell => `${cell.shape}|${cell.profile}|${cell.mode}|${cell.size}`) : [];
    expect(rows.sort()).toEqual(wanted.sort());
    const gatingLine = section.split('\n').find(line => line.startsWith('Gating metrics:'));
    expect(gatingLine?.match(/`([^`]+)`/g)?.map(cell => cell.slice(1, -1))).toEqual(plan.gating);
    expect(section).toContain(`\`${BASELINE_SHA.slice(0, 7)}\``);
    // The pinned run section and its line 250 are not touched.
    expect(text.split('\n')[249]).toBe('- The full profile is optional evidence. It is not a release gate.');
    expect(text.indexOf('\n## Release gate\n')).toBeGreaterThan(text.indexOf('\n## Full qualification run 49032332363\n'));
  });

  it('exact-archives.md names the Release gate run', () => {
    const text = readFileSync(path.join(root, 'contributing/release/exact-archives.md'), 'utf8');
    const start = text.indexOf('\n## Release checklist\n');
    expect(start, 'exact-archives.md has a "Release checklist" section').toBeGreaterThanOrEqual(0);
    const body = text.slice(start + 1);
    const section = body.slice(0, body.indexOf('\n## ', 4) < 0 ? undefined : body.indexOf('\n## ', 4));
    expect(section).toContain('`Release gate`');
    // The local report decides, not a workflow conclusion.
    expect(section).not.toContain('`success`');
    expect(section).toContain('released commit');
    const line = text.split('\n').find(item => item.startsWith('The full profile is optional evidence.'));
    expect(line).toContain('optional evidence');
    expect(line).toContain('not a release gate');
    expect(line).toContain('`Release gate`');
    expect(readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8')).not.toContain('Release gate');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Re-measure of an inconclusive gating row (plan field `remeasure`, 1 to 3).
// ---------------------------------------------------------------------------------------------------------------

const GROUP = 'release-gate';
const CELL = 'flat|full|open|10';
const CELL2 = 'chain|minimal|open|100';
const SLOW = [125, 125, 125, 125, 125];
const FIRST_FIVE = ['baseline-calibration', 'candidate-calibration', 'baseline', 'candidate', 'budget'];

type Medians = { readonly [metric: string]: readonly number[] | undefined };
/** The candidate medians of a case at an attempt: 0 is the first measure, n the re-measure n. */
type Candidate = (cell: string, attempt: number) => Medians;
type Fault = 'exit' | 'no-report' | 'error' | 'dirty' | 'touch';

interface Call {
  readonly name: string;
  readonly cases: readonly string[];
  readonly groupId: string;
  readonly baselineSha: string;
  readonly root: string;
  readonly kFrom: string | undefined;
}

interface Recorded {
  readonly result: GroupsResult;
  readonly printed: readonly string[];
  readonly calls: readonly Call[];
}

type Remeasured = GroupRecord & {
  readonly remeasures?: ReadonlyArray<{ case: string; attempt: number; baselineReportSha256: string; candidateReportSha256: string }>;
};

const cellKey = (cell: { shape: string; profile: string; mode: string; size: number }): string => `${cell.shape}|${cell.profile}|${cell.mode}|${cell.size}`;
const named = (cell: string): string => cell.replaceAll('|', '-');
const nameOf = (attempt: number, cell: string, step: 'baseline' | 'candidate' | 'budget'): string => `remeasure-${attempt}-${named(cell)}-${step}`;
const durationLine = (name: string): string => `performance step ${GROUP} ${name}: 0.5 s`;
const rowLine = (cell: string, metric: string, attempt: number, ratio: string, verdict: string): string => `performance row ${GROUP} ${cell} ${metric} attempt ${attempt}: ${ratio} ${verdict}`;
const attemptOf = (name: string): number => Number(/^remeasure-(\d+)-/.exec(name)?.[1] ?? 0);

/** A report for the cases of `group`, each case with the medians `mediansOf` gives it. */
function reportBy(fx: Fixture, group: PerformanceGroup, identity: BuildIdentity, k: unknown, mediansOf: (cell: string) => Medians): { environment: Record<string, unknown>; [key: string]: unknown } {
  const { plan } = fx;
  return {
    environment: {
      node: 'v22.0.0', typescript: '5.9.3', sha: identity.sourceSha, dirty: false, cpu: 'test-cpu', cores: 4,
      memory: 1000, os: 'test', flags: '["--expose-gc"]', timerResolutionNs: 50_000,
    },
    provenance: { compiler: identity, harnessSha256: 'c'.repeat(64) },
    params: {
      sizes: group.sizes, shapes: group.shapes, profiles: group.profiles, modes: group.modes,
      processes: plan.processes, samples: plan.samples, buildGroups: `${plan.processes}x${buildSamplesOf(plan)}; all sizes`, k,
    },
    cases: casesOf(group).map(cell => ({
      ...cell,
      checksum: 1,
      module: { raw: 1, min: 1, gzip: 1, sha256: 'd'.repeat(64) },
      metrics: Object.fromEntries(METRICS.map(name => [name, metricOf(mediansOf(cellKey(cell))[name] ?? FLAT, name === 'build' ? buildSamplesOf(plan) : plan.samples)])),
    })),
  };
}

/** Runs the gate plan with `remeasure`; the candidate medians come from `candidate`, a `fault` breaks one step. */
function runRemeasure(fx: Fixture, remeasure: number | undefined, candidate: Candidate, fault?: (step: MeasureStep) => Fault | undefined): Recorded {
  const plan: GatePlan = remeasure === undefined ? fx.plan : { ...fx.plan, remeasure };
  const kTable = Object.fromEntries(casesOf(fx.group).map(cell => [cellKey(cell), Object.fromEntries(METRICS.map(name => [name, 3]))]));
  const calls: Call[] = [];
  const printed: string[] = [];
  let now = 0;
  const measure = (step: MeasureStep): MeasureDone => {
    calls.push({
      name: step.name, cases: casesOf(step.group).map(cellKey), groupId: step.group.id, baselineSha: step.group.baselineSha,
      root: step.root, kFrom: step.extra['NEOSYRINGE_BENCH_K_FROM'],
    });
    const kFile = step.extra['NEOSYRINGE_BENCH_K_FROM'];
    const k = kFile ? (JSON.parse(readFileSync(kFile, 'utf8')) as { params: { k: unknown } }).params.k : kTable;
    const kind = fault?.(step);
    if (kind === 'error') return { status: null, error: 'boom' };
    if (kind === 'no-report') return { status: 0 };
    const side = step.name === 'candidate' || step.name.endsWith('-candidate');
    let report: object = step.name.endsWith('calibration')
      ? { params: { processes: plan.processes, samples: plan.samples, k } }
      : reportBy(fx, step.group, provenance.buildIdentity(step.root), k, cell => (side ? candidate(cell, attemptOf(step.name)) : {}));
    if (kind === 'dirty') {
      const full = report as { environment: Record<string, unknown> };
      report = { ...full, environment: { ...full.environment, dirty: true } };
    }
    writeFileSync(step.report, JSON.stringify(report));
    writeFileSync(step.log, `log ${step.name}\n`);
    if (kind === 'touch') appendFileSync(path.join(fx.candidateRoot, 'packages/core/dist/index.js'), '// changed\n');
    return { status: kind === 'exit' ? 1 : 0 };
  };
  const result = runGroups({
    plan, candidateRoot: fx.candidateRoot, baselinesDir: fx.baselinesDir, outDir: fx.outDir, measure,
    clock: () => (now += 500), onLine: line => { printed.push(line); },
  });
  return { result, printed, calls };
}

const namesOf = (run: Recorded): string[] => run.calls.map(call => call.name);
const stepsFileOf = (fx: Fixture): string => readFileSync(path.join(fx.outDir, 'performance-steps.txt'), 'utf8');

describe('release gate re-measure', () => {
  it('the gate plan asks for 3 re-measures and no other plan does', () => {
    expect(readGatePlan().remeasure).toBe(3);
    expect(planModule.readPerformancePlan(path.join(root, 'scripts/ci/performance-plan.json')).remeasure).toBeUndefined();
    const slices = JSON.parse(readFileSync(path.join(root, 'scripts/ci/weekly-matrix-plan.json'), 'utf8')) as Record<string, unknown>;
    expect('remeasure' in slices).toBe(false);
  });

  it('a bad remeasure is refused', () => {
    const dir = tempDir('release-gate-remeasure-plan-');
    const plan = (remeasure: unknown): string => {
      const file = path.join(dir, `plan-${Math.random().toString(36).slice(2)}.json`);
      writeFileSync(file, JSON.stringify({
        schemaVersion: 1, processes: 5, samples: 7, ...(remeasure === undefined ? {} : { remeasure }),
        groups: [{ id: 'g', baselineSha: BASELINE_SHA, sizes: [10], shapes: ['flat'], profiles: ['full'], modes: ['open'] }],
      }));
      return file;
    };
    expect(planModule.readPerformancePlan(plan(undefined)).remeasure).toBeUndefined();
    for (const good of [1, 2, 3]) expect(planModule.readPerformancePlan(plan(good)).remeasure).toBe(good);
    for (const bad of [0, 4, 1.5, '3', null, -1]) {
      expect(() => planModule.readPerformancePlan(plan(bad)), JSON.stringify(bad)).toThrow('invalid performance remeasure');
    }
  });

  it('inconclusive then pass, its case alone', () => {
    const fx = gateFixture();
    const run = runRemeasure(fx, 3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY } : {}));
    expect(run.result.lines).toEqual([`performance group ${GROUP}: pass`]);
    expect(run.result.verdict).toBe('pass');
    expect(namesOf(run)).toEqual([...FIRST_FIVE.slice(0, 4), nameOf(1, CELL, 'baseline'), nameOf(1, CELL, 'candidate')]);
    const [baseline, candidate] = [run.calls[4], run.calls[5]];
    for (const call of [baseline, candidate]) {
      expect(call?.cases).toEqual([CELL]);
      expect(call?.groupId).toBe(GROUP);
      expect(call?.baselineSha).toBe(fx.group.baselineSha);
      expect(path.basename(call?.kFrom ?? '')).toBe('batch-k.json');
      expect(call?.kFrom).toBe(run.calls[3]?.kFrom);
    }
    expect(baseline?.root).toBe(run.calls[2]?.root);
    expect(candidate?.root).toBe(run.calls[3]?.root);
    expect(run.printed).toEqual([
      ...FIRST_FIVE.map(durationLine),
      durationLine(nameOf(1, CELL, 'baseline')), durationLine(nameOf(1, CELL, 'candidate')), durationLine(nameOf(1, CELL, 'budget')),
      rowLine(CELL, 'destroy', 1, '1.000', 'pass'),
    ]);
    // Two inconclusive rows of one case: one measure per attempt, the rows settle on their own.
    const twin = gateFixture();
    const both = runRemeasure(twin, 3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY, 'warm-resolve': NOISY } : cell === CELL && attempt === 1 ? { 'warm-resolve': NOISY } : {}));
    expect(namesOf(both).slice(4)).toEqual([
      nameOf(1, CELL, 'baseline'), nameOf(1, CELL, 'candidate'), nameOf(2, CELL, 'baseline'), nameOf(2, CELL, 'candidate'),
    ]);
    expect(both.printed.filter(line => line.startsWith('performance row '))).toEqual([
      rowLine(CELL, 'destroy', 1, '1.000', 'pass'), rowLine(CELL, 'warm-resolve', 1, '1.000', 'inconclusive'),
      rowLine(CELL, 'warm-resolve', 2, '1.000', 'pass'),
    ]);
    expect(both.result.lines).toEqual([`performance group ${GROUP}: pass`]);
  });

  it('a fourth re-measure never runs', () => {
    // The measure and the re-measures 1 and 2 are inconclusive, the re-measure 3 passes.
    const late = runRemeasure(gateFixture(), 3, (cell, attempt) => (cell === CELL && attempt < 3 ? { destroy: NOISY } : {}));
    expect(late.result.lines).toEqual([`performance group ${GROUP}: pass`]);
    expect(namesOf(late).filter(name => name.startsWith('remeasure-')).length).toBe(6);
    // The measure and the re-measures 1, 2 and 3 are inconclusive: the gate fails, never a 4th.
    const fx = gateFixture();
    const never = runRemeasure(fx, 3, (cell) => (cell === CELL ? { destroy: NOISY } : {}));
    expect(never.result.lines).toEqual([`performance group ${GROUP}: fail: ${CELL} destroy: inconclusive after 3 re-measures`]);
    expect(never.result.verdict).toBe('fail');
    expect(never.result.exitCode).toBe(1);
    expect(namesOf(never).filter(name => name.startsWith('remeasure-4-'))).toEqual([]);
    expect(namesOf(never).filter(name => name.startsWith('remeasure-'))).toHaveLength(6);
    // Two rows: the reasons are joined with `; `.
    const two = runRemeasure(gateFixture(), 2, (cell) => (cell === CELL ? { destroy: NOISY, build: NOISY } : {}));
    expect(two.result.lines).toEqual([`performance group ${GROUP}: fail: ${CELL} destroy: inconclusive after 2 re-measures; ${CELL} build: inconclusive after 2 re-measures`]);
  });

  it('inconclusive then fail fails the gate', () => {
    const fx = gateFixture();
    const run = runRemeasure(fx, 3, (cell, attempt) => (cell === CELL ? { destroy: attempt === 0 ? NOISY : SLOW } : {}));
    expect(run.result.lines).toEqual([`performance group ${GROUP}: fail: ${CELL} destroy: fail at re-measure 1`]);
    expect(run.result.verdict).toBe('fail');
    expect(run.printed).toContain(rowLine(CELL, 'destroy', 1, '1.250', 'fail'));
    expect(namesOf(run).filter(name => name.startsWith('remeasure-'))).toEqual([nameOf(1, CELL, 'baseline'), nameOf(1, CELL, 'candidate')]);
  });

  it('a failed row is never re-measured', () => {
    // CELL fails in the first measure, CELL2 is inconclusive: only CELL2 is measured again, the gate still fails.
    const run = runRemeasure(gateFixture(), 3, (cell, attempt) => (cell === CELL ? { destroy: SLOW } : cell === CELL2 && attempt === 0 ? { destroy: NOISY } : {}));
    expect(namesOf(run).filter(name => name.startsWith('remeasure-'))).toEqual([nameOf(1, CELL2, 'baseline'), nameOf(1, CELL2, 'candidate')]);
    expect(run.result.lines).toEqual([`performance group ${GROUP}: fail`]);
    expect(run.result.exitCode).toBe(1);
    // A case with a failed row and an inconclusive row is measured again for the inconclusive row only:
    // its `pass` on the failed row never settles it.
    const mixed = runRemeasure(gateFixture(), 3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: SLOW, 'warm-resolve': NOISY } : {}));
    expect(namesOf(mixed).filter(name => name.startsWith('remeasure-'))).toEqual([nameOf(1, CELL, 'baseline'), nameOf(1, CELL, 'candidate')]);
    expect(mixed.printed.filter(line => line.startsWith('performance row '))).toEqual([rowLine(CELL, 'warm-resolve', 1, '1.000', 'pass')]);
    expect(mixed.result.lines).toEqual([`performance group ${GROUP}: fail`]);
  });

  it('a re-measure reads only the asked rows, non-gating ones none', () => {
    // A row that passed the first measure keeps it: a regression of it at the re-measure is not read.
    const kept = runRemeasure(gateFixture(), 3, (cell, attempt) => (cell === CELL ? (attempt === 0 ? { destroy: NOISY } : { 'warm-resolve': SLOW }) : {}));
    expect(kept.result.lines).toEqual([`performance group ${GROUP}: pass`]);
    expect(kept.printed.filter(line => line.startsWith('performance row '))).toEqual([rowLine(CELL, 'destroy', 1, '1.000', 'pass')]);
    // A noisy metric that does not gate triggers no re-measure: with every gating row `pass`, five steps and no more.
    const quiet = runRemeasure(gateFixture(), 3, () => ({ create: NOISY }));
    expect(quiet.result.lines).toEqual([`performance group ${GROUP}: pass`]);
    expect(quiet.printed).toEqual(FIRST_FIVE.map(durationLine));
    expect(namesOf(quiet)).toEqual(FIRST_FIVE.slice(0, 4));
  });

  it('two inconclusive cases, each alone', () => {
    const fx = gateFixture();
    const run = runRemeasure(fx, 3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY } : cell === CELL2 && attempt < 2 ? { destroy: NOISY } : {}));
    expect(run.calls.slice(4).map(call => [call.name, call.cases])).toEqual([
      [nameOf(1, CELL, 'baseline'), [CELL]], [nameOf(1, CELL, 'candidate'), [CELL]],
      [nameOf(1, CELL2, 'baseline'), [CELL2]], [nameOf(1, CELL2, 'candidate'), [CELL2]],
      [nameOf(2, CELL2, 'baseline'), [CELL2]], [nameOf(2, CELL2, 'candidate'), [CELL2]],
    ]);
    expect(run.result.lines).toEqual([`performance group ${GROUP}: pass`]);
  });

  it('a bad re-measure gives group error', () => {
    const noisy: Candidate = (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY } : {});
    const stepOf = (side: 'baseline' | 'candidate', kind: Fault) => (step: MeasureStep): Fault | undefined => (step.name === nameOf(1, CELL, side) ? kind : undefined);
    const reasonOf = (run: Recorded): string => run.result.lines[0] ?? '';
    const exit = runRemeasure(gateFixture(), 3, noisy, stepOf('candidate', 'exit'));
    expect(exit.result.lines).toEqual([`performance group ${GROUP}: error: ${nameOf(1, CELL, 'candidate')}: exit 1`]);
    const none = runRemeasure(gateFixture(), 3, noisy, stepOf('baseline', 'no-report'));
    expect(none.result.lines).toEqual([`performance group ${GROUP}: error: ${nameOf(1, CELL, 'baseline')}: no report`]);
    const broken = runRemeasure(gateFixture(), 3, noisy, stepOf('baseline', 'error'));
    expect(broken.result.lines).toEqual([`performance group ${GROUP}: error: ${nameOf(1, CELL, 'baseline')}: boom`]);
    const dirty = runRemeasure(gateFixture(), 3, noisy, stepOf('candidate', 'dirty'));
    expect(reasonOf(dirty)).toBe(`performance group ${GROUP}: error: performance provenance mismatch`);
    for (const run of [exit, none, broken, dirty]) {
      expect(run.result.verdict).toBe('fail');
      expect(run.result.groups[0]?.verdict).toBe('error');
      expect(run.result.groups[0]).not.toHaveProperty('remeasures');
    }
    // A build that changed while the re-measure ran refuses the whole run.
    expect(() => runRemeasure(gateFixture(), 3, noisy, stepOf('candidate', 'touch'))).toThrow('build changed during performance qualification');
  });

  it('evidence per attempt, named in the receipt', () => {
    const fx = gateFixture();
    const run = runRemeasure(fx, 3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY } : cell === CELL2 && attempt < 2 ? { destroy: NOISY } : {}));
    const groupDir = path.join(fx.outDir, GROUP);
    const attempts: Array<[number, string]> = [[1, CELL], [1, CELL2], [2, CELL2]];
    for (const [attempt, cell] of attempts) {
      for (const side of ['baseline', 'candidate'] as const) {
        expect(existsSync(path.join(groupDir, `${nameOf(attempt, cell, side)}.json`)), nameOf(attempt, cell, side)).toBe(true);
        expect(existsSync(path.join(groupDir, `${nameOf(attempt, cell, side)}.log`)), nameOf(attempt, cell, side)).toBe(true);
      }
      const table = readFileSync(path.join(groupDir, `${nameOf(attempt, cell, 'budget')}.log`), 'utf8');
      expect(table, nameOf(attempt, cell, 'budget')).toContain(`${cell.replaceAll('|', '\t')}\tdestroy\t`);
      expect(table, nameOf(attempt, cell, 'budget')).toContain(attempt === 1 && cell === CELL2 ? 'verdict inconclusive' : 'verdict pass');
    }
    // The row lines go through onLine and into the steps file, never into the group lines.
    expect(run.printed).toContain(rowLine(CELL2, 'destroy', 1, '1.000', 'inconclusive'));
    expect(run.printed).toContain(rowLine(CELL2, 'destroy', 2, '1.000', 'pass'));
    expect(stepsFileOf(fx)).toBe(`${run.printed.join('\n')}\n`);
    expect(run.result.lines).toEqual([`performance group ${GROUP}: pass`]);
    const sha = (name: string): string => provenance.sha256(readFileSync(path.join(groupDir, `${name}.json`)));
    const record = run.result.groups[0] as Remeasured;
    expect(record.remeasures).toEqual(attempts.map(([attempt, cell]) => ({
      case: cell, attempt,
      baselineReportSha256: sha(nameOf(attempt, cell, 'baseline')), candidateReportSha256: sha(nameOf(attempt, cell, 'candidate')),
    })));
    const receipt = receiptOf(run.result, { sourceSha: 'a'.repeat(40), artifactSet: 'set', planSha256: 'b'.repeat(64) }) as { groups: Remeasured[] } | null;
    expect(receipt?.groups[0]?.remeasures).toEqual(record.remeasures);
    // No re-measure ran: no `remeasures` field. A group that fails gives no receipt.
    const plain = runRemeasure(gateFixture(), 3, () => ({}));
    expect(plain.result.groups[0]).not.toHaveProperty('remeasures');
    const failed = runRemeasure(gateFixture(), 3, (cell) => (cell === CELL ? { destroy: NOISY } : {}));
    expect(receiptOf(failed.result, { sourceSha: 'a'.repeat(40), artifactSet: 'set', planSha256: 'b'.repeat(64) })).toBeNull();
  });

  it('the docs state the re-measure rule', () => {
    const sectionOf = (file: string, title: string): string => {
      const text = readFileSync(path.join(root, file), 'utf8');
      const start = text.indexOf(`\n## ${title}\n`);
      expect(start, `${file} has a "${title}" section`).toBeGreaterThanOrEqual(0);
      const body = text.slice(start + 1);
      return body.slice(0, body.indexOf('\n## ', 4) < 0 ? undefined : body.indexOf('\n## ', 4));
    };
    const gate = sectionOf('contributing/release/qualification.md', 'Release gate');
    for (const phrase of ['`remeasure`', 'up to 3 re-measures', '`inconclusive`', 'fails the gate', 'never re-measured', 'no budget is lowered', 'performance row']) {
      expect(gate, phrase).toContain(phrase);
    }
    const checklist = sectionOf('contributing/release/exact-archives.md', 'Release checklist');
    for (const phrase of ['up to 3 re-measures', '`inconclusive`', 'fails the gate']) {
      expect(checklist, phrase).toContain(phrase);
    }
  });
});
