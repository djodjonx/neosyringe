import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

interface Measured extends Verdict {
  measures: number;
  ratios: number[];
  median: number | null;
}

interface Lib {
  ANALYSIS_BUDGET: Budget;
  LARGE_PROJECT: string;
  MIN_RUNS: number;
  factorOf(runs: readonly { ratio: number }[]): number | null;
  checkAnalysis(report: unknown, budget: Budget): Verdict;
  checkMeasures(measure: () => unknown, budget: Budget, options?: { runId?: number | null; max?: number }): Measured;
  documentProblems(budget: Budget, markdown: string): string[];
}

async function lib(): Promise<Lib> {
  expect(existsSync(libFile), 'scripts/ci/lib/analysis-budget.mjs exists').toBe(true);
  return (await import(pathToFileURL(libFile).href)) as Lib;
}

async function libMeasures(): Promise<Lib> {
  const loaded = await lib();
  expect(typeof loaded.checkMeasures, 'scripts/ci/lib/analysis-budget.mjs exports checkMeasures').toBe('function');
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

/** A `measure` that gives the next report of `steps` (a ratio, or a ready report, or an error to throw) and counts its calls. */
function sequence(large: string, steps: readonly (number | unknown[] | Error)[]): { measure: () => unknown; calls: () => number } {
  let calls = 0;
  return {
    calls: () => calls,
    measure: () => {
      const step = steps[calls];
      calls += 1;
      if (step === undefined) throw new Error('measure called more often than the test planned');
      if (step instanceof Error) throw step;
      return typeof step === 'number' ? reportAt(large, step) : step;
    },
  };
}

const soundBudget = (): Budget => budgetOf([1.8, 2.0, 2.1, 1.9, 2.05, 1.5, 1.6, 1.7], 2.1);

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

  it('the budget job is not continue-on-error', async () => {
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
    // The job runs on a pull request.
    const triggers = isRecord(workflow.on) ? workflow.on : {};
    expect(Object.keys(triggers)).toContain('pull_request');
    // Report-only while the budget holds fewer than eight runs; failing over the budget once it holds them.
    expect(check.run.includes('--report-only'), 'report-only exactly while the budget holds fewer than eight runs').toBe(ANALYSIS_BUDGET.runs.length < MIN_RUNS);
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const scripts = isRecord(manifest) && isRecord(manifest.scripts) ? manifest.scripts : {};
    expect(scripts['bench:analysis']).toBe('node tests/bench/analysis-cost.mjs');
  });

  it('a first measure within the factor passes with one measure', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    for (const first of [1.0, 2.1]) {
      const seq = sequence(LARGE_PROJECT, [first]);
      const verdict = checkMeasures(seq.measure, soundBudget());
      expect(verdict.failed, verdict.lines.join('\n')).toBe(false);
      expect(seq.calls()).toBe(1);
      expect(verdict.measures).toBe(1);
      expect(verdict.ratios).toEqual([first]);
      expect(verdict.median).toBe(first);
    }
  });

  it('over then a median within the factor passes and stops early', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    // 2.5 is over 2.10; mean of 2.5 and 1.5 is 2.0, within: stop at two measures.
    const seq = sequence(LARGE_PROJECT, [2.5, 1.5, 9, 9]);
    const verdict = checkMeasures(seq.measure, soundBudget());
    expect(verdict.failed, verdict.lines.join('\n')).toBe(false);
    expect(seq.calls()).toBe(2);
    expect(verdict.measures).toBe(2);
    expect(verdict.ratios).toEqual([2.5, 1.5]);
    expect(verdict.median).toBeCloseTo(2.0, 9);
    // The median is the middle value of three: 2.5, 2.4, 1.5 -> 2.4 is over, so a third measure is taken; 2.5, 2.4, 1.0 -> 2.4 over.
    const three = sequence(LARGE_PROJECT, [2.5, 2.4, 1.0, 9]);
    const third = checkMeasures(three.measure, soundBudget());
    expect(third.failed, third.lines.join('\n')).toBe(true);
    expect(three.calls()).toBe(4);
    // Two over then two within: the median of four (2.5, 2.4, 1.0, 1.0) is 1.7, within; the third measure alone (2.5, 2.4, 1.0) was over.
    const four = sequence(LARGE_PROJECT, [2.5, 2.4, 1.0, 1.0, 9]);
    const last = checkMeasures(four.measure, soundBudget());
    expect(last.failed, last.lines.join('\n')).toBe(false);
    expect(four.calls()).toBe(4);
    expect(last.median).toBeCloseTo(1.7, 9);
  });

  it('four measures over with the median over fail and never take a fifth', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    const seq = sequence(LARGE_PROJECT, [2.5, 2.6, 2.7, 2.8, 1.0, 1.0, 1.0]);
    const verdict = checkMeasures(seq.measure, soundBudget());
    expect(verdict.failed).toBe(true);
    expect(seq.calls()).toBe(4);
    expect(verdict.measures).toBe(4);
    expect(verdict.ratios).toEqual([2.5, 2.6, 2.7, 2.8]);
    expect(verdict.median).toBeCloseTo(2.65, 9);
    // A measure that is within in the first place is not repeated, whatever the cap.
    const capped = sequence(LARGE_PROJECT, [2.5, 2.6, 2.7]);
    const two = checkMeasures(capped.measure, soundBudget(), { max: 2 });
    expect(two.failed).toBe(true);
    expect(capped.calls()).toBe(2);
  });

  it('a median exactly at the factor passes and at factor + 0.01 fails', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    // factor 2.10: the mean of 2.0 and 2.2 is 2.1.
    const at = sequence(LARGE_PROJECT, [2.2, 2.0, 9, 9]);
    const passed = checkMeasures(at.measure, soundBudget());
    expect(passed.failed, passed.lines.join('\n')).toBe(false);
    expect(at.calls()).toBe(2);
    expect(passed.median).toBeCloseTo(2.1, 9);
    // The mean of 2.2 and 2.02 is 2.11 = factor + 0.01; the next two measures keep the median over.
    const over = sequence(LARGE_PROJECT, [2.2, 2.02, 2.11, 2.11, 1]);
    const failed = checkMeasures(over.measure, soundBudget());
    expect(failed.failed).toBe(true);
    expect(over.calls()).toBe(4);
    expect(failed.median).toBeCloseTo(2.11, 9);
    // A single measure at factor + 0.01 over the cap of one fails with that ratio.
    const one = checkMeasures(sequence(LARGE_PROJECT, [2.11]).measure, soundBudget(), { max: 1 });
    expect(one.failed).toBe(true);
    expect(one.median).toBeCloseTo(2.11, 9);
  });

  it('an unusable report or an unsound budget fails with its code after one measure', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    const good = reportAt(LARGE_PROJECT, 1.0);
    const cases: [string, unknown, Budget][] = [
      ['ANALYSIS_ROW_MISSING', good.filter((item) => item.project !== LARGE_PROJECT), soundBudget()],
      ['ANALYSIS_VALUE_INVALID', good.map((item) => (item.project === LARGE_PROJECT && item.binding === 'typescript-classic' ? { ...item, analysisMs: 0 } : item)), soundBudget()],
      ['ANALYSIS_REPORT_INVALID', { rows: [] }, soundBudget()],
      ['ANALYSIS_BUDGET_RUNS', reportAt(LARGE_PROJECT, 9), budgetOf([1.8, 2.0, 2.1], 2.1)],
      ['ANALYSIS_BUDGET_INVALID', reportAt(LARGE_PROJECT, 9), { runs: [...soundBudget().runs.slice(1), { runId: 1, nativeMs: 1, classicMs: 0, ratio: 1 }], factor: 2.1 }],
      ['ANALYSIS_BUDGET_FACTOR', reportAt(LARGE_PROJECT, 9), { ...soundBudget(), factor: 9 }],
    ];
    for (const [code, report, budget] of cases) {
      let calls = 0;
      const verdict = checkMeasures(() => {
        calls += 1;
        return report;
      }, budget);
      expect(verdict.failed, code).toBe(true);
      expect(verdict.lines.join('\n'), code).toContain(code);
      expect(calls, code).toBe(1);
    }
  });

  it('a later unusable report fails with its code and a later throw is rethrown', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    const noLarge = reportAt(LARGE_PROJECT, 1.0).filter((item) => item.project !== LARGE_PROJECT);
    const unusable = sequence(LARGE_PROJECT, [2.5, noLarge, 1.0]);
    const verdict = checkMeasures(unusable.measure, soundBudget());
    expect(verdict.failed).toBe(true);
    expect(verdict.lines.join('\n')).toContain('ANALYSIS_ROW_MISSING');
    expect(unusable.calls()).toBe(2);
    expect(verdict.ratios).toEqual([2.5]);
    const thrown = sequence(LARGE_PROJECT, [2.5, new Error('the bench died'), 1.0]);
    expect(() => checkMeasures(thrown.measure, soundBudget())).toThrow('the bench died');
    expect(thrown.calls()).toBe(2);
  });

  it('lines hold one ANALYSIS_RUN per measure and a verdict with every ratio and the median', async () => {
    const { checkMeasures, LARGE_PROJECT } = await libMeasures();
    const seq = sequence(LARGE_PROJECT, [2.5, 1.5]);
    const verdict = checkMeasures(seq.measure, soundBudget(), { runId: 77 });
    const runs = verdict.lines.filter((line) => line.startsWith('ANALYSIS_RUN '));
    expect(runs).toEqual([
      `ANALYSIS_RUN ${JSON.stringify({ runId: 77, nativeMs: 250, classicMs: 100, ratio: 2.5 })}`,
      `ANALYSIS_RUN ${JSON.stringify({ runId: 77, nativeMs: 150, classicMs: 100, ratio: 1.5 })}`,
    ]);
    const text = verdict.lines.filter((line) => !line.startsWith('ANALYSIS_RUN ')).join('\n');
    expect(text).toContain(LARGE_PROJECT);
    expect(text).toContain('2.50');
    expect(text).toContain('1.50');
    expect(text).toMatch(/median=2\.00/);
    expect(text).toMatch(/factor=2\.10/);
    // Without a run id the line says null; one measure gives one run line and a median of one.
    const single = checkMeasures(sequence(LARGE_PROJECT, [3.0]).measure, soundBudget(), { max: 1 });
    expect(single.lines.filter((line) => line.startsWith('ANALYSIS_RUN ')).length).toBe(1);
    expect(single.lines[0]).toContain('"runId":null');
    expect(single.lines.join('\n')).toMatch(/median=3\.00 of 1/);
  });

  it('the script on a report file over the factor exits 1 with the verdict of one measure', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT } = await lib();
    const factor = ANALYSIS_BUDGET.factor;
    if (factor === null) throw new Error('the stored budget has no factor');
    const dir = mkdtempSync(path.join(tmpdir(), 'analysis-budget-'));
    try {
      const file = path.join(dir, 'report.json');
      writeFileSync(file, JSON.stringify(reportAt(LARGE_PROJECT, factor + 1)));
      const result = spawnSync(process.execPath, [scriptFile, '--report', file], { encoding: 'utf8', env: { ...process.env, GITHUB_RUN_ID: '4242' } });
      expect(result.status, result.stdout + result.stderr).toBe(1);
      expect(result.stdout.match(/^ANALYSIS_RUN /gm)?.length).toBe(1);
      expect(result.stdout).toContain('"runId":4242');
      expect(result.stdout).toMatch(new RegExp(`${LARGE_PROJECT} native/classic ratio=${(factor + 1).toFixed(2)} median=${(factor + 1).toFixed(2)} of 1`));
      // A report within the factor passes, still on one measure.
      writeFileSync(file, JSON.stringify(reportAt(LARGE_PROJECT, 1)));
      const within = spawnSync(process.execPath, [scriptFile, '--report', file], { encoding: 'utf8' });
      expect(within.status, within.stdout + within.stderr).toBe(0);
      expect(within.stdout).toMatch(/median=1\.00 of 1/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the factor is 4.45 and the eight stored run ids are unchanged', async () => {
    const { ANALYSIS_BUDGET, LARGE_PROJECT, checkMeasures } = await libMeasures();
    expect(ANALYSIS_BUDGET.factor).toBe(4.45);
    expect(ANALYSIS_BUDGET.runs.map((stored) => stored.runId)).toEqual([
      156282557484, 156283856993, 156285198612, 156286356506, 156287340039, 156288457503, 156289473621, 156290689071,
    ]);
    // The stored budget gates through the re-measure: a noisy first measure (4.94) with calmer ones after it passes, a steady 4.46 fails.
    const noisy = sequence(LARGE_PROJECT, [4.94, 3.8, 9]);
    const passed = checkMeasures(noisy.measure, ANALYSIS_BUDGET);
    expect(passed.failed, passed.lines.join('\n')).toBe(false);
    expect(noisy.calls()).toBe(2);
    const steady = sequence(LARGE_PROJECT, [4.46, 4.46, 4.46, 4.46, 1]);
    expect(checkMeasures(steady.measure, ANALYSIS_BUDGET).failed).toBe(true);
    expect(steady.calls()).toBe(4);
  });

  it('the document states the re-measure rule and the sixteen runs verdict', () => {
    const markdown = readFileSync(docFile, 'utf8');
    const start = markdown.indexOf('## When it fails');
    expect(start, 'the document has the section "When it fails"').toBeGreaterThanOrEqual(0);
    const section = markdown.slice(start);
    expect(section).toMatch(/median/i);
    expect(section).toMatch(/early|as soon as/i);
    expect(section).toMatch(/4 measures/);
    expect(section).toMatch(/sixteen runs/i);
    expect(section).toMatch(/noise/i);
  });
});
