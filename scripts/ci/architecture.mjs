#!/usr/bin/env node
// `--json [root]` prints the report, `--surface [root]` prints the compiler surface as `area owner member reads` rows,
// no flag checks the tree against `architecture/baseline.json`. `root` defaults to the working directory.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { check, checkRecord, formatSurface, measure } from './lib/architecture.mjs';

const args = process.argv.slice(2);
const flag = args.find((argument) => argument.startsWith('--'));
const root = path.resolve(args.find((argument) => !argument.startsWith('--')) ?? process.cwd());
const report = measure(root);

if (flag === '--json') {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else if (flag === '--surface') {
  process.stdout.write(formatSurface(report.compilerSurface));
} else {
  const baseline = JSON.parse(readFileSync(path.join(root, 'architecture/baseline.json'), 'utf8'));
  const messages = [...check(report, baseline), ...checkRecord(root)];
  for (const message of messages) console.error(message);
  if (messages.length) process.exit(1);
}
