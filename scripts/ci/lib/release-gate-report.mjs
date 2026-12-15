import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GROUP = 'release-gate';
const REPORT = 'release-gate-report';
const text = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');
// The rows of a budget table: shape, profile, mode, size, metric, baseline, candidate, ratio, noise, verdict.
const rowsOf = content => content.split(/\r?\n/).map(line => line.split('\t')).filter(cells => cells.length === 10 && cells[0] !== 'shape');
const caseOf = cells => cells.slice(0, 4).join('|');
const number = cell => (cell !== undefined && cell !== '-' && Number.isFinite(Number(cell)) ? Number(cell) : null);
const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/**
 * The report of a gate run, from the gate output directory `outDir` (`qualify-performance.mjs --gate --out`), which holds
 * `release-gate/budget.log`, `release-gate/remeasure-<n>-<case>-budget.log` and `performance-steps.txt`, and from the git
 * root `root` that was measured. `durationMs` and `verdict` are the run's. A file that is absent counts as empty: no row,
 * every count 0. It holds no host name, no user name and no path.
 *
 * A row is a gating row of the budget table (its verdict has no `(not gating)`). It keeps its first verdict, the verdict of
 * each re-measure (`performance row <group> <case> <metric> attempt <n>: <ratio> <verdict>`, with the numbers of that
 * attempt's budget table) and takes as final verdict the one of its last attempt. `counts` are the final verdicts.
 */
export function buildReleaseGateReport({ outDir, root, durationMs, verdict, now = new Date() }) {
  const groupDir = path.join(outDir, GROUP);
  const attempts = new Map();
  for (const line of text(path.join(outDir, 'performance-steps.txt')).split(/\r?\n/)) {
    const match = /^performance row (\S+) (\S+) (\S+) attempt (\d+): (\S+) (\S+)$/.exec(line);
    if (!match || match[1] !== GROUP) continue;
    const [, , cell, metric, attempt, ratio, read] = match;
    const logRows = rowsOf(text(path.join(groupDir, `remeasure-${attempt}-${cell.replaceAll('|', '-')}-budget.log`)));
    const cells = logRows.find(item => caseOf(item) === cell && item[4] === metric);
    const key = `${cell}|${metric}`;
    attempts.set(key, [...(attempts.get(key) ?? []), {
      attempt: Number(attempt),
      baseline: number(cells?.[5]),
      candidate: number(cells?.[6]),
      ratio: number(ratio),
      noise: number(cells?.[8]),
      verdict: read,
    }]);
  }
  const counts = { pass: 0, fail: 0, inconclusive: 0 };
  const rows = rowsOf(text(path.join(groupDir, 'budget.log')))
    .filter(cells => !cells[9].includes('(not gating)'))
    .map(cells => {
      const made = (attempts.get(`${caseOf(cells)}|${cells[4]}`) ?? []).sort((a, b) => a.attempt - b.attempt);
      const final = made.at(-1)?.verdict ?? cells[9];
      counts[final] = (counts[final] ?? 0) + 1;
      return {
        case: caseOf(cells), metric: cells[4], baseline: number(cells[5]), candidate: number(cells[6]), ratio: number(cells[7]), noise: number(cells[8]),
        firstVerdict: cells[9], verdict: final, attempts: made,
      };
    });
  const cpus = os.cpus();
  return {
    schemaVersion: 1,
    date: now.toISOString(),
    commit: git(root, 'rev-parse', 'HEAD'),
    tree: git(root, 'rev-parse', 'HEAD^{tree}'),
    planSha256: createHash('sha256').update(readFileSync(path.join(root, 'scripts/ci/release-gate-plan.json'))).digest('hex'),
    machine: { os: os.type(), release: os.release(), arch: os.arch() },
    cpu: { model: cpus[0]?.model ?? 'unknown', cores: cpus.length },
    memoryBytes: os.totalmem(),
    node: process.version,
    durationMs,
    rows,
    counts,
    verdict,
  };
}

const fixed = value => (value === null ? '-' : value.toFixed(3));

/** The body of `release-gate-report.md`: every field of the report, a literal `verdict <v>` line and the tree. */
export function renderReleaseGateReport(report) {
  const lines = [
    '# Release gate report',
    '',
    `verdict ${report.verdict}`,
    '',
    `- Date (UTC): ${report.date}`,
    `- Commit: ${report.commit}`,
    `- Tree: ${report.tree}`,
    `- Plan sha-256: ${report.planSha256}`,
    `- Machine: ${report.machine.os} ${report.machine.release} ${report.machine.arch}`,
    `- CPU: ${report.cpu.model}, ${report.cpu.cores} cores`,
    `- Memory: ${(report.memoryBytes / 2 ** 30).toFixed(1)} GiB`,
    `- Node: ${report.node}`,
    `- Duration: ${(report.durationMs / 1000).toFixed(1)} s`,
    `- Rows: ${Object.entries(report.counts).map(([name, count]) => `${name} ${count}`).join(', ')}`,
    '',
    '| case | metric | baseline | candidate | ratio | noise | first verdict | verdict | re-measures |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const row of report.rows) {
    const again = row.attempts.map(item => `attempt ${item.attempt}: ${fixed(item.ratio)} ${item.verdict}`).join('; ');
    const cells = [row.case, row.metric, row.baseline ?? '-', row.candidate ?? '-', fixed(row.ratio), fixed(row.noise), row.firstVerdict, row.verdict];
    lines.push(`| ${cells.join(' | ')} |${again ? ` ${again} |` : ' |'}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Writes `release-gate-report.md` and `release-gate-report.json` in `dir`; returns their paths. */
export function writeReleaseGateReport(report, dir) {
  const md = path.join(dir, `${REPORT}.md`);
  const json = path.join(dir, `${REPORT}.json`);
  writeFileSync(md, renderReleaseGateReport(report));
  writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`);
  return { md, json };
}
