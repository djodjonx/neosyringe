import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

// The command is spawned for real. The five real steps take 12 minutes and more: `--steps` replaces them with
// small node programs. `gateSteps` itself is compared with the workflow, never run.
vi.setConfig({ testTimeout: 60_000 });

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/ci/release-gate.mjs');

interface Step { name: string; command: string; args: string[]; env?: Record<string, string>; cwd?: string }
interface StepsModule { gateSteps(options: { root: string; out: string }): Step[] }
let steps: StepsModule | null = null;
beforeAll(async () => {
  const file = path.join(root, 'scripts/ci/lib/release-gate-steps.mjs');
  steps = existsSync(file) ? ((await import(/* @vite-ignore */ pathToFileURL(file).href)) as StepsModule) : null;
});

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  scratch.push(dir);
  return realpathSync(dir);
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim();
}

/** A clean git root with the plan file the report hashes. */
function makeRoot(): string {
  const dir = path.join(tempDir('release-gate-command-'), 'repo');
  mkdirSync(path.join(dir, 'scripts/ci'), { recursive: true });
  writeFileSync(path.join(dir, 'scripts/ci/release-gate-plan.json'), `${readFileSync(path.join(root, 'scripts/ci/release-gate-plan.json'), 'utf8')}`);
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

/** A step that runs a node program. */
const program = (name: string, code: string, extra: Partial<Step> = {}): Step => ({ name, command: process.execPath, args: ['-e', code], ...extra });
const marker = (file: string): string => `require('node:fs').writeFileSync(${JSON.stringify(file)}, 'ran')`;
/** A gate step: prints the lines, leaves a budget table in the gate output directory, exits with `code`. */
const gate = (out: string, lines: string[], code: number, table = true): Step => program('gate', `
  const fs = require('node:fs');
  const dir = ${JSON.stringify(path.join(out, 'neosyringe-gate/out/release-gate'))};
  if (${table}) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(dir + '/budget.log', 'shape\\tprofile\\tmode\\tsize\\tmetric\\tbaseline\\tcandidate\\tratio\\tnoise\\tverdict\\nflat\\tfull\\topen\\t10\\tdestroy\\t100\\t125\\t1.250\\t0.000\\tfail\\nflat\\tfull\\topen\\t10\\tbuild\\t100\\t100\\t1.000\\t0.000\\tpass\\nverdict fail\\n');
  }
  for (const line of ${JSON.stringify(lines)}) console.log(line);
  process.exit(${code});
`);

interface Ran { status: number | null; stdout: string; stderr: string; out: string }
function run(repo: string, out: string, stepList: Step[] | undefined, extra: string[] = []): Ran {
  const args = [script, '--root', repo, '--out', out, ...(stepList ? ['--steps', JSON.stringify(stepList)] : []), ...extra];
  const ran = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 50_000 });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr, out };
}
const lastLine = (ran: Ran): string => ran.stdout.trimEnd().split('\n').at(-1) ?? '';
const readReport = (ran: Ran): { md: string; json: { verdict: string; rows: Array<{ case: string; metric: string; verdict: string }>; counts: Record<string, number>; tree: string } } => ({
  md: readFileSync(path.join(ran.out, 'release-gate-report.md'), 'utf8'),
  json: JSON.parse(readFileSync(path.join(ran.out, 'release-gate-report.json'), 'utf8')),
});

describe('release gate command', () => {
  it('a dirty tree exits 1, no report, no step', () => {
    const repo = makeRoot();
    const out = path.join(tempDir('release-gate-out-'), 'out');
    const ran_ = path.join(tempDir('release-gate-marker-'), 'ran');
    writeFileSync(path.join(repo, 'untracked.txt'), 'dirty\n');
    expect(git(repo, 'status', '--porcelain')).not.toBe('');
    const dirty = run(repo, out, [program('probe', marker(ran_))]);
    expect(dirty.status).toBe(1);
    expect(dirty.stderr).toContain('dirty');
    expect(dirty.stderr).toContain('git status --porcelain');
    expect(existsSync(ran_), 'no step ran').toBe(false);
    expect(existsSync(path.join(out, 'release-gate-report.md')), 'no report').toBe(false);
    expect(existsSync(path.join(out, 'release-gate-report.json')), 'no report').toBe(false);
    // A modified tracked file is dirty too. The same tree, committed, runs.
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'clean');
    const clean = run(repo, out, [program('probe', marker(ran_)), gate(out, ['verdict pass'], 0, false)]);
    expect(clean.status).toBe(0);
    expect(existsSync(ran_), 'the step ran on a clean tree').toBe(true);
  });

  it('gateSteps equals the workflow, the tree stays clean', () => {
    expect(steps, 'scripts/ci/lib/release-gate-steps.mjs exists').not.toBeNull();
    const repo = '/work/repo';
    const out = '/work/out';
    const list = (steps as StepsModule).gateSteps({ root: repo, out });
    // The workflow: its run steps in order, the summary step (`if: always()`) left out.
    const workflow = parse(readFileSync(path.join(root, '.github/workflows/release-gate.yml'), 'utf8')) as { jobs: { gate: { steps: Array<{ name?: string; run?: string; if?: string; env?: Record<string, string> }> } } };
    const wanted = workflow.jobs.gate.steps.filter(step => step.run !== undefined && step.if === undefined);
    expect(wanted).toHaveLength(5);
    // `$RUNNER_TEMP` and `${{ runner.temp }}` are `out`; `$NEOSYRINGE_BASELINES` is its env value. Quotes and folding go.
    const flatten = (text: string, env: Record<string, string>): string => {
      let result = text.replaceAll('${{ runner.temp }}', out).replaceAll('$RUNNER_TEMP', out).replaceAll('"', '').replace(/\s+/g, ' ').trim();
      for (const [name, value] of Object.entries(env)) result = result.replaceAll(`$${name}`, value);
      return result;
    };
    const envOf = (step: { env?: Record<string, string> }): Record<string, string> => Object.fromEntries(Object.entries(step.env ?? {}).map(([name, value]) => [name, value.replaceAll('${{ runner.temp }}', out)]));
    expect(list.map(step => ({ name: step.name, line: [step.command, ...step.args].join(' '), env: step.env ?? {} }))).toEqual(
      wanted.map(step => ({ name: step.name, line: flatten(step.run ?? '', envOf(step)), env: envOf(step) })),
    );
    expect(list.map(step => step.cwd ?? repo)).toEqual(list.map(() => repo));
    // Every path a step writes is under `out`; `out` is outside the repository.
    const paths = list.flatMap(step => [...step.args, ...Object.values(step.env ?? {})]).filter(value => value.startsWith('/'));
    expect(paths.length).toBeGreaterThan(0);
    for (const value of paths) expect(value.startsWith(`${out}${path.sep}`), value).toBe(true);
    expect(out.startsWith(`${repo}${path.sep}`)).toBe(false);

    // An output folder inside the repository is refused: code 1, the reason, no step, no report.
    const real = makeRoot();
    const inside = path.join(real, 'out');
    const ran_ = path.join(tempDir('release-gate-marker-'), 'ran');
    const refused = run(real, inside, [program('probe', marker(ran_))]);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('the output folder is inside the repository');
    expect(existsSync(ran_), 'no step ran').toBe(false);
    expect(existsSync(path.join(inside, 'release-gate-report.md'))).toBe(false);
    // The repository itself as the output is refused too.
    expect(run(real, real, [program('probe', marker(ran_))]).status).toBe(1);
    expect(existsSync(ran_)).toBe(false);
    // Outside, with a step that writes under `out` only: the tree stays clean.
    const out2 = path.join(tempDir('release-gate-out-'), 'out');
    const ok = run(real, out2, [program('probe', marker(path.join(out2, 'work-file'))), gate(out2, ['verdict pass'], 0, false)]);
    expect(ok.status).toBe(0);
    expect(git(real, 'status', '--porcelain')).toBe('');
  });

  it('a failed gate leaves its report and exit code', () => {
    const repo = makeRoot();
    const out = path.join(tempDir('release-gate-out-'), 'out');
    const failed = run(repo, out, [program('prepare', 'console.log("prepared")'), gate(out, ['performance group release-gate: fail', 'verdict fail'], 3)]);
    expect(failed.status).toBe(3);
    const report = readReport(failed);
    expect(report.json.verdict).toBe('fail');
    expect(report.md.split('\n')).toContain('verdict fail');
    expect(report.json.tree).toBe(git(repo, 'rev-parse', 'HEAD^{tree}'));
    expect(report.json.rows.map(row => `${row.case} ${row.metric} ${row.verdict}`)).toEqual(['flat|full|open|10 destroy fail', 'flat|full|open|10 build pass']);
    expect(report.json.counts).toEqual({ pass: 1, fail: 1, inconclusive: 0 });
    // The path of the report is the last line printed; the output of the steps is printed before it.
    expect(lastLine(failed)).toBe(path.join(out, 'release-gate-report.md'));
    expect(failed.stdout).toContain('prepared');
    expect(failed.stdout).toContain('verdict fail');

    // A gate that passes: code 0, the same report with `verdict pass`.
    const out2 = path.join(tempDir('release-gate-out-'), 'out');
    const passed = run(repo, out2, [gate(out2, ['verdict pass'], 0, false)]);
    expect(passed.status).toBe(0);
    expect(readReport(passed).json.verdict).toBe('pass');
    expect(readReport(passed).md.split('\n')).toContain('verdict pass');
    expect(lastLine(passed)).toBe(path.join(out2, 'release-gate-report.md'));
  });

  it('a failing step leaves an error report', () => {
    const repo = makeRoot();
    const mark = path.join(tempDir('release-gate-marker-'), 'later');
    // A step before the gate fails: its code, `error`, the next steps do not run. No gate file: no row, counts 0.
    const out = path.join(tempDir('release-gate-out-'), 'out');
    const early = run(repo, out, [program('build', 'process.exit(7)'), program('later', marker(mark)), gate(out, ['verdict pass'], 0)]);
    expect(early.status).toBe(7);
    expect(existsSync(mark), 'the step after a failure did not run').toBe(false);
    expect(readReport(early).json.verdict).toBe('error');
    expect(readReport(early).json.rows).toEqual([]);
    expect(readReport(early).json.counts).toEqual({ pass: 0, fail: 0, inconclusive: 0 });
    expect(readReport(early).md.split('\n')).toContain('verdict error');
    expect(lastLine(early)).toBe(path.join(out, 'release-gate-report.md'));

    // The gate exits non-zero without a `verdict` line: `error` and its code; 1 when there is none (killed by a signal).
    const out2 = path.join(tempDir('release-gate-out-'), 'out');
    const silent = run(repo, out2, [gate(out2, ['boom'], 4, false)]);
    expect(silent.status).toBe(4);
    expect(readReport(silent).json.verdict).toBe('error');
    const out3 = path.join(tempDir('release-gate-out-'), 'out');
    const killed = run(repo, out3, [program('gate', 'process.kill(process.pid, "SIGKILL")')]);
    expect(killed.status).toBe(1);
    expect(readReport(killed).json.verdict).toBe('error');

    // The verdict is the last `verdict` line of the gate, and only exit 0 with `verdict pass` is a pass.
    const cases: Array<{ lines: string[]; code: number; verdict: string; status: number }> = [
      { lines: ['verdict pass'], code: 0, verdict: 'pass', status: 0 },
      { lines: ['verdict fail', 'verdict pass'], code: 0, verdict: 'pass', status: 0 },
      { lines: ['verdict pass', 'verdict fail'], code: 1, verdict: 'fail', status: 1 },
      { lines: ['verdict fail'], code: 0, verdict: 'error', status: 1 },
      { lines: ['verdict pass'], code: 5, verdict: 'error', status: 5 },
      { lines: ['verdict error'], code: 2, verdict: 'error', status: 2 },
      { lines: ['verdict error'], code: 0, verdict: 'error', status: 1 },
      { lines: ['done'], code: 0, verdict: 'error', status: 1 },
    ];
    for (const item of cases) {
      const dir = path.join(tempDir('release-gate-out-'), 'out');
      const ran = run(repo, dir, [gate(dir, item.lines, item.code, false)]);
      const label = JSON.stringify(item);
      expect(ran.status, label).toBe(item.status);
      expect(readReport(ran).json.verdict, label).toBe(item.verdict);
      expect(lastLine(ran), label).toBe(path.join(dir, 'release-gate-report.md'));
    }
  });
});
