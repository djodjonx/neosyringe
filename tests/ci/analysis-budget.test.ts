import { existsSync, readFileSync } from 'node:fs';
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

interface Lib {
  ANALYSIS_BUDGET: Budget;
  LARGE_PROJECT: string;
  MIN_RUNS: number;
  factorOf(runs: readonly { ratio: number }[]): number | null;
  checkAnalysis(report: unknown, budget: Budget): Verdict;
  documentProblems(budget: Budget, markdown: string): string[];
}

async function lib(): Promise<Lib> {
  expect(existsSync(libFile), 'scripts/ci/lib/analysis-budget.mjs exists').toBe(true);
  return (await import(pathToFileURL(libFile).href)) as Lib;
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
});
