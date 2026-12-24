import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// The job `runtime` of benchmark.yml measures the last core release and the candidate, then compares them.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflowFile = path.join(root, '.github/workflows/benchmark.yml');
const releaseScript = path.join(root, 'scripts/ci/release-baseline.mjs');
const NO_TAG = 'no stable neosyringe-core release tag on origin';
const SHA = 'bb389a8f'.padEnd(40, '0');
const TAG = 'neosyringe-core-v4.0.0';

const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
}

/** The env of the test run without the git variables of a hook and without the variables of a bench. */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(GIT_|NEOSYRINGE_BENCH_)/.test(name)));
  return {
    ...kept,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
    ...extra,
  };
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv(), stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function commit(dir: string, file: string): string {
  writeFileSync(path.join(dir, file), `${file}\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', file);
  return git(dir, 'rev-parse', 'HEAD');
}

/** A shell command under `name` in a new folder, to put first on PATH. */
function fakeBin(name: string, body: string): string {
  const bin = temp('runtime-bin-');
  const file = path.join(bin, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return bin;
}

const withPath = (bin: string): string => `${bin}${path.delimiter}${process.env.PATH ?? ''}`;

/** Runs the real script in a clone of `remote`, so it reads the tags of `remote` through `origin`. */
function releaseIn(remote: string) {
  const clone = path.join(temp('runtime-clone-'), 'clone');
  git(path.dirname(clone), 'clone', '-q', remote, clone);
  return runRelease(clone);
}

function runRelease(cwd: string) {
  const ran = spawnSync(process.execPath, [releaseScript], { cwd, encoding: 'utf8', env: cleanEnv() });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr.trim() };
}

/**
 * A repository that holds the prepare script and a plan naming two of its own commits, with a fake `pnpm` that writes
 * the folder and the arguments of each call. `prepare` runs the real script of that repository.
 */
function prepareFixture() {
  const repo = temp('runtime-prepare-');
  git(repo, 'init', '-q');
  const shas = [commit(repo, 'one.txt'), commit(repo, 'two.txt')] as const;
  const script = 'scripts/ci/prepare-performance-baselines.mjs';
  mkdirSync(path.join(repo, 'scripts/ci/lib'), { recursive: true });
  for (const file of [script, 'scripts/ci/lib/performance-plan.mjs', 'scripts/ci/lib/candidate.mjs', 'scripts/ci/lib/tarball-proof.mjs']) {
    writeFileSync(path.join(repo, file), readFileSync(path.join(root, file)));
  }
  const group = (id: string, baselineSha: string) => ({ id, baselineSha, sizes: [10], shapes: ['flat'], profiles: ['full'], modes: ['open'] });
  const plan = { schemaVersion: 1, processes: 5, samples: 7, groups: [group('g-one', shas[0]), group('g-two', shas[1])] };
  writeFileSync(path.join(repo, 'scripts/ci/performance-plan.json'), JSON.stringify(plan));
  symlinkSync(path.join(root, 'node_modules'), path.join(repo, 'node_modules'));
  const log = path.join(temp('runtime-pnpm-'), 'pnpm.log');
  const bin = fakeBin('pnpm', 'echo "$(pwd -P) $*" >> "$PNPM_LOG"');
  const prepare = (...args: string[]) => {
    const ran = spawnSync(process.execPath, [path.join(repo, script), ...args], {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({ PATH: withPath(bin), PNPM_LOG: log }),
    });
    return { status: ran.status, stderr: ran.stderr };
  };
  const calls = (): string[] => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  return { shas, prepare, calls, forget: () => rmSync(log, { force: true }) };
}

const builtIn = (directory: string): string[] => [`${directory} install --frozen-lockfile --ignore-scripts`, `${directory} build`];

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  env: Record<string, string>;
  with: Record<string, string>;
  continueOnError: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): Record<string, string> {
  return isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, String(item)])) : {};
}

function runtimeSteps(): Step[] {
  const workflow: unknown = parse(readFileSync(workflowFile, 'utf8'));
  const job = isRecord(workflow) && isRecord(workflow.jobs) ? workflow.jobs.runtime : undefined;
  if (!isRecord(job) || !Array.isArray(job.steps)) throw new Error('benchmark.yml has no job runtime');
  return job.steps.filter(isRecord).map((step) => ({
    ...(typeof step.id === 'string' ? { id: step.id } : {}),
    ...(typeof step.name === 'string' ? { name: step.name } : {}),
    ...(typeof step.uses === 'string' ? { uses: step.uses } : {}),
    ...(typeof step.run === 'string' ? { run: step.run } : {}),
    env: strings(step.env),
    with: strings(step.with),
    continueOnError: step['continue-on-error'] === true,
  }));
}

function namedStep(name: string): Step {
  const step = runtimeSteps().find((item) => item.name === name);
  if (!step) throw new Error(`the job runtime has no step ${name}`);
  return step;
}

type Outputs = Record<string, Record<string, string>>;

const expand = (text: string, outputs: Outputs): string =>
  text.replace(/\$\{\{\s*steps\.([\w-]+)\.outputs\.([\w-]+)\s*\}\}/g, (_, id: string, key: string) => outputs[id]?.[key] ?? '');

/** The `run` of a step as the runner starts it: `bash -e`, with the env of the step and the outputs of the steps before. */
function runStep(step: Step, cwd: string, outputs: Outputs, env: Record<string, string> = {}) {
  const script = path.join(temp('runtime-step-'), 'step.sh');
  writeFileSync(script, expand(step.run ?? '', outputs));
  const own = Object.fromEntries(Object.entries(step.env).map(([key, value]) => [key, expand(value, outputs)]));
  const ran = spawnSync('bash', ['-e', script], { cwd, encoding: 'utf8', env: cleanEnv({ ...env, ...own }) });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

interface Call {
  argv: string[];
  env: Record<string, string>;
  k?: string;
}

// Stands for `node` in the steps: it records each call, and answers for the two scripts whose stdout a step reads.
const RECORDER = `
import { appendFileSync, readFileSync } from 'node:fs';
const argv = process.argv.slice(2);
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('NEOSYRINGE_BENCH_')));
const k = env.NEOSYRINGE_BENCH_K_FROM ? readFileSync(env.NEOSYRINGE_BENCH_K_FROM, 'utf8') : undefined;
appendFileSync(process.env.CALLS, JSON.stringify({ argv, env, k }) + '\\n');
if (argv[0] === 'scripts/ci/release-baseline.mjs') process.stdout.write('tag=${TAG}\\nsha=${SHA}\\n');
if (argv[0] === 'tests/bench/union-k.mjs') process.stdout.write('the united k');
if (process.env.FAIL_BASELINE_MEASURE && env.NEOSYRINGE_BENCH_CORE_ROOT && !env.NEOSYRINGE_BENCH_CALIBRATE_ONLY) process.exit(1);
`;

/** Runs every `run` step of the job between the build and Compare, in order, with the recorder as `node`. */
function runJob(extra: Record<string, string> = {}) {
  const work = temp('runtime-work-');
  const runnerTemp = temp('runtime-temp-');
  const recorder = path.join(temp('runtime-recorder-'), 'recorder.mjs');
  writeFileSync(recorder, RECORDER);
  const callsFile = path.join(path.dirname(recorder), 'calls');
  const bin = fakeBin('node', `exec "${process.execPath}" "${recorder}" "$@"`);
  const outputs: Outputs = {};
  let status: number | null = 0;
  for (const step of runtimeSteps()) {
    if (!step.run || step.name === 'Build packages' || step.name === 'Compare') continue;
    const outputFile = path.join(temp('runtime-output-'), 'output');
    writeFileSync(outputFile, '');
    const ran = runStep(step, work, outputs, { ...extra, PATH: withPath(bin), CALLS: callsFile, RUNNER_TEMP: runnerTemp, GITHUB_OUTPUT: outputFile });
    status = ran.status;
    if (status !== 0) break;
    if (step.id) {
      outputs[step.id] = Object.fromEntries(readFileSync(outputFile, 'utf8').split('\n').filter(Boolean).map((line) => line.split('=') as [string, string]));
    }
  }
  const calls = existsSync(callsFile) ? readFileSync(callsFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Call) : [];
  return { status, calls, runnerTemp };
}

function labelOf(call: Call): string {
  if (call.argv[0] !== 'tests/bench/runtime-cost.mjs') return call.argv[0] ?? '';
  const side = call.env.NEOSYRINGE_BENCH_CORE_ROOT ? 'baseline' : 'candidate';
  return `${call.env.NEOSYRINGE_BENCH_CALIBRATE_ONLY === '1' ? 'calibrate' : 'measure'} ${side}`;
}

function metric(value: number) {
  return {
    unit: 'ns',
    processes: Array.from({ length: 5 }, () => Array.from({ length: 7 }, () => value)),
    processMedians: Array.from({ length: 5 }, () => value),
    median: value,
    mad: 0,
  };
}

function report(warmResolve: number) {
  return {
    environment: { node: 'v22.0.0', typescript: '5.9.3', cpu: 'test-cpu', flags: '["--expose-gc"]' },
    params: { sizes: [10], shapes: ['flat'], profiles: ['full'], modes: ['open'], processes: 5, samples: 7, resolveCount: 1000 },
    cases: [{ shape: 'flat', profile: 'full', mode: 'open', size: 10, metrics: { create: metric(100), 'warm-resolve': metric(warmResolve) } }],
  };
}

/** Runs the Compare step script on two written reports. */
function compare(candidateWarmResolve: number) {
  const work = temp('runtime-compare-');
  symlinkSync(path.join(root, 'scripts'), path.join(work, 'scripts'));
  writeFileSync(path.join(work, 'runtime-baseline-report.json'), JSON.stringify(report(100)));
  writeFileSync(path.join(work, 'runtime-report.json'), JSON.stringify(report(candidateWarmResolve)));
  const ran = runStep(namedStep('Compare'), work, { baseline: { tag: TAG, sha: SHA } });
  const file = path.join(work, 'comparison.txt');
  const lines = existsSync(file) ? readFileSync(file, 'utf8').trimEnd().split('\n') : [];
  const verdicts = Object.fromEntries(lines.map((line) => line.split('\t')).filter((cells) => cells.length === 10).map((cells) => [cells[4], cells[9]]));
  return { status: ran.status, lines, verdicts };
}

describe('the baseline of the runtime job', () => {
  it('picks the highest stable core release by semver order', () => {
    const remote = temp('runtime-remote-');
    git(remote, 'init', '-q');
    commit(remote, 'one.txt');
    git(remote, 'tag', 'neosyringe-core-v4.9.0');
    const release = commit(remote, 'two.txt');
    git(remote, 'tag', '-a', '-m', 'release', 'neosyringe-core-v4.10.0');
    commit(remote, 'three.txt');
    for (const tag of ['neosyringe-core-v4.11.0-beta.1', 'neosyringe-v9.0.0', 'neosyringe-plugin-v9.0.0', 'neosyringe-core-extra-v9.0.0']) {
      git(remote, 'tag', tag);
    }
    expect(releaseIn(remote)).toEqual({ status: 0, stdout: `tag=neosyringe-core-v4.10.0\nsha=${release}\n`, stderr: '' });
  });

  it('refuses a remote without a stable core release tag', () => {
    const remote = temp('runtime-remote-');
    git(remote, 'init', '-q');
    commit(remote, 'one.txt');
    const refused = { status: 1, stdout: '', stderr: NO_TAG };
    expect(releaseIn(remote), 'no tag at all').toEqual(refused);
    git(remote, 'tag', 'neosyringe-core-v5.0.0-rc.1');
    git(remote, 'tag', 'neosyringe-v5.0.0');
    expect(releaseIn(remote), 'a prerelease and another package').toEqual(refused);
    // A remote that cannot be read is not a remote without a release: the error of git comes out.
    const alone = temp('runtime-alone-');
    git(alone, 'init', '-q');
    const unread = runRelease(alone);
    expect(unread.status).toBe(1);
    expect(unread.stderr).toContain("'origin' does not appear to be a git repository");
    expect(unread.stderr).not.toContain(NO_TAG);
  });

  it('prepares the given revision only, and every plan baseline without it', () => {
    const { shas, prepare, calls, forget } = prepareFixture();
    const one = temp('runtime-out-');
    const given = prepare('--revision', shas[0], '--out', one);
    expect(given.status, given.stderr).toBe(0);
    expect(readdirSync(one)).toEqual([shas[0]]);
    expect(calls()).toEqual(builtIn(path.join(one, shas[0])));
    forget();
    const all = temp('runtime-out-');
    const planned = prepare('--out', all);
    expect(planned.status, planned.stderr).toBe(0);
    expect(readdirSync(all).sort()).toEqual([...shas].sort());
    expect(calls()).toEqual(shas.flatMap((sha) => builtIn(path.join(all, sha))));
  });

  it('refuses a bad baseline revision', () => {
    const { shas, prepare, calls } = prepareFixture();
    const out = path.join(temp('runtime-out-'), 'never');
    for (const bad of [['--revision', 'HEAD'], ['--revision', shas[0].slice(0, 39)], ['--revision', `${shas[0]}0`], ['--revision']]) {
      const ran = prepare('--out', out, ...bad);
      expect(ran.status, bad.join(' ')).not.toBe(0);
      expect(ran.stderr, bad.join(' ')).toContain('invalid baseline revision');
    }
    expect(existsSync(out)).toBe(false);
    expect(calls()).toEqual([]);
  });
});

describe('the runtime job', () => {
  it('the runtime job measures the release and the candidate with one k', () => {
    const { status, calls, runnerTemp } = runJob();
    expect(status).toBe(0);
    expect(calls.map(labelOf)).toEqual([
      'scripts/ci/release-baseline.mjs',
      'scripts/ci/prepare-performance-baselines.mjs',
      'calibrate baseline',
      'calibrate candidate',
      'tests/bench/union-k.mjs',
      'measure baseline',
      'measure candidate',
    ]);
    const [, prepare, baseCalibration, nextCalibration, union, baseline, candidate] = calls as [Call, Call, Call, Call, Call, Call, Call];
    const out = prepare.argv[4] ?? '';
    expect(prepare.argv.slice(1)).toEqual(['--revision', SHA, '--out', out]);
    expect(out.startsWith(`${runnerTemp}${path.sep}`), out).toBe(true);
    for (const call of [baseCalibration, baseline]) expect(call.env.NEOSYRINGE_BENCH_CORE_ROOT).toBe(path.join(out, SHA));
    expect(union.argv.slice(1)).toEqual([baseCalibration.env.NEOSYRINGE_BENCH_REPORT, nextCalibration.env.NEOSYRINGE_BENCH_REPORT]);
    expect([baseline.k, candidate.k]).toEqual(['the united k', 'the united k']);
    expect([baseline.env.NEOSYRINGE_BENCH_REPORT, candidate.env.NEOSYRINGE_BENCH_REPORT]).toEqual(['runtime-baseline-report.json', 'runtime-report.json']);
    for (const call of [baseCalibration, nextCalibration, baseline, candidate]) {
      expect(call.env).toMatchObject({
        NEOSYRINGE_BENCH_SIZES: '10',
        NEOSYRINGE_BENCH_SHAPES: 'flat',
        NEOSYRINGE_BENCH_PROFILES: 'full',
        NEOSYRINGE_BENCH_MODES: 'open',
        NEOSYRINGE_BENCH_RESOLVE_COUNT: '1000',
      });
    }
    // A baseline that cannot be measured fails the step, before the candidate is measured.
    const failed = runJob({ FAIL_BASELINE_MEASURE: '1' });
    expect(failed.status).toBe(1);
    expect(failed.calls.map(labelOf).at(-1)).toBe('measure baseline');
  });

  it('Compare always compares both reports and names the baseline', () => {
    const ran = compare(100);
    expect(ran.lines[0]).toBe(`baseline: ${TAG} (${SHA})`);
    expect(ran.status).toBe(0);
    expect(ran.verdicts).toMatchObject({ create: 'pass', 'warm-resolve': 'pass' });
    expect(ran.lines.at(-1)).toBe('verdict pass');
    expect(namedStep('Compare').continueOnError).toBe(true);
    const upload = runtimeSteps().find((step) => step.uses?.startsWith('actions/upload-artifact@'));
    expect(upload?.with.path?.trim().split('\n')).toEqual(['runtime-baseline-report.json', 'runtime-report.json', 'comparison.txt']);
    const workflow = readFileSync(workflowFile, 'utf8');
    expect(workflow).not.toContain('skipped');
    expect(workflow).not.toContain('tests/bench/baselines');
  });

  it('Compare reads fail on a warm-resolve 20 percent slower', () => {
    const ran = compare(120);
    expect(ran.status).toBe(1);
    expect(ran.verdicts).toMatchObject({ create: 'pass', 'warm-resolve': 'fail' });
    expect(ran.lines.at(-1)).toBe('verdict fail');
  });

  it('runtime-cost.md says the benchmark runs at night', () => {
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/runtime-cost.md'), 'utf8');
    const from = doc.indexOf('\n## CI\n');
    const section = doc.slice(from, doc.indexOf('\n## ', from + 1));
    expect(section).toContain('chaque nuit');
    expect(section).toContain('`workflow_dispatch`');
    expect(section).not.toContain('banc de la pull request');
  });

  it('runtime-cost.md describes the measured baseline and its TypeScript limit', () => {
    const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
    const doc = read('contributing/benchmarks/runtime-cost.md');
    const from = doc.indexOf('\n## CI\n');
    const section = doc.slice(from, doc.indexOf('\n## ', from + 1));
    for (const text of [
      'scripts/ci/release-baseline.mjs', 'neosyringe-core-vX.Y.Z', 'scripts/ci/prepare-performance-baselines.mjs --revision',
      '$RUNNER_TEMP', 'tests/bench/union-k.mjs', 'NEOSYRINGE_BENCH_CORE_ROOT', 'baseline: <tag> (<sha>)',
      'TypeScript', 'tests/bench/runtime-cost.mjs:39',
    ]) {
      expect(section, text).toContain(text);
    }
    expect(doc).not.toContain('tests/bench/baselines');
    expect(doc).not.toContain('comparison skipped');
    expect(read('tests/bench/runtime-cost.mjs').split('\n')[38]).toContain('benchmark TypeScript versions differ');
    // cited range of the workflow -> what its first and last line must hold
    const named: Record<string, [RegExp, RegExp]> = {
      '8': [/A shared runner is too noisy/, /A shared runner is too noisy/],
      '24-26': [/- name: Release baseline/, /release-baseline\.mjs >> "\$GITHUB_OUTPUT"/],
      '28-31': [/- name: Prepare baseline/, /prepare-performance-baselines\.mjs --revision/],
      '35-41': [/- name: Runtime bench/, /NEOSYRINGE_BENCH_RESOLVE_COUNT: '1000'/],
      '45-48': [/CALIBRATE_ONLY=1 .*baseline-calibration\.json/, /export NEOSYRINGE_BENCH_K_FROM=/],
      '49-50': [/NEOSYRINGE_BENCH_CORE_ROOT=.*runtime-baseline-report\.json/, /REPORT=runtime-report\.json/],
      '53-61': [/- name: Compare/, /tee -a comparison\.txt/],
      '54': [/continue-on-error: true/, /continue-on-error: true/],
      '63-72': [/- name: Upload benchmark/, /^\s+comparison\.txt$/],
    };
    const workflow = read('.github/workflows/benchmark.yml').split('\n');
    const cited = [...section.matchAll(/\.github\/workflows\/benchmark\.yml:(\d+(?:-\d+)?)|`:(\d+(?:-\d+)?)`/g)].map((match) => match[1] ?? match[2] ?? '');
    expect([...new Set(cited)].sort()).toEqual(Object.keys(named).sort());
    for (const [range, [first, last]] of Object.entries(named)) {
      const [start = 0, end = start] = range.split('-').map(Number);
      expect(workflow[start - 1], range).toMatch(first);
      expect(workflow[end - 1], range).toMatch(last);
    }
  });
});
