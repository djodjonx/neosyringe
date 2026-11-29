#!/usr/bin/env node
// node tests/bench/union-k.mjs <report>...
// Prints { params: { k } } with the larger k of each metric. Exit 1 when
// params other than k disagree.
import { readFileSync } from 'node:fs';
import { unionReports } from './lib/union-k.mjs';

const files = process.argv.slice(2);
if (files.length === 0) {
  process.stderr.write('params mismatch\n');
  process.exit(1);
}

try {
  const reports = files.map((file) => JSON.parse(readFileSync(file, 'utf8')));
  const k = unionReports(reports);
  process.stdout.write(`${JSON.stringify({ params: { k } })}\n`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
