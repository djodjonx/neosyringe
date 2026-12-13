import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMeasuredGroup } from './performance-plan.mjs';
import { sourceShaOf } from './candidate.mjs';
import { unionReports } from '../../../tests/bench/lib/union-k.mjs';
import { buildIdentity, sha256 } from '../../../tests/bench/lib/provenance.mjs';

const budgetScript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../performance-budget.mjs');
const json = file => JSON.parse(readFileSync(file, 'utf8'));

export function runGroups({ plan, candidateRoot, baselinesDir, outDir, measure }) {
  const current = buildIdentity(candidateRoot);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEOSYRINGE_BENCH_')));
  const groups = [];
  const lines = [];
  for (const group of plan.groups) {
    const baseRoot = path.join(path.resolve(baselinesDir), group.baselineSha);
    if (sourceShaOf(baseRoot) !== group.baselineSha) throw new Error('baseline revision mismatch');
    const baseline = buildIdentity(baseRoot);
    const groupDir = path.join(outDir, group.id);
    mkdirSync(groupDir, { recursive: true });
    const run = (name, root, extra = {}) => {
      const report = path.join(groupDir, `${name}.json`);
      const log = path.join(groupDir, `${name}.log`);
      const done = measure({ group, name, root, extra, report, log });
      if (done.error) throw new Error(done.error);
      if (done.status !== 0) throw new Error(`${path.basename(log)}: exit ${done.status}; see ${log}`);
      return report;
    };
    const baseCalibration = run('baseline-calibration', baseRoot, { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
    const nextCalibration = run('candidate-calibration', candidateRoot, { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
    const kFile = path.join(groupDir, 'batch-k.json');
    writeFileSync(kFile, JSON.stringify({ params: { k: unionReports([json(baseCalibration), json(nextCalibration)]) } }, null, 2));
    const left = run('baseline', baseRoot, { NEOSYRINGE_BENCH_K_FROM: kFile });
    const right = run('candidate', candidateRoot, { NEOSYRINGE_BENCH_K_FROM: kFile });
    assertMeasuredGroup(json(left), plan, group, baseline);
    assertMeasuredGroup(json(right), plan, group, current);
    if (JSON.stringify(buildIdentity(baseRoot)) !== JSON.stringify(baseline) || JSON.stringify(buildIdentity(candidateRoot)) !== JSON.stringify(current)) {
      throw new Error('build changed during performance qualification');
    }
    const budgetLog = path.join(groupDir, 'budget.log');
    const ran = spawnSync(process.execPath, [budgetScript, '--baseline', left, '--candidate', right, '--strict'],
      { env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    writeFileSync(budgetLog, `${ran.stdout ?? ''}\n${ran.stderr ?? ''}`);
    if (ran.error) throw ran.error;
    if (ran.status !== 0) throw new Error(`budget.log: exit ${ran.status}; see ${budgetLog}`);
    if (ran.stdout.trimEnd().split(/\r?\n/).at(-1) !== 'verdict pass') throw new Error('performance verdict is not pass');
    groups.push({ id: group.id, baseline, candidate: current, baselineReportSha256: sha256(readFileSync(left)), candidateReportSha256: sha256(readFileSync(right)), verdict: 'pass' });
    lines.push(`performance group ${group.id}: pass`);
  }
  return { lines, groups, verdict: 'pass', exitCode: 0 };
}

/** The receipt of a run, or null unless every group passed. */
export function receiptOf(result, { sourceSha, artifactSet, planSha256 }) {
  if (result.verdict !== 'pass') return null;
  return { schemaVersion: 1, sourceSha, artifactSet, planSha256, groups: result.groups, verdict: 'pass' };
}
