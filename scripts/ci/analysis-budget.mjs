// Fails when native analysis over classic analysis on the large project is above the budget factor.
// usage: node scripts/ci/analysis-budget.mjs --measure <1..16> --out <file>   one machine: five bench runs, written as its report
//        node scripts/ci/analysis-budget.mjs --reports <dir>                  the verdict of CI, on the reports of the 16 machines
//        node scripts/ci/analysis-budget.mjs [--report <bench rows json>]     by hand, one machine: it is not the CI verdict
//        node scripts/ci/analysis-budget.mjs [--report <file>] --report-only  the run of one measure, no budget checked
// and `--budget '{"runs":[...],"factor":n}'` for another budget. Without --report it runs the analysis bench of this checkout
// (tests/bench/analysis-cost.mjs --json --no-golden).
// --reports compares the geometric mean of the 80 ratios with the factor; a set of reports that is not complete gives no verdict.
// --report checks the one measure of the file; with no option the measure is printed and no budget is checked.
// --report-only prints the run (`ANALYSIS_RUN {runId, nativeMs, classicMs, ratio}`, runId from GITHUB_RUN_ID): it is how the runs of
// the budget are collected. Exit 0 within the budget, 1 above it or on an unusable report, 2 on a bad input.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ANALYSIS_BUDGET, checkAnalysis, checkReports, MACHINES, measureMachine, readLarge, runBench, runOf } from './lib/analysis-budget.mjs';

const USAGE =
  'ANALYSIS_USAGE: node scripts/ci/analysis-budget.mjs [--measure <1..16> --out <file> | --reports <dir> | --report <file>] [--budget <json>] [--report-only]';

function stop(code, message) {
  console.error(message);
  process.exit(code);
}

const reason = (error) => (error instanceof Error ? error.message : String(error));

const args = process.argv.slice(2);
let reportPath;
let reportsDir;
let machine;
let outPath;
let budgetText;
let reportOnly = false;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--report-only') reportOnly = true;
  // With no directory there is no report: the missing machines are the failure.
  else if (args[index] === '--reports') reportsDir = args[(index += 1)] ?? '';
  else if (args[index] === '--report' && args[index + 1] !== undefined) reportPath = args[(index += 1)];
  else if (args[index] === '--measure' && args[index + 1] !== undefined) machine = Number(args[(index += 1)]);
  else if (args[index] === '--out' && args[index + 1] !== undefined) outPath = args[(index += 1)];
  else if (args[index] === '--budget' && args[index + 1] !== undefined) budgetText = args[(index += 1)];
  else stop(2, USAGE);
}
if (machine !== undefined && (!Number.isInteger(machine) || machine < 1 || machine > MACHINES || outPath === undefined)) stop(2, USAGE);

let budget = ANALYSIS_BUDGET;
if (budgetText !== undefined) {
  try {
    budget = JSON.parse(budgetText);
  } catch {
    stop(2, 'ANALYSIS_INPUT_INVALID: --budget is not JSON');
  }
}

const runId = process.env.GITHUB_RUN_ID === undefined ? null : Number(process.env.GITHUB_RUN_ID);

/** One report: the file of `--report`, or a bench run of this checkout. A throw is a bad input. */
function measure() {
  try {
    const report = reportPath === undefined ? runBench() : JSON.parse(readFileSync(reportPath, 'utf8'));
    if (Array.isArray(report)) console.log(`ANALYSIS_ROWS ${JSON.stringify(report)}`);
    return report;
  } catch (error) {
    return stop(2, `ANALYSIS_INPUT_INVALID: ${reason(error)}`);
  }
}

/** Every file of `dir`, parsed. A directory that is not there holds no report. */
function readReports(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    return stop(1, `ANALYSIS_REPORT_INVALID: ${reason(error)}`);
  }
  return names.sort().map((name) => {
    try {
      return JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
    } catch (error) {
      return stop(1, `ANALYSIS_REPORT_INVALID: ${name}: ${reason(error)}`);
    }
  });
}

if (machine !== undefined) {
  try {
    const report = measureMachine(machine);
    writeFileSync(outPath, JSON.stringify(report));
    for (const rows of report.measures) console.log(`ANALYSIS_ROWS ${JSON.stringify(rows)}`);
    console.log(`machine ${machine} ${report.machine}: ${report.measures.length} measures written to ${outPath}`);
  } catch (error) {
    stop(2, `ANALYSIS_INPUT_INVALID: ${reason(error)}`);
  }
  process.exit(0);
}

if (reportsDir !== undefined) {
  const verdict = checkReports(readReports(reportsDir), budget);
  console.log(verdict.lines.join('\n'));
  process.exit(verdict.failed ? 1 : 0);
}

if (reportOnly) {
  const report = measure();
  const large = readLarge(report);
  if (large.problems.length > 0) stop(1, large.problems.join('\n'));
  const run = runOf(runId, large.nativeMs, large.classicMs);
  console.log(`ANALYSIS_RUN ${JSON.stringify(run)}`);
  console.log(`report-only: no budget checked, ratio=${run.ratio.toFixed(2)}`);
  process.exit(0);
}

// One machine, by hand: the file of --report is checked against the budget, a measure of this machine is only printed.
const report = measure();
const large = readLarge(report);
if (large.problems.length === 0) console.log(`ANALYSIS_RUN ${JSON.stringify(runOf(runId, large.nativeMs, large.classicMs))}`);
const check = reportPath === undefined ? { failed: large.problems.length > 0, lines: large.problems } : checkAnalysis(report, budget);
for (const line of check.lines) console.log(line);
console.log('one machine is not the CI verdict');
process.exit(check.failed ? 1 : 0);
