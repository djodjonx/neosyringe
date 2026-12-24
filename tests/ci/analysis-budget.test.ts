import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const libFile = path.join(root, 'scripts/ci/lib/analysis-budget.mjs');
const docFile = path.join(root, 'contributing/benchmarks/analysis-budget.md');
const workflowFile = path.join(root, '.github/workflows/benchmark.yml');

interface Run {
  runId: number;
  nativeMs: number;
  classicMs: number;
  ratio: number;
}

interface Budget {
  runs: Run[];
  factor: number | null;
}

interface Row {
  binding: string;
  project: string;
  files: number;
  analysisMs: number;
  compilerCalls: number;
  sessionOpenMs: number;
}

interface Verdict {
  failed: boolean;
  lines: string[];
}

interface Reports extends Verdict {
  ratios: number[];
  median: number | null;
  geomean: number | null;
  factor: number | null;
}

interface MachineReport {
  machine: string;
  index: number;
  measures: unknown[];
}

interface Lib {
  ANALYSIS_BUDGET: Budget;
  LARGE_PROJECT: string;
  MIN_RUNS: number;
  MACHINES: number;
  factorOf(runs: readonly { ratio: number }[]): number | null;
  checkAnalysis(report: unknown, budget: Budget): Verdict;
  measureMachine(index: number, bench?: () => unknown): MachineReport;
  checkReports(reports: readonly unknown[], budget: Budget): Reports;
  documentProblems(budget: Budget, markdown: string): string[];
}

async function lib(): Promise<Lib> {
  expect(existsSync(libFile), 'scripts/ci/lib/analysis-budget.mjs exists').toBe(true);
  return (await import(pathToFileURL(libFile).href)) as Lib;
}

async function libReports(): Promise<Lib> {
  const loaded = await lib();
  expect(typeof loaded.checkReports, 'scripts/ci/lib/analysis-budget.mjs exports checkReports').toBe('function');
  return loaded;
}

function run(runId: number, ratio: number): Run {
  return { runId, nativeMs: ratio * 100, classicMs: 100, ratio };
}

function budgetOf(ratios: number[], factor: number | null): Budget {
  return { runs: ratios.map((ratio, index) => run(1000 + index, ratio)), factor };
}

function row(binding: string, project: string, analysisMs: number): Row {
  return { binding, project, files: 2, analysisMs, compilerCalls: 10, sessionOpenMs: 1 };
}

/** A report whose large project has native = ratio × classic, beside rows that must not move the verdict. */
function reportAt(large: string, ratio: number): Row[] {
  return [
    row('typescript-classic', 'golden', 50),
    row('typescript-native', 'golden', 5000),
    row('typescript-classic', 'generated-100', 10),
    row('typescript-native', 'generated-100', 9000),
    row('typescript-classic', large, 100),
    row('typescript-native', large, ratio * 100),
  ];
}

const scriptFile = path.join(root, 'scripts/ci/analysis-budget.mjs');

/** The ratios of the CPU models of the probe: some machines are over 4.45 by themselves, the whole is under it. */
const MACHINE_RATIOS = [3.55, 3.67, 4.09, 4.17, 4.29, 4.54, 4.54, 4.54, 4.17, 4.17, 3.67, 4.54, 4.17, 4.54, 4.09, 3.67];
/** What the five processes of one machine move by. */
const JITTER = [0.95, 0.98, 1, 1.02, 1.05];

const mixedRatios = (scale = 1): number[][] => MACHINE_RATIOS.map((ratio) => JITTER.map((jitter) => ratio * jitter * scale));
const flatRatios = (ratio: number): number[][] => MACHINE_RATIOS.map(() => JITTER.map(() => ratio));

/** One report per machine, `ratios[machine][measure]` = native / classic of its large project. */
function reportsOf(large: string, ratios: number[][]): MachineReport[] {
  return ratios.map((machine, index) => ({ machine: `CPU model ${index + 1}`, index: index + 1, measures: machine.map((ratio) => reportAt(large, ratio)) }));
}

const geometricMean = (values: number[]): number => Math.exp(values.reduce((sum, value) => sum + Math.log(value), 0) / values.length);

function middleOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

/** Runs the script on a flat directory of `report-<index>.json` files, the layout of the workflow. A string is written as it is. */
function runReports(files: readonly (MachineReport | string)[]): { status: number | null; stdout: string; output: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'analysis-reports-'));
  try {
    files.forEach((file, at) => {
      const name = `report-${typeof file === 'string' ? at + 1 : file.index}.json`;
      writeFileSync(path.join(dir, existsSync(path.join(dir, name)) ? `copy-${at}-${name}` : name), typeof file === 'string' ? file : JSON.stringify(file));
    });
    return runScript(['--reports', dir]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runScript(args: string[], env: Record<string, string> = {}): { status: number | null; stdout: string; output: string } {
  const result = spawnSync(process.execPath, [scriptFile, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
}

/**
 * Runs the script with no option in a copy of its files, beside a bench that prints `rows`: the script and its library are the real ones,
 * only the bench, which takes a minute, is replaced.
 */
function runNoOption(rows: unknown[], env: Record<string, string> = {}): { status: number | null; stdout: string; output: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'analysis-no-option-'));
  try {
    const script = 'scripts/ci/analysis-budget.mjs';
    for (const file of [script, 'scripts/ci/lib/analysis-budget.mjs', 'tests/bench/lib/analysis-cost.mjs', 'tests/bench/lib/counting-view.mjs']) {
      cpSync(path.join(root, file), path.join(dir, file));
    }
    writeFileSync(path.join(dir, 'tests/bench/analysis-cost.mjs'), `process.stdout.write(${JSON.stringify(JSON.stringify(rows))});\n`);
    const result = spawnSync(process.execPath, [path.join(dir, script)], { encoding: 'utf8', env: { ...process.env, ...env } });
    return { status: result.status, stdout: result.stdout, output: result.stdout + result.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

describe('analysis budget', () => {
  it('the factor rounds up to 0.05 and keeps an exact multiple', async () => {
    const { factorOf } = await lib();
    expect(factorOf([run(1, 2.1)])).toBe(2.1);
    expect(factorOf([run(1, 2.101)])).toBe(2.15);
    expect(factorOf([run(1, 2.05)])).toBe(2.05);
    expect(factorOf([run(1, 2.051)])).toBe(2.1);
    expect(factorOf([run(1, 2.149)])).toBe(2.15);
    expect(factorOf([run(1, 3)])).toBe(3);
    // The max of the runs counts, in any order.
    expect(factorOf([run(1, 1.2), run(2, 2.101), run(3, 1.9), run(4, 2.0), run(5, 1.1)])).toBe(2.15);
    expect(factorOf([run(1, 2.101), run(2, 1.2)])).toBe(2.15);
    expect(factorOf([])).toBeNull();
  });

  it('the stored factor equals the one derived from the stored runs', async () => {
    const { ANALYSIS_BUDGET, factorOf } = await lib();
    expect(ANALYSIS_BUDGET.factor).toBe(factorOf(ANALYSIS_BUDGET.runs));
    for (const stored of ANALYSIS_BUDGET.runs) {
      expect(Number.isInteger(stored.runId) && stored.runId > 0, `run id ${stored.runId}`).toBe(true);
      expect(Math.abs(stored.ratio - stored.nativeMs / stored.classicMs), `ratio of run ${stored.runId}`).toBeLessThan(0.005);
    }
    expect(new Set(ANALYSIS_BUDGET.runs.map((stored) => stored.runId)).size).toBe(ANALYSIS_BUDGET.runs.length);
  });

  it('a report at factor passes and at factor + 0.01 fails', async () => {
    const { checkAnalysis, factorOf, LARGE_PROJECT } = await lib();
    const budget = budgetOf([1.8, 2.0, 2.1, 1.9, 2.05, 1.5, 1.6, 1.7], null);
    const factor = factorOf(budget.runs);
    expect(factor).toBe(2.1);
    const sound: Budget = { ...budget, factor };
    const at = checkAnalysis(reportAt(LARGE_PROJECT, 2.1), sound);
    expect(at.failed, at.lines.join('\n')).toBe(false);
    const below = checkAnalysis(reportAt(LARGE_PROJECT, 1.5), sound);
    expect(below.failed, below.lines.join('\n')).toBe(false);
    const above = checkAnalysis(reportAt(LARGE_PROJECT, 2.11), sound);
    expect(above.failed).toBe(true);
    expect(above.lines.join('\n')).toMatch(/2\.11/);
    expect(above.lines.join('\n')).toMatch(/2\.10/);
    // A factor that is not the one the runs give is refused: the budget is derived, not typed.
    const typed = checkAnalysis(reportAt(LARGE_PROJECT, 2.1), { ...budget, factor: 9 });
    expect(typed.failed).toBe(true);
    expect(typed.lines.join('\n')).toMatch(/factor/);
  });

  it('a budget with fewer than eight runs fails', async () => {
    const { checkAnalysis, LARGE_PROJECT, MIN_RUNS } = await lib();
    expect(MIN_RUNS).toBe(8);
    const seven = budgetOf([1.8, 2.0, 2.1, 1.9, 2.05, 1.5, 1.6], 2.1);
    const verdict = checkAnalysis(reportAt(LARGE_PROJECT, 1.0), seven);
    expect(verdict.failed).toBe(true);
    expect(verdict.lines.join('\n')).toMatch(/at least 8 runs/);
    const none = checkAnalysis(reportAt(LARGE_PROJECT, 1.0), { runs: [], factor: null });
    expect(none.failed).toBe(true);
    const eight = checkAnalysis(reportAt(LARGE_PROJECT, 1.0), budgetOf([1.8, 2.0, 2.1, 1.9, 2.05, 1.5, 1.6, 1.7], 2.1));
    expect(eight.failed, eight.lines.join('\n')).toBe(false);
  });

  it('a missing or invalid row fails with a message', async () => {
    const { checkAnalysis, LARGE_PROJECT } = await lib();
    const budget = budgetOf([1.8, 2.0, 2.1, 1.9, 2.05, 1.5, 1.6, 1.7], 2.1);
    const failure = (report: unknown): string => {
      const verdict = checkAnalysis(report, budget);
      expect(verdict.failed, JSON.stringify(report)).toBe(true);
      const text = verdict.lines.join('\n');
      expect(text.length).toBeGreaterThan(0);
      return text;
    };
    const good = reportAt(LARGE_PROJECT, 1.0);
    expect(checkAnalysis(good, budget).failed).toBe(false);

    // No large-project row: the name is exact, a smaller generated project does not stand in for it.
    const noLarge = failure(good.filter((item) => item.project !== LARGE_PROJECT));
    expect(noLarge).toMatch(/ANALYSIS_ROW_MISSING/);
    expect(noLarge).toContain(LARGE_PROJECT);
    // No native row, no classic row.
    const noNative = failure(good.filter((item) => !(item.project === LARGE_PROJECT && item.binding === 'typescript-native')));
    expect(noNative).toMatch(/ANALYSIS_ROW_MISSING/);
    expect(noNative).toContain('typescript-native');
    const noClassic = failure(good.filter((item) => !(item.project === LARGE_PROJECT && item.binding === 'typescript-classic')));
    expect(noClassic).toMatch(/ANALYSIS_ROW_MISSING/);
    expect(noClassic).toContain('typescript-classic');
    // Classic analysisMs 0.
    const zero = failure(good.map((item) => (item.project === LARGE_PROJECT && item.binding === 'typescript-classic' ? { ...item, analysisMs: 0 } : item)));
    expect(zero).toMatch(/ANALYSIS_VALUE_INVALID/);
    expect(zero).toContain('typescript-classic');
    // Non-finite values: a JSON report writes them as null, a live one holds NaN or Infinity.
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, null, 'fast']) {
      const text = failure(good.map((item) => (item.project === LARGE_PROJECT && item.binding === 'typescript-native' ? { ...item, analysisMs: bad } : item)));
      expect(text).toMatch(/ANALYSIS_VALUE_INVALID/);
      expect(text).toContain('typescript-native');
    }
    expect(failure(null)).toMatch(/ANALYSIS_REPORT_INVALID/);
    expect(failure({ rows: [] })).toMatch(/ANALYSIS_REPORT_INVALID/);
  });

  it('the stored budget holds eight runs and gates the real ratio', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT, MIN_RUNS, checkAnalysis } = await lib();
    // A budget with fewer runs turns the job into a report: the pull request must not merge in that state.
    expect(ANALYSIS_BUDGET.runs.length, 'runs stored in scripts/ci/lib/analysis-budget.mjs').toBeGreaterThanOrEqual(MIN_RUNS);
    const factor = ANALYSIS_BUDGET.factor;
    if (factor === null) throw new Error('the stored budget has no factor');
    // The user does not accept a native analysis five times the classic one.
    expect(factor).toBeLessThanOrEqual(5);
    const at = checkAnalysis(reportAt(LARGE_PROJECT, factor), ANALYSIS_BUDGET);
    expect(at.failed, at.lines.join('\n')).toBe(false);
    expect(checkAnalysis(reportAt(LARGE_PROJECT, factor + 0.01), ANALYSIS_BUDGET).failed).toBe(true);
  });

  it('the document lists every run id of the budget', async () => {
    const { ANALYSIS_BUDGET, documentProblems } = await lib();
    expect(existsSync(docFile), 'contributing/benchmarks/analysis-budget.md exists').toBe(true);
    const markdown = readFileSync(docFile, 'utf8');
    expect(markdown).toContain('Do not raise it');
    expect(documentProblems(ANALYSIS_BUDGET, markdown)).toEqual([]);
    // A run the document does not list, and a document without the rule, are problems.
    const budget = budgetOf([1.8, 2.0], 2.0);
    const listed = `Do not raise it.\n| ${budget.runs[0].runId} | x |\n`;
    expect(documentProblems(budget, listed).join('\n')).toContain(String(budget.runs[1].runId));
    expect(documentProblems(budget, `${budget.runs.map((item) => item.runId).join(' ')}`).join('\n')).toMatch(/Do not raise it/);
    expect(documentProblems(budget, `Do not raise it.\n${budget.runs.map((item) => `| ${item.runId} |`).join('\n')}`)).toEqual([]);
  });

  it('the benchmark workflow runs every night and by hand only', () => {
    const workflow: unknown = parse(readFileSync(workflowFile, 'utf8'));
    if (!isRecord(workflow) || !isRecord(workflow.on)) throw new Error('benchmark.yml has no triggers');
    expect(Object.keys(workflow.on).sort()).toEqual(['schedule', 'workflow_dispatch']);
    const crons = Array.isArray(workflow.on.schedule) ? workflow.on.schedule.filter(isRecord) : [];
    expect(crons).toHaveLength(1);
    const fields = String(crons[0]?.cron).split(' ');
    expect(fields).toHaveLength(5);
    const [minute, hour, ...days] = fields;
    // Not on the hour, where GitHub delays scheduled runs.
    expect(minute).toMatch(/^([1-9]|[1-5][0-9])$/);
    expect(hour).toMatch(/^([0-9]|1[0-9]|2[0-3])$/);
    expect(days).toEqual(['*', '*', '*']);
  });

  it('the budget job is not continue-on-error and runs nightly or by hand', async () => {
    const { ANALYSIS_BUDGET, MIN_RUNS } = await lib();
    const workflow: unknown = parse(readFileSync(workflowFile, 'utf8'));
    if (!isRecord(workflow) || !isRecord(workflow.jobs)) throw new Error('benchmark.yml has no jobs');
    const jobs = Object.values(workflow.jobs).filter(isRecord);
    const job = jobs.find((item) => item.name === 'Analysis budget');
    if (job === undefined) throw new Error('benchmark.yml has no job named Analysis budget');
    expect(job['continue-on-error']).toBeUndefined();
    const steps = Array.isArray(job.steps) ? job.steps.filter(isRecord) : [];
    for (const step of steps) expect(step['continue-on-error'], String(step.name)).toBeUndefined();
    const check = steps.find((step) => typeof step.run === 'string' && step.run.includes('scripts/ci/analysis-budget.mjs'));
    if (check === undefined || typeof check.run !== 'string') throw new Error('the job has no step that runs scripts/ci/analysis-budget.mjs');
    // The job runs every night and by hand.
    const triggers = isRecord(workflow.on) ? workflow.on : {};
    expect(Object.keys(triggers)).toEqual(expect.arrayContaining(['schedule', 'workflow_dispatch']));
    // Report-only while the budget holds fewer than eight runs; failing over the budget once it holds them.
    expect(check.run.includes('--report-only'), 'report-only exactly while the budget holds fewer than eight runs').toBe(ANALYSIS_BUDGET.runs.length < MIN_RUNS);
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const scripts = isRecord(manifest) && isRecord(manifest.scripts) ? manifest.scripts : {};
    expect(scripts['bench:analysis']).toBe('node tests/bench/analysis-cost.mjs');
  });

  it('sixteen machines measure and the verdict job needs them and always runs', async () => {
    const { MACHINES } = await lib();
    const source = readFileSync(workflowFile, 'utf8');
    const workflow: unknown = parse(source);
    if (!isRecord(workflow) || !isRecord(workflow.jobs)) throw new Error('benchmark.yml has no jobs');
    const jobs = Object.entries(workflow.jobs).flatMap(([key, value]) => (isRecord(value) ? [{ key, value }] : []));
    const measure = jobs.find((item) => item.value.name === 'Analysis measure');
    expect(measure, 'benchmark.yml has a job named Analysis measure').toBeDefined();
    const verdict = jobs.find((item) => item.value.name === 'Analysis budget');
    if (measure === undefined || verdict === undefined) throw new Error('benchmark.yml misses a job');
    const stepsOf = (job: Record<string, unknown>) => (Array.isArray(job.steps) ? job.steps.filter(isRecord) : []);
    const stepUsing = (job: Record<string, unknown>, action: string): Record<string, unknown> => {
      const step = stepsOf(job).find((item) => typeof item.uses === 'string' && item.uses.startsWith(`${action}@`));
      expect(step, `a step uses ${action}`).toBeDefined();
      return step !== undefined && isRecord(step.with) ? step.with : {};
    };
    const commands = (job: Record<string, unknown>) => stepsOf(job).flatMap((step) => (typeof step.run === 'string' ? [step.run] : []));

    const strategy = isRecord(measure.value.strategy) ? measure.value.strategy : {};
    expect(strategy['fail-fast']).toBe(false);
    expect(strategy.matrix).toEqual({ machine: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16] });
    expect(MACHINES).toBe(16);
    const comments = source
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('#'))
      .join(' ');
    for (const fact of [/\b16 machines\b/, /\b5 fresh bench processes\b/, /\b80 ratios\b/]) expect(comments).toMatch(fact);
    expect(measure.value['continue-on-error']).toBeUndefined();
    for (const step of stepsOf(measure.value)) expect(step['continue-on-error'], String(step.name)).toBeUndefined();
    expect(commands(measure.value)).toContain('node scripts/ci/analysis-budget.mjs --measure ${{ matrix.machine }} --out report-${{ matrix.machine }}.json');
    expect(stepUsing(measure.value, 'actions/upload-artifact')).toMatchObject({
      name: 'analysis-report-${{ matrix.machine }}',
      path: 'report-${{ matrix.machine }}.json',
      overwrite: true,
    });

    expect([verdict.value.needs].flat()).toEqual([measure.key]);
    expect(verdict.value.if).toBe('always()');
    const download = stepUsing(verdict.value, 'actions/download-artifact');
    expect(download).toMatchObject({ pattern: 'analysis-report-*', 'merge-multiple': true });
    expect(download.name, 'every report, never one artifact by name').toBeUndefined();
    expect(commands(verdict.value)).toContain(`node scripts/ci/analysis-budget.mjs --reports ${String(download.path)}`);

    // Third-party actions are pinned by commit.
    for (const step of [...stepsOf(measure.value), ...stepsOf(verdict.value)]) {
      if (typeof step.uses === 'string' && !step.uses.startsWith('./')) expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it('a machine report holds its model, index and five bench runs', async () => {
    const { measureMachine, LARGE_PROJECT } = await lib();
    expect(typeof measureMachine, 'scripts/ci/lib/analysis-budget.mjs exports measureMachine').toBe('function');
    let calls = 0;
    const report = measureMachine(7, () => {
      calls += 1;
      return reportAt(LARGE_PROJECT, calls);
    });
    expect(calls).toBe(5);
    expect(report).toEqual({ machine: cpus()[0].model, index: 7, measures: [1, 2, 3, 4, 5].map((ratio) => reportAt(LARGE_PROJECT, ratio)) });
    expect(() =>
      measureMachine(1, () => {
        throw new Error('the bench died');
      }),
    ).toThrow('the bench died');
    // An index outside 1..16, or no file to write, is refused before any bench run.
    for (const args of [['--measure', '0', '--out', 'x.json'], ['--measure', '17', '--out', 'x.json'], ['--measure', '1.5', '--out', 'x.json'], ['--measure', '1']]) {
      const refused = runScript(args);
      expect(refused.status, args.join(' ')).toBe(2);
      expect(refused.output).toContain('ANALYSIS_USAGE');
      expect(refused.output).toContain('--measure <1..16>');
    }
  });

  it('mixed machines under the factor pass and the same with native x 1.2 fail', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT, checkReports } = await libReports();
    // Some machines are over the factor by themselves.
    expect(Math.max(...MACHINE_RATIOS)).toBeGreaterThan(4.45);
    const ratios = mixedRatios().flat();
    const passed = checkReports(reportsOf(LARGE_PROJECT, mixedRatios()), ANALYSIS_BUDGET);
    expect(passed.failed, passed.lines.join('\n')).toBe(false);
    expect(passed.ratios).toHaveLength(80);
    expect(passed.geomean).toBeCloseTo(geometricMean(ratios), 9);
    expect(passed.median).toBeCloseTo(middleOf(ratios), 9);
    expect(passed.factor).toBe(4.45);
    const failed = checkReports(reportsOf(LARGE_PROJECT, mixedRatios(1.2)), ANALYSIS_BUDGET);
    expect(failed.failed).toBe(true);
    expect(failed.geomean).toBeCloseTo(geometricMean(ratios) * 1.2, 9);

    const within = runReports(reportsOf(LARGE_PROJECT, mixedRatios()));
    expect(within.status, within.output).toBe(0);
    const over = runReports(reportsOf(LARGE_PROJECT, mixedRatios(1.2)));
    expect(over.status, over.output).toBe(1);
    const shown = /geomean=(\d+\.\d{4}) /.exec(over.stdout);
    expect(Number(shown?.[1])).toBeGreaterThan(4.45);
  });

  it('a value equal to the factor passes and just above fails on 80 ratios', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT, checkReports } = await libReports();
    const verdictOf = (ratios: number[][]) => checkReports(reportsOf(LARGE_PROJECT, ratios), ANALYSIS_BUDGET);
    const at = verdictOf(flatRatios(4.45));
    expect(at.failed, at.lines.join('\n')).toBe(false);
    expect(at.ratios).toHaveLength(80);
    expect(verdictOf(flatRatios(4.45001)).failed).toBe(true);
    // The compared value is the geometric mean: not the median, not the arithmetic mean.
    const split = (first: number, second: number, count: number) => mixedRatios().map((machine, m) => machine.map((_, n) => (m * 5 + n < count ? first : second)));
    expect(verdictOf(split(4.4, 4.6, 41)).failed, 'median 4.4, geometric mean over').toBe(true);
    expect(verdictOf(split(4.5, 4.2, 41)).failed, 'median 4.5, geometric mean under').toBe(false);
    expect(verdictOf(split(3, 6, 40)).failed, 'arithmetic mean 4.5, geometric mean under').toBe(false);
  });

  it('a first low measure does not end the run and all 80 count', async () => {
    const loaded = await libReports();
    const { ANALYSIS_BUDGET, LARGE_PROJECT, checkReports } = loaded;
    // The replaced rule stopped on a first measure within the factor.
    const lowFirst = flatRatios(4.7);
    lowFirst[0][0] = 1;
    const verdict = checkReports(reportsOf(LARGE_PROJECT, lowFirst), ANALYSIS_BUDGET);
    expect(verdict.ratios).toHaveLength(80);
    expect(verdict.ratios[0]).toBe(1);
    expect(verdict.failed, verdict.lines.join('\n')).toBe(true);
    // The very last ratio moves the verdict.
    const lastHigh = flatRatios(4.4);
    expect(checkReports(reportsOf(LARGE_PROJECT, lastHigh), ANALYSIS_BUDGET).failed).toBe(false);
    lastHigh[15][4] = 12;
    expect(checkReports(reportsOf(LARGE_PROJECT, lastHigh), ANALYSIS_BUDGET).failed).toBe(true);
    expect('checkMeasures' in loaded).toBe(false);
    expect('MAX_MEASURES' in loaded).toBe(false);
  });

  it('fifteen machines or four measures give no verdict', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT, checkReports } = await libReports();
    // Far over the factor: a verdict given on fewer or spoiled measures would show.
    const full = () => reportsOf(LARGE_PROJECT, flatRatios(6));
    const noVerdict = (label: string, reports: unknown[], codes: string[], budget: Budget = ANALYSIS_BUDGET) => {
      const verdict = checkReports(reports, budget);
      expect(verdict.failed, label).toBe(true);
      expect(verdict.geomean, label).toBeNull();
      expect(verdict.median, label).toBeNull();
      const text = verdict.lines.join('\n');
      for (const code of codes) expect(text, label).toContain(code);
      expect(text, label).not.toContain('geomean=');
    };
    const change = (index: number, patch: Record<string, unknown>) => full().map((report) => (report.index === index ? { ...report, ...patch } : report));
    noVerdict('none', [], ['ANALYSIS_MACHINE_MISSING']);
    noVerdict('15 machines', full().slice(1), ['ANALYSIS_MACHINE_MISSING']);
    noVerdict('a machine twice', [...full(), full()[4]], ['ANALYSIS_MACHINE_DUPLICATE']);
    noVerdict('16 reports, one index twice', change(3, { index: 2 }), ['ANALYSIS_MACHINE_DUPLICATE', 'ANALYSIS_MACHINE_MISSING']);
    const measures = full()[0].measures;
    noVerdict('4 measures', change(1, { measures: measures.slice(1) }), ['ANALYSIS_MEASURES_MISSING']);
    noVerdict('6 measures', change(1, { measures: [...measures, measures[0]] }), ['ANALYSIS_MEASURES_MISSING']);
    noVerdict('a 17th machine', [...full(), { ...full()[0], index: 17 }], ['ANALYSIS_REPORT_INVALID']);
    for (const index of [0, 1.5, '1']) noVerdict(`index ${index}`, change(1, { index }), ['ANALYSIS_REPORT_INVALID']);
    noVerdict('no model', change(1, { machine: undefined }), ['ANALYSIS_REPORT_INVALID']);
    noVerdict('measures not a list', change(1, { measures: {} }), ['ANALYSIS_REPORT_INVALID']);
    noVerdict('a report that is null', [...full().slice(1), null], ['ANALYSIS_REPORT_INVALID']);

    const spoiled = (patch: (row: Row) => Row[]) => {
      const rows = reportAt(LARGE_PROJECT, 6).flatMap((item) => (item.project === LARGE_PROJECT ? patch(item) : [item]));
      return change(16, { measures: [...measures.slice(1), rows] });
    };
    noVerdict('no large row', spoiled(() => []), ['ANALYSIS_ROW_MISSING']);
    for (const binding of ['typescript-native', 'typescript-classic']) {
      for (const analysisMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
        noVerdict(`${binding} ${analysisMs}`, spoiled((item) => [item.binding === binding ? { ...item, analysisMs } : item]), ['ANALYSIS_VALUE_INVALID']);
      }
    }
    noVerdict('7 runs', full(), ['ANALYSIS_BUDGET_RUNS'], { runs: ANALYSIS_BUDGET.runs.slice(1), factor: 4.45 });
    noVerdict('a typed factor', full(), ['ANALYSIS_BUDGET_FACTOR'], { runs: ANALYSIS_BUDGET.runs, factor: 9 });

    const refused = (label: string, result: { status: number | null; stdout: string; output: string }, code: string) => {
      expect(result.status, `${label}: ${result.output}`).toBe(1);
      expect(result.output, label).toContain(code);
      expect(result.output, label).not.toContain('geomean=');
    };
    const good = reportsOf(LARGE_PROJECT, flatRatios(1));
    refused('15 files', runReports(good.slice(1)), 'ANALYSIS_MACHINE_MISSING');
    refused('empty directory', runReports([]), 'ANALYSIS_MACHINE_MISSING');
    refused('a machine twice', runReports([...good, good[0]]), 'ANALYSIS_MACHINE_DUPLICATE');
    refused('a file that is not JSON', runReports([...good.slice(0, 15), '{']), 'ANALYSIS_REPORT_INVALID');
    refused('missing directory', runScript(['--reports', path.join(tmpdir(), 'analysis-reports-absent', 'none')]), 'ANALYSIS_MACHINE_MISSING');
    refused('no directory', runScript(['--reports']), 'ANALYSIS_MACHINE_MISSING');
  });

  it('the script prints each machine, each ratio and the compared value', async () => {
    const { LARGE_PROJECT } = await libReports();
    const ratios = MACHINE_RATIOS.map((ratio) => [ratio - 0.05, ratio - 0.02, ratio, ratio + 0.02, ratio + 0.05]);
    const reports = reportsOf(LARGE_PROJECT, ratios);
    const result = runReports(reports);
    expect(result.status, result.output).toBe(0);
    const lines = result.stdout.trim().split('\n');
    const four = (value: number) => value.toFixed(4);
    const expected = ratios.map((machine, index) => {
      const native = machine.map((ratio) => (ratio * 100).toFixed(3)).join(',');
      return `machine ${index + 1} CPU model ${index + 1} ratio=${machine.map(four).join(',')} native=${native} classic=100.000,100.000,100.000,100.000,100.000`;
    });
    const all = ratios.flat();
    const value = geometricMean(all);
    expected.push(
      `${LARGE_PROJECT} native/classic ratio=${all.map(four).join(',')} geomean=${four(value)} median=${four(middleOf(all))} of 80 factor=4.45 diff=${four(value - 4.45)}`,
    );
    expect(lines).toEqual(expected);
    // Four decimals: 4.4526 is not printed as 4.45.
    const close = runReports(reportsOf(LARGE_PROJECT, flatRatios(4.4526)));
    expect(close.status, close.output).toBe(1);
    expect(close.stdout).toContain('geomean=4.4526 median=4.4526 of 80 factor=4.45 diff=0.0026');
  });

  it('one report by hand says it is not the CI verdict', async () => {
    const { LARGE_PROJECT } = await libReports();
    const dir = mkdtempSync(path.join(tmpdir(), 'analysis-budget-'));
    try {
      const file = path.join(dir, 'report.json');
      writeFileSync(file, JSON.stringify(reportAt(LARGE_PROJECT, 5.45)));
      const over = runScript(['--report', file], { GITHUB_RUN_ID: '4242' });
      expect(over.status, over.output).toBe(1);
      expect(over.stdout).toContain('one machine is not the CI verdict');
      expect(over.stdout).toContain(`ANALYSIS_RUN ${JSON.stringify({ runId: 4242, nativeMs: 545, classicMs: 100, ratio: 5.45 })}`);
      expect(over.stdout).toContain(`${LARGE_PROJECT} native/classic ratio=5.45 factor=4.45 diff=1.00`);
      // --report-only checks no budget and is not changed.
      const only = runScript(['--report', file, '--report-only']);
      expect(only.status, only.output).toBe(0);
      expect(only.stdout).toContain('report-only: no budget checked, ratio=5.45');
      writeFileSync(file, JSON.stringify(reportAt(LARGE_PROJECT, 1)));
      const within = runScript(['--report', file]);
      expect(within.status, within.output).toBe(0);
      expect(within.stdout).toContain('one machine is not the CI verdict');
      writeFileSync(file, JSON.stringify([]));
      const unreadable = runScript(['--report', file]);
      expect(unreadable.status, unreadable.output).toBe(1);
      expect(unreadable.output).toContain('ANALYSIS_ROW_MISSING');
      // With no option the measure of this machine is only printed: 5.45 is over the factor and does not fail.
      const bare = runNoOption(reportAt(LARGE_PROJECT, 5.45), { GITHUB_RUN_ID: '4242' });
      expect(bare.status, bare.output).toBe(0);
      expect(bare.stdout).toContain(`ANALYSIS_RUN ${JSON.stringify({ runId: 4242, nativeMs: 545, classicMs: 100, ratio: 5.45 })}`);
      expect(bare.stdout).toContain('one machine is not the CI verdict');
      expect(bare.stdout, 'no budget is checked').not.toContain('factor=');
      const bareUnreadable = runNoOption([]);
      expect(bareUnreadable.status, bareUnreadable.output).toBe(1);
      expect(bareUnreadable.stdout).toContain('ANALYSIS_ROW_MISSING');
      expect(bareUnreadable.stdout).toContain('one machine is not the CI verdict');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the factor 4.45 and the eight runs gate the 80 ratios', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT, checkReports } = await libReports();
    expect(ANALYSIS_BUDGET.factor).toBe(4.45);
    expect(ANALYSIS_BUDGET.runs.map((stored) => stored.runId)).toEqual([
      156282557484, 156283856993, 156285198612, 156286356506, 156287340039, 156288457503, 156289473621, 156290689071,
    ]);
    const at = checkReports(reportsOf(LARGE_PROJECT, flatRatios(4.45)), ANALYSIS_BUDGET);
    expect(at.failed, at.lines.join('\n')).toBe(false);
    expect(at.ratios).toHaveLength(80);
    expect(checkReports(reportsOf(LARGE_PROJECT, flatRatios(4.46)), ANALYSIS_BUDGET).failed).toBe(true);
  });

  it('the document measures the shipped --no-golden on run 51193367333', () => {
    // The document wraps its lines.
    const markdown = readFileSync(docFile, 'utf8').replace(/\s+/g, ' ');
    const start = markdown.indexOf('## Why 16 x 5, without the golden part');
    expect(start, 'the document has the section "Why 16 x 5, without the golden part"').toBeGreaterThanOrEqual(0);
    const section = markdown.slice(start, markdown.indexOf('## When it fails'));
    // The paired measure of the shipped option, and what it does not show.
    for (const fact of [
      /shipped `--no-golden` was measured in run 51193367333: main `a20dd0f5`, 12 runners, paired/,
      /4\.124 with the golden part and 4\.066 without it/,
      /-1\.4 % \+- 1\.3 % \(mean \+- standard error\)/,
      /noise between processes is 0\.087 against 0\.054 \(log sd\)/,
      /no clear shift/,
      /about one standard error/,
      /a small drop is not excluded/,
    ]) {
      expect(section).toMatch(fact);
    }
    // The second probe parsed the golden configs: it is not the shipped option.
    expect(section).toMatch(/\| golden configs parsed, not measured \| 4\.253 \| 0\.048 \| 7 s \| \+1\.7 %/);
    expect(section).toMatch(/6 with golden configs parsed, not measured/);
    expect(section).toMatch(/Resampling this probe[^.]*golden configs parsed, not measured/);
    expect(markdown).not.toMatch(/\| none \| 4\.253/);
    expect(markdown).not.toMatch(/with no golden part/i);
    expect(markdown).not.toMatch(/is not lower/i);
    expect(markdown).not.toMatch(/is not looser/i);
    expect(markdown.split('+1.7 %'), '+1.7 % is in the row of the second probe only').toHaveLength(2);
  });

  it('the document says the check runs every night and what is lost', () => {
    // The document wraps its lines.
    const markdown = readFileSync(docFile, 'utf8').replace(/\s+/g, ' ');
    expect(markdown).toContain('A slower analysis is seen the next morning, not on the pull request');
    expect(markdown).toContain('every night');
    expect(markdown).toContain('`workflow_dispatch`');
    expect(markdown).not.toContain('CI fails a pull request');
    expect(markdown).not.toContain('on every pull request');
  });

  it('the document states the sixteen machines rule', () => {
    const markdown = readFileSync(docFile, 'utf8');
    const start = markdown.indexOf('## When it fails');
    expect(start, 'the document has the section "When it fails"').toBeGreaterThanOrEqual(0);
    const section = markdown.slice(start);
    expect(section).toMatch(/16 machines/);
    expect(section).toMatch(/80 ratios/);
    expect(section).toMatch(/geometric mean/i);
    for (const code of ['MACHINE_MISSING', 'MACHINE_DUPLICATE', 'MEASURES_MISSING', 'REPORT_INVALID', 'ROW_MISSING', 'VALUE_INVALID', 'BUDGET_RUNS', 'BUDGET_FACTOR']) {
      expect(section).toContain(`ANALYSIS_${code}`);
    }
    expect(section).toContain('one machine is not the CI verdict');
    // CI measures the generated project only.
    const measures = markdown.slice(markdown.indexOf('## What it measures'), markdown.indexOf('## Budget'));
    expect(measures).toContain('--json --no-golden');
    // The measured reason for 16 x 5, and its limit.
    for (const fact of [/6975P-C \| 3\.55/, /EPYC 7763 \| 4\.54/, /0\.081/, /51093749301/, /24 runners/, /16 x 5/, /many EPYC 7763/]) {
      expect(markdown).toMatch(fact);
    }
    // The second probe, with the golden configs parsed and not measured: its figures and the designs resampled from it.
    for (const fact of [
      /51147585010/,
      /4\.181 \| 0\.085 \| 169 s/,
      /4\.000 \| 0\.070 \| 31 s/,
      /4\.253 \| 0\.048 \| 7 s/,
      /16 x 5 \| 0 % \| 0\.09 % \| 2\.1 %/,
      /stored runs were made with the golden part/i,
    ]) {
      expect(markdown).toMatch(fact);
    }
    // The former design is not the current one, and the rule replaced before it is gone.
    expect(markdown).not.toMatch(/Hence 12 x 3|\b12 machines\b|\b36 (such )?ratios|1\.\.12|exactly 3 measures/);
    expect(markdown).not.toMatch(/measured again|re-measure|early stop|4 measures/i);
  });
});
