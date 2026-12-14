#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPerformancePlan, groupEnvironment, planFileOf, planOfArgv } from './lib/performance-plan.mjs';
import { receiptOf, runGroups } from './lib/performance-groups.mjs';
import { artifactSetOf, readCandidate, sourceShaOf, verifyCandidate } from './lib/candidate.mjs';
import { assertTarballFromBuild } from './lib/tarball-proof.mjs';
import { sha256 } from '../../tests/bench/lib/provenance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0 || !process.argv[at + 1]) throw new Error(`missing ${name}`);
  return path.resolve(process.argv[at + 1]);
}
function json(file) { return JSON.parse(readFileSync(file, 'utf8')); }

try {
  const planFile = planFileOf(process.argv, root);
  // A slice of the weekly matrix is resolved before anything else: an unknown slice or a bad slices file measures nothing.
  const plan = planOfArgv(process.argv, readPerformancePlan(planFile), root);
  const manifestPath = option('--candidate');
  const out = option('--out');
  const baselines = process.env.NEOSYRINGE_BASELINES;
  if (!baselines) throw new Error('set NEOSYRINGE_BASELINES to the prepared baseline worktrees directory');
  mkdirSync(out, { recursive: true });
  const candidate = readCandidate(manifestPath);
  verifyCandidate(candidate);
  if (sourceShaOf(root) !== candidate.sourceSha) throw new Error('candidate source mismatch');
  const packageDirs = readdirSync(path.join(root, 'packages')).map(name => path.join(root, 'packages', name));
  for (const pkg of candidate.packages) {
    const directory = packageDirs.find(dir => json(path.join(dir, 'package.json')).name === pkg.name);
    if (!directory) throw new Error(`unknown candidate package ${pkg.name}`);
    assertTarballFromBuild(pkg.file, directory);
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEOSYRINGE_BENCH_')));
  const measure = ({ group, root: compilerRoot, extra, report, log }) => {
    const args = ['--expose-gc', 'tests/bench/runtime-cost.mjs'];
    const ran = spawnSync(process.execPath, args, {
      cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
      env: { ...env, ...groupEnvironment(plan, group), ...extra, NEOSYRINGE_BENCH_CORE_ROOT: compilerRoot, NEOSYRINGE_BENCH_REPORT: report },
    });
    writeFileSync(log, `${JSON.stringify({ command: process.execPath, args })}\n${ran.stdout ?? ''}\n${ran.stderr ?? ''}`);
    return { status: ran.status, ...(ran.error ? { error: ran.error.message } : ran.status === null ? { error: `killed by ${ran.signal}` } : {}) };
  };
  rmSync(path.join(out, 'qualification.json'), { force: true });
  const result = runGroups({ plan, candidateRoot: root, baselinesDir: path.resolve(baselines), outDir: out, measure });
  for (const line of result.lines) console.log(line);
  const receipt = receiptOf(result, { sourceSha: candidate.sourceSha, artifactSet: artifactSetOf(candidate), planSha256: sha256(readFileSync(planFile)) });
  if (receipt) writeFileSync(path.join(out, 'qualification.json'), JSON.stringify(receipt, null, 2));
  console.log(`verdict ${result.verdict}`);
  process.exitCode = result.exitCode;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
