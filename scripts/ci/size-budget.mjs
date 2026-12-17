// Fails when the minified bytes of the generated code per service grow past the budget.
// usage: node scripts/ci/size-budget.mjs [--report <bench report json>] [--budget '{"full":n,"minimal":n}']
// Without --report it runs the size-only bench of this checkout. Exit 0 within the budget, 1 above it, 2 on a bad input.
import { readFileSync } from 'node:fs';
import { SIZE_BUDGET, SIZE_PROFILES, compareSize, measureReport, runSizeBench } from './lib/size-budget.mjs';

function stop(code, message) {
  console.error(message);
  process.exit(code);
}

const args = process.argv.slice(2);
let reportPath;
let budgetText;
for (let index = 0; index < args.length; index += 2) {
  if (args[index] === '--report' && args[index + 1] !== undefined) reportPath = args[index + 1];
  else if (args[index] === '--budget' && args[index + 1] !== undefined) budgetText = args[index + 1];
  else stop(2, 'SIZE_USAGE: node scripts/ci/size-budget.mjs [--report <file>] [--budget <json>]');
}

let budget = SIZE_BUDGET;
if (budgetText !== undefined) {
  try {
    budget = JSON.parse(budgetText);
  } catch {
    stop(2, 'SIZE_INPUT_INVALID: --budget is not JSON');
  }
  for (const profile of SIZE_PROFILES) {
    if (typeof budget?.[profile] !== 'number' || !Number.isFinite(budget[profile])) {
      stop(2, `SIZE_INPUT_INVALID: --budget has no number for ${profile}`);
    }
  }
}

let report;
try {
  report = reportPath === undefined ? runSizeBench() : JSON.parse(readFileSync(reportPath, 'utf8'));
} catch (error) {
  stop(2, `SIZE_INPUT_INVALID: ${error instanceof Error ? error.message : String(error)}`);
}

let reading;
try {
  reading = measureReport(report);
} catch (error) {
  stop(2, `SIZE_INPUT_INVALID: ${error instanceof Error ? error.message : String(error)}`);
}
if (reading.missing.length > 0) stop(2, reading.missing.map((key) => `SIZE_CASE_MISSING: ${key}`).join('\n'));

const verdict = compareSize(reading.measured, budget);
console.log(verdict.lines.join('\n'));
process.exit(verdict.failed ? 1 : 0);
