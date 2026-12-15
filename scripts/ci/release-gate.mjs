#!/usr/bin/env node
// scripts/ci/release-gate.mjs
// Runs the release gate by hand, on this machine, and writes its report:
//   node scripts/ci/release-gate.mjs [--root <dir>] [--out <dir>] [--steps <json>]    (pnpm release:gate)
// The five steps are the ones of .github/workflows/release-gate.yml (lib/release-gate-steps.mjs). `--out` (default: a new
// folder in the OS temp directory) holds every work file; it must be outside the repository. A dirty tree is refused:
// code 1, nothing measured, no report. The report is `<out>/release-gate-report.md` and `.json`, written on every verdict.
//
// `--steps <json>` replaces the five steps with a JSON array of `{ name, command, args?, env?, cwd? }`: the last one is the gate.
// The verdict is `pass` only when the gate exits 0 and its last `verdict <v>` line is `pass`. A non-zero gate with `verdict fail`
// is `fail`, with its code. Any other end is `error`: a step that exits non-zero (its code, 1 when it was killed), a gate
// without a `verdict` line, `verdict error`, exit 0 with a verdict other than `pass`, or a non-zero exit with `verdict pass` (1 when it had none).
// The exit code is the failing step's, else the gate's. The last line printed is the path of `release-gate-report.md`.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReleaseGateReport, writeReleaseGateReport } from './lib/release-gate-report.mjs';
import { gateOutputOf, gateSteps } from './lib/release-gate-steps.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0) return undefined;
  if (!process.argv[at + 1]) throw new Error(`missing value of ${name}`);
  return process.argv[at + 1];
}

/** A path resolved through the links of its nearest existing folder, also when the path does not exist yet. */
function resolved(target) {
  let rest = '';
  let current = path.resolve(target);
  while (!existsSync(current) && path.dirname(current) !== current) {
    rest = path.join(path.basename(current), rest);
    current = path.dirname(current);
  }
  return path.join(realpathSync(current), rest);
}

function stepsOf(json) {
  let list;
  try {
    list = JSON.parse(json);
  } catch (error) {
    throw new Error(`--steps is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const valid = step => step && typeof step.name === 'string' && typeof step.command === 'string'
    && (step.args === undefined || (Array.isArray(step.args) && step.args.every(item => typeof item === 'string')))
    && (step.env === undefined || (typeof step.env === 'object' && step.env !== null && Object.values(step.env).every(item => typeof item === 'string')))
    && (step.cwd === undefined || typeof step.cwd === 'string');
  if (!Array.isArray(list) || !list.length || !list.every(valid)) throw new Error('--steps is a non-empty JSON array of { name, command, args?, env?, cwd? }');
  return list;
}

// True while the output of a step stopped before a line end: the next line of this script starts on a new line.
let open = false;
function say(line) {
  if (open) process.stdout.write('\n');
  open = false;
  console.log(line);
}

/** Runs one step with its output shown as it comes; resolves with its exit status (null when it did not exit) and its output. */
function run(step, root) {
  return new Promise(resolve => {
    const chunks = [];
    const child = spawn(step.command, step.args ?? [], { cwd: step.cwd ?? root, env: { ...process.env, ...step.env }, stdio: ['inherit', 'pipe', 'inherit'] });
    child.stdout.on('data', chunk => {
      chunks.push(chunk);
      process.stdout.write(chunk);
      open = chunk.at(-1) !== 10;
    });
    child.on('error', error => resolve({ status: null, stdout: Buffer.concat(chunks).toString('utf8'), error: error.message }));
    child.on('close', (status, signal) => resolve({ status, stdout: Buffer.concat(chunks).toString('utf8'), ...(status === null ? { error: `killed by ${signal}` } : {}) }));
  });
}

/** The verdict and the exit code of the gate: only exit 0 with `verdict pass` is a pass. */
function judge({ status, stdout }) {
  const read = String(stdout).split(/\r?\n/).map(line => /^verdict (\w+)$/.exec(line)?.[1]).filter(Boolean).at(-1);
  if (status === 0 && read === 'pass') return { verdict: 'pass', code: 0 };
  if (status !== 0 && status !== null && read === 'fail') return { verdict: 'fail', code: status };
  return { verdict: 'error', code: status || 1 };
}

try {
  const root = realpathSync(path.resolve(option('--root') ?? repo));
  const out = path.resolve(option('--out') ?? mkdtempSync(path.join(os.tmpdir(), 'neosyringe-release-gate-')));
  const list = option('--steps') === undefined ? gateSteps({ root, out }) : stepsOf(option('--steps'));
  const outReal = resolved(out);
  if (outReal === root || outReal.startsWith(`${root}${path.sep}`)) throw new Error(`the output folder is inside the repository: ${outReal}`);
  const tree = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' });
  if (tree.error || tree.status !== 0) throw new Error(`cannot read the tree: git status --porcelain failed in ${root}`);
  if (tree.stdout.trim() !== '') {
    throw new Error(`the tree is dirty: commit or stash the changes, git status --porcelain must be empty (${tree.stdout.trim().split('\n').length} entries)`);
  }
  mkdirSync(out, { recursive: true });

  const start = Date.now();
  let verdict = 'error';
  let code = 1;
  for (const [index, step] of list.entries()) {
    say(`release gate step ${index + 1}/${list.length}: ${step.name}`);
    const done = await run(step, root);
    if (done.error) console.error(`${step.name}: ${done.error}`);
    if (index < list.length - 1) {
      if (done.status === 0) continue;
      console.error(`${step.name}: exit ${done.status ?? 'none'}`);
      code = done.status || 1;
      break;
    }
    ({ verdict, code } = judge(done));
  }
  const report = buildReleaseGateReport({ outDir: gateOutputOf(out), root, durationMs: Date.now() - start, verdict });
  const files = writeReleaseGateReport(report, out);
  say(`release gate verdict ${verdict}`);
  say(files.md);
  process.exitCode = code;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
