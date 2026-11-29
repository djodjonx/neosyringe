// Compares two pilot reports. Reads both files and writes nothing.
import { readFileSync } from 'node:fs';
import { comparePilotRuns } from './lib/pilot-budget.mjs';

const args = process.argv.slice(2);
if (args.length !== 4 || args[0] !== '--baseline' || args[2] !== '--candidate') {
  console.error('usage: node scripts/ci/pilot-budget.mjs --baseline <file> --candidate <file>');
  process.exit(2);
}

function runsOf(file) {
  const text = readFileSync(file, 'utf8').trim();
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed.runs)) return parsed.runs;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return text.split('\n').filter((line) => line.length > 0).map((line) => JSON.parse(line));
}

let summary = 'pass';
try {
  const rows = comparePilotRuns(runsOf(args[1]), runsOf(args[3]));
  for (const row of rows) {
    if (row.verdict === 'fail') summary = 'fail';
    else if (row.verdict === 'inconclusive' && summary !== 'fail') summary = 'inconclusive';
    const variant = row.variant ?? '-';
    const io = row.io ?? '-';
    process.stdout.write(`${variant}\t${io}\t${row.name}\t${row.ratio.toFixed(3)}\t${row.noise.toFixed(3)}\t${row.verdict}\n`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
process.stdout.write(`verdict ${summary}\n`);
process.exit(summary === 'fail' ? 1 : 0);
