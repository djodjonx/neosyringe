import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runGroups } from '../../scripts/ci/lib/performance-groups.mjs';
import type { BuildIdentity, MeasureDone, MeasureStep, PerformanceGroup, PerformancePlan } from '../../scripts/ci/lib/performance-groups.mjs';

// The report builder reads a gate output directory. The directories come from the real `runGroups` with a measure
// double: the loop, the budget script and the step lines are the real ones. Only the long measure process is a double.
vi.setConfig({ testTimeout: 60_000 });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const planFile = path.join(root, 'scripts/ci/release-gate-plan.json');
const METRICS = ['import', 'create', 'createScope', 'initialize', 'destroy', 'cold-resolve', 'warm-resolve', 'heapAfterGc', 'build'];
const GATING = ['build', 'cold-resolve', 'warm-resolve', 'destroy'];
const FLAT = [100, 100, 100, 100, 100];
const NOISY = [80, 90, 100, 110, 120];
const SLOW = [125, 125, 125, 125, 125];
const GROUP = 'release-gate';
const CELL = 'flat|full|open|10';
const CELL2 = 'chain|minimal|open|100';
const CELLS = 12;

interface Attempt { attempt: number; baseline: number | null; candidate: number | null; ratio: number | null; noise: number | null; verdict: string }
interface Row {
  case: string; metric: string; baseline: number | null; candidate: number | null; ratio: number | null; noise: number | null;
  firstVerdict: string; verdict: string; attempts: Attempt[];
}
interface Report {
  schemaVersion: number; date: string; commit: string; tree: string; planSha256: string;
  machine: { os: string; release: string; arch: string }; cpu: { model: string; cores: number }; memoryBytes: number;
  node: string; durationMs: number; rows: Row[]; counts: Record<string, number>; verdict: string;
}
interface ReportModule {
  buildReleaseGateReport(options: { outDir: string; root: string; durationMs: number; verdict: string }): Report;
  writeReleaseGateReport(report: Report, dir: string): { md: string; json: string };
}
interface Provenance { buildIdentity(directory: string): BuildIdentity }

let provenance: Provenance;
let loaded: ReportModule | null = null;
beforeAll(async () => {
  provenance = (await import(/* @vite-ignore */ pathToFileURL(path.join(root, 'tests/bench/lib/provenance.mjs')).href)) as Provenance;
  const file = path.join(root, 'scripts/ci/lib/release-gate-report.mjs');
  loaded = existsSync(file) ? ((await import(/* @vite-ignore */ pathToFileURL(file).href)) as ReportModule) : null;
});
const lib = (): ReportModule => {
  expect(loaded, 'scripts/ci/lib/release-gate-report.mjs exists').not.toBeNull();
  return loaded as ReportModule;
};

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();
}

function makeRepo(dir: string, marker: string, extra: Record<string, string> = {}): string {
  mkdirSync(path.join(dir, 'packages/core/dist'), { recursive: true });
  writeFileSync(path.join(dir, 'pnpm-lock.yaml'), `lock ${marker}\n`);
  writeFileSync(path.join(dir, 'packages/core/dist/index.js'), `export const marker = '${marker}';\n`);
  for (const [name, content] of Object.entries(extra)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), content);
  }
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', marker);
  return git(dir, 'rev-parse', 'HEAD');
}

type Medians = { readonly [metric: string]: readonly number[] | undefined };
/** The candidate medians of a case at an attempt: 0 is the first measure, n the re-measure n. */
type Candidate = (cell: string, attempt: number) => Medians;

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

const cellKey = (cell: { shape: string; profile: string; mode: string; size: number }): string => `${cell.shape}|${cell.profile}|${cell.mode}|${cell.size}`;
const named = (cell: string): string => cell.replaceAll('|', '-');
const attemptOf = (name: string): number => Number(/^remeasure-(\d+)-/.exec(name)?.[1] ?? 0);

function casesOf(group: PerformanceGroup): Array<{ shape: string; profile: string; mode: string; size: number }> {
  const cells: Array<{ shape: string; profile: string; mode: string; size: number }> = [];
  for (const shape of group.shapes) for (const profile of group.profiles) for (const mode of group.modes) for (const size of group.sizes) {
    cells.push({ shape, profile, mode, size });
  }
  return cells;
}

interface Gate {
  /** The gate output directory: what `qualify-performance.mjs --gate --out` leaves. */
  readonly outDir: string;
  /** The git root of the candidate: it holds the plan file the report hashes. */
  readonly repo: string;
}

/** Runs the gate plan (with `remeasure`) through the real `runGroups`; the candidate medians come from `candidate`. */
function gateOutput(remeasure: number, candidate: Candidate): Gate {
  const work = tempDir('release-gate-report-');
  const repo = path.join(work, 'candidate');
  const staging = path.join(work, 'staging');
  const sha = makeRepo(staging, 'baseline');
  const baselinesDir = path.join(work, 'baselines');
  mkdirSync(baselinesDir);
  renameSync(staging, path.join(baselinesDir, sha));
  const original = JSON.parse(readFileSync(planFile, 'utf8')) as PerformancePlan;
  const group: PerformanceGroup = { ...(original.groups[0] as PerformanceGroup), baselineSha: sha };
  const plan: PerformancePlan = { ...original, remeasure, groups: [group] };
  const builds = (original as { readonly buildSamples?: number }).buildSamples ?? plan.samples;
  makeRepo(repo, 'candidate', { 'scripts/ci/release-gate-plan.json': `${JSON.stringify(plan, null, 2)}\n` });
  const kTable = Object.fromEntries(casesOf(group).map(cell => [cellKey(cell), Object.fromEntries(METRICS.map(name => [name, 3]))]));
  const measure = (step: MeasureStep): MeasureDone => {
    const kFile = step.extra['NEOSYRINGE_BENCH_K_FROM'];
    const k = kFile ? (JSON.parse(readFileSync(kFile, 'utf8')) as { params: { k: unknown } }).params.k : kTable;
    const side = step.name === 'candidate' || step.name.endsWith('-candidate');
    const identity = provenance.buildIdentity(step.root);
    const report = step.name.endsWith('calibration')
      ? { params: { processes: plan.processes, samples: plan.samples, k } }
      : {
        environment: {
          node: 'v22.0.0', typescript: '5.9.3', sha: identity.sourceSha, dirty: false, cpu: 'test-cpu', cores: 4,
          memory: 1000, os: 'test', flags: '["--expose-gc"]', timerResolutionNs: 50_000,
        },
        provenance: { compiler: identity, harnessSha256: 'c'.repeat(64) },
        params: {
          sizes: step.group.sizes, shapes: step.group.shapes, profiles: step.group.profiles, modes: step.group.modes,
          processes: plan.processes, samples: plan.samples, buildGroups: `${plan.processes}x${builds}; all sizes`, k,
        },
        cases: casesOf(step.group).map(cell => ({
          ...cell,
          checksum: 1,
          module: { raw: 1, min: 1, gzip: 1, sha256: 'd'.repeat(64) },
          metrics: Object.fromEntries(METRICS.map(name => [name, metricOf((side ? candidate(cellKey(cell), attemptOf(step.name)) : {})[name] ?? FLAT, name === 'build' ? builds : plan.samples)])),
        })),
      };
    writeFileSync(step.report, JSON.stringify(report));
    writeFileSync(step.log, `log ${step.name}\n`);
    return { status: 0 };
  };
  const outDir = path.join(work, 'out');
  runGroups({ plan, candidateRoot: repo, baselinesDir, outDir, measure, onLine: () => undefined });
  return { outDir, repo };
}

/** The table rows of a log, read here and not by the module under test: key `case|metric`. */
function tableOf(file: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const cells = line.split('\t');
    if (cells.length === 10 && cells[0] !== 'shape') rows.set(`${cells.slice(0, 4).join('|')}|${cells[4]}`, cells);
  }
  return rows;
}
const budgetLog = (gate: Gate): string => path.join(gate.outDir, GROUP, 'budget.log');
const remeasureLog = (gate: Gate, attempt: number, cell: string): string => path.join(gate.outDir, GROUP, `remeasure-${attempt}-${named(cell)}-budget.log`);
const rowOf = (report: Report, cell: string, metric: string): Row | undefined => report.rows.find(row => row.case === cell && row.metric === metric);

function build(gate: Gate, verdict = 'pass', durationMs = 754_000): Report {
  return lib().buildReleaseGateReport({ outDir: gate.outDir, root: gate.repo, durationMs, verdict });
}

describe('release gate report', () => {
  it('the report holds every field, md and json agree', () => {
    // A `pass` row (all but two), a `fail` row (CELL2 destroy), a row measured again (CELL destroy: inconclusive, then pass).
    const gate = gateOutput(3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY } : cell === CELL2 ? { destroy: SLOW } : {}));
    const before = Date.now();
    const report = build(gate, 'fail');
    const after = Date.now();
    expect(report.schemaVersion).toBe(1);
    expect(new Date(report.date).toISOString()).toBe(report.date);
    expect(report.date.endsWith('Z')).toBe(true);
    expect(Date.parse(report.date)).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(report.date)).toBeLessThanOrEqual(after + 1000);
    expect(report.commit).toBe(git(gate.repo, 'rev-parse', 'HEAD'));
    expect(report.tree).toBe(git(gate.repo, 'rev-parse', 'HEAD^{tree}'));
    expect(report.tree).toMatch(/^[a-f0-9]{40}$/);
    expect(report.planSha256).toBe(createHash('sha256').update(readFileSync(path.join(gate.repo, 'scripts/ci/release-gate-plan.json'))).digest('hex'));
    expect(report.machine).toEqual({ os: os.type(), release: os.release(), arch: os.arch() });
    expect(report.cpu).toEqual({ model: os.cpus()[0]?.model, cores: os.cpus().length });
    expect(report.memoryBytes).toBe(os.totalmem());
    expect(report.node).toBe(process.version);
    expect(report.durationMs).toBe(754_000);
    expect(report.verdict).toBe('fail');
    expect(report.rows).toHaveLength(CELLS * GATING.length);
    expect(report.counts).toEqual({ pass: CELLS * GATING.length - 1, fail: 1, inconclusive: 0 });
    // The numbers of a row are the ones of the budget table.
    const first = tableOf(budgetLog(gate)).get(`${CELL2}|destroy`) as string[];
    expect(rowOf(report, CELL2, 'destroy')).toEqual({
      case: CELL2, metric: 'destroy', baseline: Number(first[5]), candidate: Number(first[6]), ratio: Number(first[7]), noise: Number(first[8]),
      firstVerdict: 'fail', verdict: 'fail', attempts: [],
    });

    const files = lib().writeReleaseGateReport(report, gate.outDir);
    expect(path.basename(files.md)).toBe('release-gate-report.md');
    expect(path.basename(files.json)).toBe('release-gate-report.json');
    expect(JSON.parse(readFileSync(files.json, 'utf8'))).toEqual(report);
    const md = readFileSync(files.md, 'utf8');
    const lines = md.split('\n');
    expect(lines).toContain('verdict fail');
    for (const value of [
      report.date, report.commit, report.tree, report.planSha256, os.type(), os.release(), os.arch(), String(os.cpus()[0]?.model),
      String(os.cpus().length), `${(os.totalmem() / 2 ** 30).toFixed(1)} GiB`, process.version, '754.0 s', 'pass 47, fail 1, inconclusive 0',
    ]) expect(md, value).toContain(value);
    // One table line per gating row, with the cells of the table and the verdicts of the row.
    const line = (cell: string, metric: string): string | undefined => lines.find(item => item.startsWith(`| ${cell} | ${metric} |`));
    expect(line(CELL2, 'destroy')).toBe(`| ${CELL2} | destroy | ${first[5]} | ${first[6]} | ${first[7]} | ${first[8]} | fail | fail | |`);
    const second = tableOf(budgetLog(gate)).get(`${CELL}|destroy`) as string[];
    const again = tableOf(remeasureLog(gate, 1, CELL)).get(`${CELL}|destroy`) as string[];
    expect(line(CELL, 'destroy')).toBe(`| ${CELL} | destroy | ${second[5]} | ${second[6]} | ${second[7]} | ${second[8]} | inconclusive | pass | attempt 1: ${again[7]} pass |`);
    expect(lines.filter(item => item.startsWith('| ') && GATING.some(metric => item.includes(` | ${metric} | `)))).toHaveLength(CELLS * GATING.length);
  });

  it('gating rows only, a re-measured row keeps its attempts', () => {
    // Inconclusive, then pass: the first verdict stays, the attempt carries its numbers, the counts use the final verdict.
    // A non-gating regression (`create`) is in the budget table and never in the rows.
    const gate = gateOutput(3, (cell, attempt) => (cell === CELL ? (attempt === 0 ? { destroy: NOISY, create: SLOW } : {}) : {}));
    expect(readFileSync(budgetLog(gate), 'utf8')).toContain('fail (not gating)');
    const report = build(gate);
    expect(report.rows).toHaveLength(CELLS * GATING.length);
    expect(report.rows.every(row => GATING.includes(row.metric))).toBe(true);
    const settled = tableOf(remeasureLog(gate, 1, CELL)).get(`${CELL}|destroy`) as string[];
    expect(rowOf(report, CELL, 'destroy')).toMatchObject({
      firstVerdict: 'inconclusive', verdict: 'pass',
      attempts: [{ attempt: 1, baseline: Number(settled[5]), candidate: Number(settled[6]), ratio: Number(settled[7]), noise: Number(settled[8]), verdict: 'pass' }],
    });
    expect(report.counts).toEqual({ pass: CELLS * GATING.length, fail: 0, inconclusive: 0 });

    // Inconclusive twice, then pass: two attempts, in order.
    const slow = build(gateOutput(3, (cell, attempt) => (cell === CELL && attempt < 2 ? { destroy: NOISY } : {})));
    expect(rowOf(slow, CELL, 'destroy')?.attempts.map(item => [item.attempt, item.verdict])).toEqual([[1, 'inconclusive'], [2, 'pass']]);
    expect(rowOf(slow, CELL, 'destroy')).toMatchObject({ firstVerdict: 'inconclusive', verdict: 'pass' });

    // Inconclusive, then fail at the re-measure: the final verdict is `fail`, counted as such.
    const lost = build(gateOutput(3, (cell, attempt) => (cell === CELL ? { destroy: attempt === 0 ? NOISY : SLOW } : {})));
    expect(rowOf(lost, CELL, 'destroy')).toMatchObject({ firstVerdict: 'inconclusive', verdict: 'fail' });
    expect(rowOf(lost, CELL, 'destroy')?.attempts.map(item => item.verdict)).toEqual(['fail']);
    expect(lost.counts).toEqual({ pass: CELLS * GATING.length - 1, fail: 1, inconclusive: 0 });

    // Still inconclusive after the 3rd re-measure: the final verdict is `inconclusive`, counted as such.
    const open = build(gateOutput(3, (cell) => (cell === CELL ? { destroy: NOISY } : {})));
    expect(rowOf(open, CELL, 'destroy')).toMatchObject({ firstVerdict: 'inconclusive', verdict: 'inconclusive' });
    expect(rowOf(open, CELL, 'destroy')?.attempts.map(item => [item.attempt, item.verdict])).toEqual([[1, 'inconclusive'], [2, 'inconclusive'], [3, 'inconclusive']]);
    expect(open.counts).toEqual({ pass: CELLS * GATING.length - 1, fail: 0, inconclusive: 1 });

    // A row that fails at the first measure is never measured again: no attempt.
    const failed = build(gateOutput(3, (cell) => (cell === CELL ? { destroy: SLOW } : {})));
    expect(rowOf(failed, CELL, 'destroy')).toMatchObject({ firstVerdict: 'fail', verdict: 'fail', attempts: [] });

    // Zero gating rows, and no other file: no row, every count 0, no throw.
    const empty = tempDir('release-gate-empty-');
    const repo = path.join(empty, 'repo');
    makeRepo(repo, 'empty', { 'scripts/ci/release-gate-plan.json': '{}\n' });
    const none = path.join(empty, 'out');
    mkdirSync(path.join(none, GROUP), { recursive: true });
    writeFileSync(path.join(none, GROUP, 'budget.log'), 'shape\tprofile\tmode\tsize\tmetric\tbaseline\tcandidate\tratio\tnoise\tverdict\nflat\tfull\topen\t10\tcreate\t100\t100\t1.000\t0.000\tpass (not gating)\nverdict pass\n');
    const zero = lib().buildReleaseGateReport({ outDir: none, root: repo, durationMs: 1, verdict: 'pass' });
    expect(zero.rows).toEqual([]);
    expect(zero.counts).toEqual({ pass: 0, fail: 0, inconclusive: 0 });
    const absent = lib().buildReleaseGateReport({ outDir: path.join(empty, 'nothing'), root: repo, durationMs: 1, verdict: 'error' });
    expect(absent.rows).toEqual([]);
    expect(absent.counts).toEqual({ pass: 0, fail: 0, inconclusive: 0 });
    expect(absent.verdict).toBe('error');
  });

  it('no host name, user name or home path', () => {
    const gate = gateOutput(3, (cell, attempt) => (cell === CELL && attempt === 0 ? { destroy: NOISY } : {}));
    const report = build(gate);
    const files = lib().writeReleaseGateReport(report, gate.outDir);
    const forbidden = [os.hostname(), os.userInfo().username, os.homedir()];
    for (const value of forbidden) expect(value, 'the machine gives a value to look for').toBeTruthy();
    for (const file of [files.md, files.json]) {
      const text = readFileSync(file, 'utf8');
      for (const value of forbidden) expect(text.includes(value as string), `${path.basename(file)} holds ${JSON.stringify(value)}`).toBe(false);
    }
  });

  it('docs state the local rule', () => {
    const sectionOf = (file: string, title: string): string => {
      const text = readFileSync(path.join(root, file), 'utf8');
      const start = text.indexOf(`\n## ${title}\n`);
      expect(start, `${file} has a "${title}" section`).toBeGreaterThanOrEqual(0);
      const body = text.slice(start + 1);
      return body.slice(0, body.indexOf('\n## ', 4) < 0 ? undefined : body.indexOf('\n## ', 4));
    };
    const checklist = sectionOf('contributing/release/exact-archives.md', 'Release checklist');
    for (const phrase of ['`pnpm release:gate`', '`release-gate-report.md`', '`verdict pass`', 'gh pr comment', '`git rev-parse <released sha>^{tree}`', 'released commit', 'informative']) {
      expect(checklist, phrase).toContain(phrase);
    }
    expect(checklist).not.toContain('conclusion `success`');
    const line53 = readFileSync(path.join(root, 'contributing/release/exact-archives.md'), 'utf8').split('\n').find(item => item.startsWith('The full profile is optional evidence.')) ?? '';
    expect(line53).toContain('`pnpm release:gate`');
    expect(line53).not.toContain('The `Release gate` run is the gate');
    const dossier = sectionOf('contributing/release/qualification.md', 'Release gate');
    for (const phrase of ['`pnpm release:gate`', 'informative', 'does not decide a release', '`49340610467`', '`49501830898`', '`49501847220`', '`49518990213`', '`49518968897`', '`release-gate-report.md`']) {
      expect(dossier, phrase).toContain(phrase);
    }
    expect(dossier).not.toContain('run by the `Release gate` workflow');
    const weekly = readFileSync(path.join(root, 'contributing/release/qualification.md'), 'utf8');
    expect(weekly).not.toContain('and the `Release gate` stays the only performance evidence a release requires');
    expect(weekly.split('\n')[249]).toBe('- The full profile is optional evidence. It is not a release gate.');
    const french = readFileSync(path.join(root, 'RELEASE.md'), 'utf8');
    const at = french.indexOf('Fusionner la pull request de release est une action de mainteneur');
    const gateAt = french.indexOf('pnpm release:gate');
    expect(gateAt, 'RELEASE.md names pnpm release:gate').toBeGreaterThanOrEqual(0);
    expect(gateAt).toBeLessThan(at);
    expect(french.slice(gateAt, at)).toContain('release-gate-report.md');
    expect(french.slice(gateAt, at)).toContain('verdict pass');
  });
});
