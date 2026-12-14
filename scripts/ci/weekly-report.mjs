#!/usr/bin/env node
// The report of the weekly full matrix, run by the last job of .github/workflows/qualification.yml.
//   node scripts/ci/weekly-report.mjs --slices-dir <dir> --needs <json file> [--plan <slices file>]
// `--slices-dir` holds what `download-artifact` writes for the pattern `weekly-slice-*`: one folder per artifact,
// `<dir>/weekly-slice-<id>/performance-groups.txt`. `--needs` is `toJSON(needs)`. Prints `slice <id>: <verdict|missing>`
// for every slice of the slices file and `job <name>: <result>` for every job of `needs`, and exits 1 when a slice is
// not `pass` (or its artifact is missing) or a job did not end `success` (`failure`, `cancelled` and `skipped` too).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPerformancePlan, readSlicePlan, slicesFileOf } from './lib/performance-plan.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0 || !process.argv[at + 1]) throw new Error(`missing ${name}`);
  return path.resolve(process.argv[at + 1]);
}

try {
  const dir = option('--slices-dir');
  const needs = JSON.parse(readFileSync(option('--needs'), 'utf8'));
  const plan = readPerformancePlan(path.join(root, 'scripts/ci/performance-plan.json'));
  const slices = readSlicePlan(process.argv.includes('--plan') ? option('--plan') : slicesFileOf([], root), plan);
  let red = false;
  for (const { id } of slices) {
    const file = path.join(dir, `weekly-slice-${id}`, 'performance-groups.txt');
    const verdict = existsSync(file)
      ? readFileSync(file, 'utf8').split(/\r?\n/).map(line => new RegExp(`^performance group ${id}: (pass|fail|inconclusive|error)\\b`).exec(line)?.[1]).find(Boolean)
      : undefined;
    console.log(`slice ${id}: ${verdict ?? 'missing'}`);
    if (verdict !== 'pass') red = true;
  }
  for (const [name, job] of Object.entries(needs)) {
    const result = typeof job?.result === 'string' ? job.result : 'missing';
    console.log(`job ${name}: ${result}`);
    if (result !== 'success') red = true;
  }
  process.exitCode = red ? 1 : 0;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
