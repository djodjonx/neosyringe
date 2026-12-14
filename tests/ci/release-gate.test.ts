import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runGroups } from '../../scripts/ci/lib/performance-groups.mjs';
import type {
  BuildIdentity,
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
type GatePlan = PerformancePlan & { readonly gating?: readonly string[] };

// No declaration file for these modules: they are loaded by a computed specifier and typed here.
interface Provenance {
  buildIdentity(directory: string): BuildIdentity;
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
      processes: plan.processes, samples: plan.samples, buildGroups: `${plan.processes}x${plan.samples}; all sizes`, k,
    },
    cases: casesOf(group).map(cell => ({
      ...cell,
      checksum: 1,
      module: { raw: 1, min: 1, gzip: 1, sha256: 'd'.repeat(64) },
      metrics: Object.fromEntries(METRICS.map(name => [name, metricOf(medians[name] ?? FLAT)])),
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
    expect(section).toContain('`success`');
    expect(section).toContain('released commit');
    const line = text.split('\n').find(item => item.startsWith('The full profile is optional evidence.'));
    expect(line).toContain('optional evidence');
    expect(line).toContain('not a release gate');
    expect(line).toContain('`Release gate`');
    expect(readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8')).not.toContain('Release gate');
  });
});
