import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMeasuredGroup } from './performance-plan.mjs';
import { sourceShaOf } from './candidate.mjs';
import { unionReports } from '../../../tests/bench/lib/union-k.mjs';
import { buildIdentity, sha256 } from '../../../tests/bench/lib/provenance.mjs';

const budgetScript = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../performance-budget.mjs');
const SUMMARY = 'performance-groups.txt';
const STEPS = 'performance-steps.txt';
const json = file => JSON.parse(readFileSync(file, 'utf8'));
// The rows of a budget table: shape, profile, mode, size, metric, baseline, candidate, ratio, noise, verdict.
const rowsOf = stdout => String(stdout ?? '').split(/\r?\n/).map(line => line.split('\t')).filter(cells => cells.length === 10 && cells[0] !== 'shape');
const caseOf = cells => cells.slice(0, 4).join('|');
const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

/** A group step that left nothing to compare. It ends the group as `error`, never the run. */
class Unusable extends Error {}

/**
 * Measures every group of the plan and gives each a verdict: `pass`, `fail`, `inconclusive` or `error`.
 * `measure({ group, name, root, extra, report, log })` runs one long step and returns `{ status, error? }`:
 * `status` is the exit code, `error` a spawn error, a timeout or a signal. It writes `report`.
 * Returns the group lines (none starts with `verdict `), the group records, the run verdict and the exit code.
 * A baseline at the wrong revision and a build that changed during a group throw out of the run: no line, no summary.
 * Each step that ends prints `performance step <group> <step>: <s> s` through `onLine` (default `console.log`) and appends
 * it to `performance-steps.txt`, truncated when the run starts. `clock()` gives milliseconds (default `performance.now`);
 * it is called once before and once after each step, never elsewhere. Those lines are not in `lines`.
 *
 * A plan with `remeasure` (1 to 3) measures again each case that holds a gating row read `inconclusive`: that case alone, baseline
 * first, same batch `k`, then the budget with `--strict` (steps `remeasure-<n>-<case>-baseline|candidate|budget`, `<case>` as
 * `shape-profile-mode-size`). Only the asked rows of that budget are read, each by the exact verdict `pass`, `fail` or `inconclusive`:
 * `pass` settles the row, `fail` fails the group, `inconclusive` asks the next attempt. A row still `inconclusive` after
 * `remeasure` attempts fails the group. A row `fail` in the first measure is never re-measured and never turned into `pass`.
 * Each read row prints `performance row <group> <case> <metric> attempt <n>: <ratio> <verdict>` (not in `lines`).
 */
export function runGroups({ plan, candidateRoot, baselinesDir, outDir, measure, clock = () => performance.now(), onLine = line => console.log(line) }) {
  const current = buildIdentity(candidateRoot);
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('NEOSYRINGE_BENCH_')));
  mkdirSync(outDir, { recursive: true });
  const stepsFile = path.join(outDir, STEPS);
  writeFileSync(stepsFile, '');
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
    // The duration line comes out when the step ends, also when it ends in an error: the step ran.
    const emit = line => {
      appendFileSync(stepsFile, `${line}\n`);
      onLine(line);
    };
    const timed = (name, run) => {
      const start = clock();
      try {
        return run();
      } finally {
        emit(`performance step ${group.id} ${name}: ${((clock() - start) / 1000).toFixed(1)} s`);
      }
    };
    // `asked` is the group the step measures. A re-measure step that exits non-zero ends the group as `error`, never a note.
    const step = (name, root, extra = {}, asked = group, strictExit = false) => {
      const report = path.join(groupDir, `${name}.json`);
      rmSync(report, { force: true });
      const done = timed(name, () => measure({ group: asked, name, root, extra, report, log: path.join(groupDir, `${name}.log`) }));
      if (done.error) throw new Unusable(`${name}: ${done.error}`);
      if (!existsSync(report)) throw new Unusable(`${name}: no report`);
      let parsed;
      try {
        parsed = json(report);
      } catch (error) {
        throw new Unusable(`${name}: bad report: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (done.status !== 0 && strictExit) throw new Unusable(`${name}: exit ${done.status}`);
      if (done.status !== 0) notes.push(`${name}: exit ${done.status}`);
      return { report, parsed };
    };
    // The budget step: its log is `<name>.log`. The summary is the last `verdict` line of its table.
    const budgetOf = (name, left, right) => {
      const log = path.join(groupDir, `${name}.log`);
      const ran = timed(name, () => spawnSync(process.execPath, [budgetScript, '--baseline', left, '--candidate', right, '--strict', ...(plan.gating ? ['--gate', plan.gating.join(',')] : [])],
        { env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
      writeFileSync(log, `${ran.stdout ?? ''}\n${ran.stderr ?? ''}`);
      if (ran.error) throw new Unusable(`${name}: ${ran.error.message}`);
      const summary = (ran.stdout ?? '').split(/\r?\n/).map(line => /^verdict (pass|fail|inconclusive)$/.exec(line)?.[1]).filter(Boolean).at(-1);
      if (!summary) throw new Unusable(`${name}: no verdict${ran.stderr?.trim() ? `: ${ran.stderr.trim()}` : ''}`);
      return { summary, rows: rowsOf(ran.stdout) };
    };
    const assertUnchanged = () => {
      if (JSON.stringify(buildIdentity(baseRoot)) !== JSON.stringify(baseline) || JSON.stringify(buildIdentity(candidateRoot)) !== JSON.stringify(current)) {
        throw new Error('build changed during performance qualification');
      }
    };
    // Measures again each case of `pending` (case -> its metrics read `inconclusive`), alone, up to `plan.remeasure` times.
    const again = (pending, kFile) => {
      const records = [];
      const failed = [];
      for (let attempt = 1; attempt <= plan.remeasure && pending.size; attempt += 1) {
        for (const [cell, metrics] of pending) {
          const [shape, profile, mode, size] = cell.split('|');
          const one = { ...group, shapes: [shape], profiles: [profile], modes: [mode], sizes: [Number(size)] };
          const name = `remeasure-${attempt}-${cell.replaceAll('|', '-')}`;
          const extra = { NEOSYRINGE_BENCH_K_FROM: kFile };
          const left = step(`${name}-baseline`, baseRoot, extra, one, true);
          const right = step(`${name}-candidate`, candidateRoot, extra, one, true);
          records.push({ case: cell, attempt, baselineReportSha256: sha256(readFileSync(left.report)), candidateReportSha256: sha256(readFileSync(right.report)) });
          assertUnchanged();
          try {
            assertMeasuredGroup(left.parsed, plan, one, baseline);
            assertMeasuredGroup(right.parsed, plan, one, current);
          } catch (error) {
            throw new Unusable(error instanceof Error ? error.message : String(error));
          }
          const { rows } = budgetOf(`${name}-budget`, left.report, right.report);
          const open = [];
          for (const metric of metrics) {
            const row = rows.find(cells => caseOf(cells) === cell && cells[4] === metric);
            const read = row?.[9];
            if (read !== 'pass' && read !== 'fail' && read !== 'inconclusive') throw new Unusable(`${name}-budget: ${read ? `row ${cell} ${metric}: ${read}` : `no row ${cell} ${metric}`}`);
            emit(`performance row ${group.id} ${cell} ${metric} attempt ${attempt}: ${row[7]} ${read}`);
            if (read === 'inconclusive') open.push(metric);
            else if (read === 'fail') failed.push(`${cell} ${metric}: fail at re-measure ${attempt}`);
          }
          if (open.length) pending.set(cell, open);
          else pending.delete(cell);
        }
      }
      for (const [cell, metrics] of pending) for (const metric of metrics) failed.push(`${cell} ${metric}: inconclusive after ${plan.remeasure} re-measures`);
      return { records, failed };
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
      assertUnchanged();
      const first = budgetOf('budget', left.report, right.report);
      verdict = first.summary;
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
      // Each case with a gating row read `inconclusive` is measured again, also when another row failed.
      const pending = new Map();
      for (const cells of first.rows) if (cells[9] === 'inconclusive') pending.set(caseOf(cells), [...(pending.get(caseOf(cells)) ?? []), cells[4]]);
      if (plan.remeasure && (verdict === 'inconclusive' || verdict === 'fail') && pending.size) {
        const { records, failed } = again(pending, kFile);
        reports = { ...reports, remeasures: records };
        if (failed.length) {
          verdict = 'fail';
          reasons = [...failed, ...notes];
        } else if (verdict === 'inconclusive') {
          verdict = notes.length ? 'error' : 'pass';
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
