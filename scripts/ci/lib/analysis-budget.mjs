// The analysis budget: native `analysisMs` over classic `analysisMs` on the large project, at most `factor`.
// Used by scripts/ci/analysis-budget.mjs and tests/ci/analysis-budget.test.ts. The runs behind the factor are in
// contributing/benchmarks/analysis-budget.md.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LARGE_PROJECT } from '../../../tests/bench/lib/analysis-cost.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export { LARGE_PROJECT };
export const NATIVE = 'typescript-native';
export const CLASSIC = 'typescript-classic';
/** A budget holds at least this many runs. */
export const MIN_RUNS = 8;

// The runs of the job `Analysis budget` on pull request #365, one per `gh run rerun --job <id>` (never `gh workflow run`, never a local run):
// `{ runId, nativeMs, classicMs, ratio }` where ratio = nativeMs / classicMs on the row `LARGE_PROJECT`, copied from the `ANALYSIS_RUN` line of the job log.
// The attempts of one workflow run share its id (the `ANALYSIS_RUN` line prints it as runId), so `runId` here is the id of the job of each attempt,
// the `<id>` of `gh run rerun --job`: it is the one id that tells the runs apart.
// `factor` = the max ratio, rounded to hundredths then UP to 0.05 (`factorOf`). It is derived: a test refuses a factor that the runs do not give.
// Eight runs of the Benchmark run 50647899152 (head aa86eeeb, on main f662a2a8); the runs measured before the grouped reads were discarded.
// Do not raise it. A change that lowers the ratio records new runs here and in the document.
export const ANALYSIS_BUDGET = Object.freeze({
  runs: Object.freeze([
    { runId: 156282557484, nativeMs: 645.781, classicMs: 146.546, ratio: 4.4067 },
    { runId: 156283856993, nativeMs: 523.766, classicMs: 133.827, ratio: 3.9138 },
    { runId: 156285198612, nativeMs: 440.368, classicMs: 113.996, ratio: 3.8631 },
    { runId: 156286356506, nativeMs: 348.712, classicMs: 83.67, ratio: 4.1678 },
    { runId: 156287340039, nativeMs: 465.144, classicMs: 130.702, ratio: 3.5589 },
    { runId: 156288457503, nativeMs: 342.631, classicMs: 99.951, ratio: 3.428 },
    { runId: 156289473621, nativeMs: 513.278, classicMs: 127.636, ratio: 4.0215 },
    { runId: 156290689071, nativeMs: 606.646, classicMs: 157.009, ratio: 3.8638 },
  ]),
  factor: 4.45,
});

/** The factor the runs give: the max ratio, rounded to hundredths then UP to 0.05 (2.10 -> 2.10, 2.101 -> 2.15). `null` for no run. */
export function factorOf(runs) {
  if (runs.length === 0) return null;
  const max = Math.max(...runs.map((run) => run.ratio));
  // The 1e-9 keeps a ratio that is an exact multiple (2.1 * 100 = 210.00000000000003) on its own step.
  const hundredths = Math.ceil(max * 100 - 1e-9);
  return (Math.ceil(hundredths / 5) * 5) / 100;
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/**
 * Reads the large project of a report: the two analysis times, or the problems that keep them from being read.
 * The row of the large project is the one named `LARGE_PROJECT` exactly.
 */
export function readLarge(report) {
  if (!Array.isArray(report)) return { problems: ['ANALYSIS_REPORT_INVALID: the report is not an array of rows'] };
  const problems = [];
  const times = {};
  for (const binding of [NATIVE, CLASSIC]) {
    const found = report.find((row) => typeof row === 'object' && row !== null && row.binding === binding && row.project === LARGE_PROJECT);
    if (found === undefined) {
      problems.push(`ANALYSIS_ROW_MISSING: no ${binding} row for ${LARGE_PROJECT}`);
      continue;
    }
    if (!isNumber(found.analysisMs)) {
      problems.push(`ANALYSIS_VALUE_INVALID: ${binding} analysisMs of ${LARGE_PROJECT} must be a finite number, got ${String(found.analysisMs)}`);
    } else if (binding === CLASSIC && found.analysisMs <= 0) {
      problems.push(`ANALYSIS_VALUE_INVALID: ${binding} analysisMs of ${LARGE_PROJECT} must be above 0, got ${found.analysisMs}`);
    } else {
      times[binding] = found.analysisMs;
    }
  }
  if (problems.length > 0) return { problems };
  return { problems, nativeMs: times[NATIVE], classicMs: times[CLASSIC] };
}

/** One run of the budget: `{ runId, nativeMs, classicMs, ratio }`, the ratio rounded UP to 4 decimals so no stored ratio is below the real one. */
export function runOf(runId, nativeMs, classicMs) {
  const ratio = Math.ceil((nativeMs / classicMs) * 1e4 - 1e-6) / 1e4;
  return { runId, nativeMs: Math.round(nativeMs * 1e3) / 1e3, classicMs: Math.round(classicMs * 1e3) / 1e3, ratio };
}

function budgetProblems(budget) {
  const problems = [];
  const runs = Array.isArray(budget?.runs) ? budget.runs : [];
  if (runs.length < MIN_RUNS) {
    problems.push(`ANALYSIS_BUDGET_RUNS: the budget holds ${runs.length} runs, at least ${MIN_RUNS} runs are required`);
  }
  for (const run of runs) {
    if (!Number.isInteger(run?.runId) || !isNumber(run.nativeMs) || !isNumber(run.classicMs) || run.classicMs <= 0 || !isNumber(run.ratio)) {
      problems.push(`ANALYSIS_BUDGET_INVALID: run ${String(run?.runId)} is not { runId, nativeMs, classicMs > 0, ratio }`);
    }
  }
  if (problems.length === 0 && budget.factor !== factorOf(runs)) {
    problems.push(`ANALYSIS_BUDGET_FACTOR: the factor ${String(budget.factor)} is not the one the runs give (${factorOf(runs)})`);
  }
  return problems;
}

/**
 * The verdict of a report against a budget. It fails when the budget is not sound (fewer than eight runs, a factor the runs do not give),
 * when the report has no usable row of the large project, and when native / classic is above `factor`.
 * `lines` says why, or the measure when it passes.
 */
export function checkAnalysis(report, budget) {
  const lines = [];
  const budgetFlaws = budgetProblems(budget);
  const large = readLarge(report);
  lines.push(...budgetFlaws, ...large.problems);
  if (budgetFlaws.length > 0 || large.problems.length > 0) return { failed: true, lines };
  const ratio = large.nativeMs / large.classicMs;
  const failed = ratio > budget.factor + 1e-9;
  lines.push(`${LARGE_PROJECT} native/classic ratio=${ratio.toFixed(2)} factor=${budget.factor.toFixed(2)} diff=${(ratio - budget.factor).toFixed(2)}`);
  return { failed, lines };
}

/** The problems of the document: it says "Do not raise it" and lists the id of every run of the budget. Empty when it is sound. */
export function documentProblems(budget, markdown) {
  const problems = [];
  if (!markdown.includes('Do not raise it')) problems.push('the document does not say "Do not raise it"');
  for (const run of budget.runs) {
    if (!new RegExp(`\\b${run.runId}\\b`).test(markdown)) problems.push(`the document does not list run ${run.runId}`);
  }
  return problems;
}

/** Runs the bench of this checkout and returns its rows, or throws with the reason. */
export function runBench() {
  const run = spawnSync(process.execPath, [path.join(root, 'tests/bench/analysis-cost.mjs'), '--json'], {
    encoding: 'utf8',
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
  });
  try {
    return JSON.parse(run.stdout);
  } catch {
    throw new Error(`the analysis bench wrote no report (exit ${run.status}): ${(run.stderr || run.stdout || '').trim()}`);
  }
}
