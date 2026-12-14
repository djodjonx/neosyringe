import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMeasuredGroup } from './performance-plan.mjs';
import { sourceShaOf } from './candidate.mjs';
import { unionReports } from '../../../tests/bench/lib/union-k.mjs';
import { buildIdentity, sha256 } from '../../../tests/bench/lib/provenance.mjs';

const budgetScript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../performance-budget.mjs');
const SUMMARY = 'performance-groups.txt';
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

/** A group step that left nothing to compare. It ends the group as `error`, never the run. */
class Unusable extends Error {}

/**
 * Measures every group of the plan and gives each a verdict: `pass`, `fail`, `inconclusive` or `error`.
 * `measure({ group, name, root, extra, report, log })` runs one long step and returns `{ status, error? }`:
 * `status` is the exit code, `error` a spawn error, a timeout or a signal. It writes `report`.
 * Returns the group lines (none starts with `verdict `), the group records, the run verdict and the exit code.
 * A baseline at the wrong revision and a build that changed during a group throw out of the run: no line, no summary.
 */
export function runGroups({ plan, candidateRoot, baselinesDir, outDir, measure }) {
  const current = buildIdentity(candidateRoot);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEOSYRINGE_BENCH_')));
  mkdirSync(outDir, { recursive: true });
  const groups = [];
  const lines = [];
  for (const group of plan.groups) {
    const baseRoot = path.join(path.resolve(baselinesDir), group.baselineSha);
    if (sourceShaOf(baseRoot) !== group.baselineSha) throw new Error('baseline revision mismatch');
    const baseline = buildIdentity(baseRoot);
    const groupDir = path.join(outDir, group.id);
    mkdirSync(groupDir, { recursive: true });
    // A non-zero exit is kept as a note when the step left a report: the group can still be compared, never `pass`.
    const notes = [];
    const step = (name, root, extra = {}) => {
      const report = path.join(groupDir, `${name}.json`);
      rmSync(report, { force: true });
      const done = measure({ group, name, root, extra, report, log: path.join(groupDir, `${name}.log`) });
      if (done.error) throw new Unusable(`${name}: ${done.error}`);
      if (!existsSync(report)) throw new Unusable(`${name}: no report`);
      let parsed;
      try {
        parsed = json(report);
      } catch (error) {
        throw new Unusable(`${name}: bad report: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (done.status !== 0) notes.push(`${name}: exit ${done.status}`);
      return { report, parsed };
    };
    let verdict;
    let reasons = notes;
    let reports = {};
    try {
      const baseCalibration = step('baseline-calibration', baseRoot, { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
      const nextCalibration = step('candidate-calibration', candidateRoot, { NEOSYRINGE_BENCH_CALIBRATE_ONLY: '1' });
      let k;
      try {
        k = unionReports([baseCalibration.parsed, nextCalibration.parsed]);
      } catch (error) {
        throw new Unusable(`batch k: ${error instanceof Error ? error.message : String(error)}`);
      }
      const kFile = path.join(groupDir, 'batch-k.json');
      writeFileSync(kFile, JSON.stringify({ params: { k } }, null, 2));
      const left = step('baseline', baseRoot, { NEOSYRINGE_BENCH_K_FROM: kFile });
      const right = step('candidate', candidateRoot, { NEOSYRINGE_BENCH_K_FROM: kFile });
      reports = { baselineReportSha256: sha256(readFileSync(left.report)), candidateReportSha256: sha256(readFileSync(right.report)) };
      if (JSON.stringify(buildIdentity(baseRoot)) !== JSON.stringify(baseline) || JSON.stringify(buildIdentity(candidateRoot)) !== JSON.stringify(current)) {
        throw new Error('build changed during performance qualification');
      }
      const budgetLog = path.join(groupDir, 'budget.log');
      const ran = spawnSync(process.execPath, [budgetScript, '--baseline', left.report, '--candidate', right.report, '--strict', ...(plan.gating ? ['--gate', plan.gating.join(',')] : [])],
        { env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      writeFileSync(budgetLog, `${ran.stdout ?? ''}\n${ran.stderr ?? ''}`);
      if (ran.error) throw new Unusable(`budget: ${ran.error.message}`);
      const budget = (ran.stdout ?? '').split(/\r?\n/).map(line => /^verdict (pass|fail|inconclusive)$/.exec(line)?.[1]).filter(Boolean).at(-1);
      if (!budget) throw new Unusable(`budget: no verdict${ran.stderr?.trim() ? `: ${ran.stderr.trim()}` : ''}`);
      verdict = budget;
      if (verdict === 'pass' && notes.length) verdict = 'error';
      else if (verdict !== 'fail') {
        try {
          assertMeasuredGroup(left.parsed, plan, group, baseline);
          assertMeasuredGroup(right.parsed, plan, group, current);
        } catch (error) {
          verdict = 'error';
          reasons = [error instanceof Error ? error.message : String(error), ...notes];
        }
      }
    } catch (error) {
      if (!(error instanceof Unusable)) throw error;
      verdict = 'error';
      reasons = [error.message, ...notes];
      reports = {};
    }
    const reason = oneLine(reasons.join('; '));
    groups.push({ id: group.id, baseline, candidate: current, ...reports, verdict, ...(reason ? { reason } : {}) });
    lines.push(`performance group ${group.id}: ${verdict}${reason ? `: ${reason}` : ''}`);
  }
  writeFileSync(path.join(outDir, SUMMARY), lines.map(line => `${line}\n`).join(''));
  const passed = groups.every(group => group.verdict === 'pass');
  return { lines, groups, verdict: passed ? 'pass' : 'fail', exitCode: passed ? 0 : 1, ...(plan.partial ? { partial: true } : {}) };
}

/** The receipt of a run, or null unless every group passed. */
export function receiptOf(result, { sourceSha, artifactSet, planSha256 }) {
  if (result.verdict !== 'pass' || result.partial) return null;
  return { schemaVersion: 1, sourceSha, artifactSet, planSha256, groups: result.groups, verdict: 'pass' };
}
