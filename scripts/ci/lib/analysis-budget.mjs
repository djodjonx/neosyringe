// The analysis budget: native `analysisMs` over classic `analysisMs` on the large project, at most `factor`.
// Used by scripts/ci/analysis-budget.mjs and tests/ci/analysis-budget.test.ts. The runs behind the factor are in
// contributing/benchmarks/analysis-budget.md.
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LARGE_PROJECT } from '../../../tests/bench/lib/analysis-cost.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export { LARGE_PROJECT };
export const NATIVE = 'typescript-native';
export const CLASSIC = 'typescript-classic';
/** A budget holds at least this many runs. */
export const MIN_RUNS = 8;
/** One verdict takes this many machines: the ratio follows the CPU model of the runner. */
export const MACHINES = 16;
/** The bench runs of one machine, each in a fresh process: the ratio moves between processes of one runner. */
export const PROCESSES = 5;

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
    } else if (found.analysisMs <= 0) {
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

/** The median of numbers: the middle value, or the mean of the two middle values for an even count. `null` for none. */
function medianOf(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** The report of one machine: its CPU model, its index from 1 to `MACHINES` and `PROCESSES` row sets, one `bench()` each. */
export function measureMachine(index, bench = runBench) {
  const measures = Array.from({ length: PROCESSES }, () => bench());
  return { machine: os.cpus()[0].model, index, measures };
}

const isMachineReport = (report) =>
  typeof report === 'object' &&
  report !== null &&
  typeof report.machine === 'string' &&
  Number.isInteger(report.index) &&
  report.index >= 1 &&
  report.index <= MACHINES &&
  Array.isArray(report.measures);

/** The usable machines of a set of reports, in index order, and the problems that keep the set from giving a verdict. */
function readMachines(reports) {
  const problems = [];
  const machines = [];
  const seen = new Set();
  for (const report of reports) {
    if (!isMachineReport(report)) {
      problems.push(
        `ANALYSIS_REPORT_INVALID: a report is not { machine, index from 1 to ${MACHINES}, measures }, got index ${JSON.stringify(report?.index) ?? 'none'}`,
      );
      continue;
    }
    const { index, machine, measures } = report;
    if (seen.has(index)) {
      problems.push(`ANALYSIS_MACHINE_DUPLICATE: two reports for machine ${index}`);
      continue;
    }
    seen.add(index);
    if (measures.length !== PROCESSES) {
      problems.push(`ANALYSIS_MEASURES_MISSING: machine ${index} holds ${measures.length} measures, ${PROCESSES} are required`);
      continue;
    }
    const readings = measures.map(readLarge);
    readings.forEach((reading, at) => problems.push(...reading.problems.map((problem) => `${problem} (machine ${index}, measure ${at + 1})`)));
    machines.push({ index, machine, readings });
  }
  const absent = Array.from({ length: MACHINES }, (_, at) => at + 1).filter((index) => !seen.has(index));
  if (absent.length > 0) {
    problems.push(`ANALYSIS_MACHINE_MISSING: ${seen.size} of ${MACHINES} machines, no report for machine ${absent.join(',')}`);
  }
  return { problems, machines: machines.sort((a, b) => a.index - b.index) };
}

/**
 * The one verdict of the reports of `MACHINES` machines: the geometric mean of the `MACHINES` x `PROCESSES` ratios (native / classic of the
 * large project), over `factor` or not. A budget that is not sound, or a set of reports that is not complete and usable, fails with its codes
 * and gives no value: `median` and `geomean` are then `null` and `ratios` is empty.
 * `lines` holds one line per machine then the verdict line, or the problems.
 */
export function checkReports(reports, budget) {
  const factor = budget?.factor ?? null;
  const { problems, machines } = readMachines(reports);
  const flaws = [...budgetProblems(budget), ...problems];
  if (flaws.length > 0) return { failed: true, lines: flaws, ratios: [], median: null, geomean: null, factor };
  const lines = [];
  const ratios = [];
  const four = (value) => value.toFixed(4);
  for (const { index, machine, readings } of machines) {
    const own = readings.map((reading) => reading.nativeMs / reading.classicMs);
    const times = (key) => readings.map((reading) => reading[key].toFixed(3)).join(',');
    lines.push(`machine ${index} ${machine} ratio=${own.map(four).join(',')} native=${times('nativeMs')} classic=${times('classicMs')}`);
    ratios.push(...own);
  }
  const median = medianOf(ratios);
  const geomean = Math.exp(ratios.reduce((sum, ratio) => sum + Math.log(ratio), 0) / ratios.length);
  lines.push(
    `${LARGE_PROJECT} native/classic ratio=${ratios.map(four).join(',')} geomean=${four(geomean)} median=${four(median)} of ${ratios.length} factor=${factor.toFixed(2)} diff=${four(geomean - factor)}`,
  );
  return { failed: geomean > factor + 1e-9, lines, ratios, median, geomean, factor };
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

/** Runs the bench of this checkout, the generated project only, and returns its rows, or throws with the reason. */
export function runBench() {
  const run = spawnSync(process.execPath, [path.join(root, 'tests/bench/analysis-cost.mjs'), '--json', '--no-golden'], {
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
