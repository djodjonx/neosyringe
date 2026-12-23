#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselinesOf, planOfArgv, readPerformancePlan } from './lib/performance-plan.mjs';
import { sourceShaOf } from './lib/candidate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// A slice of the weekly matrix is resolved first: an unknown slice or a bad slices file prepares nothing. `--slice <id>` prepares the baseline of that slice only.
const plan = planOfArgv(process.argv, readPerformancePlan(path.join(root, 'scripts/ci/performance-plan.json')), root);
// `--revision <sha>` prepares that baseline instead of those of the plan. It is checked before anything is created.
const named = process.argv.indexOf('--revision');
const revision = named < 0 ? undefined : process.argv[named + 1];
if (named >= 0 && !/^[a-f0-9]{40}$/.test(revision ?? '')) throw new Error(`invalid baseline revision: ${revision ?? '(none)'}`);
const at = process.argv.indexOf('--out');
if (at < 0 || !process.argv[at + 1]) throw new Error('usage: prepare-performance-baselines.mjs --out <external-directory>');
const out = path.resolve(process.argv[at + 1]);
mkdirSync(out, { recursive: true });
if (realpathSync(out) === realpathSync(root) || realpathSync(out).startsWith(`${realpathSync(root)}${path.sep}`)) throw new Error('baseline output must be outside the worktree');
function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.status})`);
}
for (const sha of named < 0 ? baselinesOf(plan) : [revision]) {
  const available = spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: root, stdio: 'ignore' });
  if (available.status !== 0) run('git', ['fetch', '--no-tags', 'origin', sha], root);
  const directory = path.join(out, sha);
  if (!existsSync(directory)) run('git', ['worktree', 'add', '--detach', directory, sha], root);
  if (sourceShaOf(directory) !== sha) throw new Error(`baseline revision mismatch: ${directory}`);
  run('pnpm', ['install', '--frozen-lockfile', '--ignore-scripts'], directory);
  run('pnpm', ['build'], directory);
  if (sourceShaOf(directory) !== sha) throw new Error('baseline build changed its source');
}
