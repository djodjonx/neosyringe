// Fails when native analysis over classic analysis on the large project is above the budget factor.
// usage: node scripts/ci/analysis-budget.mjs [--report <bench rows json>] [--budget '{"runs":[...],"factor":n}'] [--report-only]
// Without --report it runs the analysis bench of this checkout (tests/bench/analysis-cost.mjs --json).
// --report-only prints the run (`ANALYSIS_RUN {runId, nativeMs, classicMs, ratio}`, runId from GITHUB_RUN_ID) and checks no budget:
// it is how the runs of the budget are collected. Over the factor, the bench is measured again (up to 3 more times) and the job fails
// only when the median is over it; `--report` is one measure. Exit 0 within the budget, 1 above it or on an unusable report, 2 on a bad input.
import { readFileSync } from 'node:fs';
import { ANALYSIS_BUDGET, checkMeasures, readLarge, runBench, runOf } from './lib/analysis-budget.mjs';

function stop(code, message) {
  console.error(message);
  process.exit(code);
}

const args = process.argv.slice(2);
let reportPath;
let budgetText;
let reportOnly = false;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--report-only') reportOnly = true;
  else if (args[index] === '--report' && args[index + 1] !== undefined) reportPath = args[(index += 1)];
  else if (args[index] === '--budget' && args[index + 1] !== undefined) budgetText = args[(index += 1)];
  else stop(2, 'ANALYSIS_USAGE: node scripts/ci/analysis-budget.mjs [--report <file>] [--budget <json>] [--report-only]');
}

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
    return stop(2, `ANALYSIS_INPUT_INVALID: ${error instanceof Error ? error.message : String(error)}`);
  }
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
// A report file is one measure: measuring it again would give the same ratio.
const verdict = checkMeasures(measure, budget, reportPath === undefined ? { runId } : { runId, max: 1 });
console.log(verdict.lines.join('\n'));
process.exit(verdict.failed ? 1 : 0);
