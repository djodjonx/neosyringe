import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { assertReport, compareBudget, distribution } from '../../scripts/ci/lib/performance-budget.mjs';
import type { BenchCase, BenchEnvironment, BenchReport, MetricReport } from '../../scripts/ci/lib/performance-budget.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(root, 'scripts/ci/performance-budget.mjs');
const scratch: string[] = [];

const environment: BenchEnvironment = {
  node: 'v22.0.0',
  typescript: '5.9.3',
  sha: 'a'.repeat(40),
  dirty: false,
  cpu: 'test-cpu',
  cores: 4,
  memory: 1000,
  os: 'test',
  flags: '["--expose-gc"]',
  timerResolutionNs: 50_000,
};

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 't05-budget-'));
  scratch.push(dir);
  return dir;
}

function metric(value: number, processCount = 5, perProcess = 7): MetricReport {
  return {
    unit: 'ns/op',
    processes: Array.from({ length: processCount }, () => Array.from({ length: perProcess }, () => value)),
    processMedians: Array.from({ length: processCount }, () => value),
    median: value,
    mad: 0,
  };
}

function report(metrics: Readonly<Record<string, MetricReport>>, env: BenchEnvironment = environment): BenchReport {
  return {
    environment: env,
    params: {
      sizes: [10],
      shapes: ['flat'],
      profiles: ['full'],
      modes: ['open'],
      processes: 5,
      samples: 7,
      resolveCount: 1000,
      resolveBatches: 7,
    },
    cases: [{ shape: 'flat', profile: 'full', mode: 'open', size: 10, metrics }],
  };
}

function runCli(baseline: BenchReport, candidate: BenchReport, strict = false): {
  status: number | null;
  stdout: string;
  stderr: string;
  before: Buffer;
  after: Buffer;
} {
  const dir = tempDir();
  const baselinePath = path.join(dir, 'baseline.json');
  const candidatePath = path.join(dir, 'candidate.json');
  writeFileSync(baselinePath, `${JSON.stringify(baseline)}\n`);
  writeFileSync(candidatePath, `${JSON.stringify(candidate)}\n`);
  const before = readFileSync(baselinePath);
  const run = spawnSync(process.execPath, [cli, '--baseline', baselinePath, '--candidate', candidatePath, ...(strict ? ['--strict'] : [])], {
    encoding: 'utf8',
    cwd: root,
  });
  return {
    status: run.status,
    stdout: run.stdout,
    stderr: run.stderr,
    before,
    after: readFileSync(baselinePath),
  };
}

// A metric whose five processes have these medians. Each process holds seven equal samples.
function fromMedians(medians: readonly number[]): MetricReport {
  const middle = [...medians].sort((a, b) => a - b)[Math.floor(medians.length / 2)] ?? 0;
  return {
    unit: 'ns',
    processes: medians.map((value) => Array.from({ length: 7 }, () => value)),
    processMedians: [...medians],
    median: middle,
    mad: 0,
  };
}

function flatMedians(value: number): readonly number[] {
  return [value, value, value, value, value];
}

interface Row {
  readonly shape?: string;
  readonly profile: string;
  readonly mode?: string;
  readonly size: number;
  readonly metrics: Readonly<Record<string, readonly number[]>>;
}

function rowsReport(rows: readonly Row[]): BenchReport {
  const base = report({});
  return {
    environment,
    params: base.params,
    cases: rows.map((row) => ({
      shape: row.shape ?? 'flat',
      profile: row.profile,
      mode: row.mode ?? 'open',
      size: row.size,
      metrics: Object.fromEntries(Object.entries(row.metrics).map(([name, medians]) => [name, fromMedians(medians)])),
    })),
  };
}

// The verdict column of the row `shape profile mode size metric` of a budget table.
function verdictOf(stdout: string, key: string): string | undefined {
  const line = stdout.split('\n').find((item) => item.startsWith(`${key}\t`));
  return line?.split('\t').at(-1);
}

const importRow = (value: readonly number[], at: Partial<Row> = {}): Row => ({
  profile: 'minimal',
  size: 10,
  ...at,
  metrics: { import: value },
});

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('performance budget', () => {
  it('distribution guard', () => {
    expect(() => distribution([1, 2, 3, 4])).toThrow('five positive process medians required');
    expect(() => distribution([1, 2, 3, 4, 0])).toThrow('five positive process medians required');
  });

  it('artificial regression', () => {
    const run = runCli(
      report({ 'warm-resolve': metric(100) }),
      report({ 'warm-resolve': metric(125) }),
    );
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('fail');
  });

  it('within noise', () => {
    const baseline = distribution([100, 100, 100, 100, 100]);
    const candidate = distribution([50, 100, 125, 150, 200]);
    const verdict = compareBudget(baseline, candidate);
    const delta = (candidate?.median ?? Number.NaN) - (baseline?.median ?? Number.NaN);
    expect(verdict?.ratio).toBe(1.25);
    expect(verdict !== undefined && delta <= verdict.noise).toBe(true);
    expect(verdict?.verdict).toBe('inconclusive');
  });

  it('no recalibration', () => {
    const run = runCli(
      report({ 'warm-resolve': metric(100) }),
      report({ 'warm-resolve': metric(125) }),
    );
    expect(run.status).toBe(1);
    expect(Buffer.compare(run.before, run.after)).toBe(0);
  });

  it('sample-count guard', () => {
    const shortProcesses = runCli(
      report({ 'warm-resolve': metric(100) }),
      report({ 'warm-resolve': metric(100, 4, 7) }),
    );
    expect(shortProcesses.status).toBe(1);
    expect(`${shortProcesses.stdout}\n${shortProcesses.stderr}`).toContain(
      'at least 7 samples per process and 5 processes required',
    );
    const shortSamples = runCli(
      report({ 'warm-resolve': metric(100) }),
      report({ 'warm-resolve': metric(100, 5, 6) }),
    );
    expect(shortSamples.status).toBe(1);
    expect(`${shortSamples.stdout}\n${shortSamples.stderr}`).toContain(
      'at least 7 samples per process and 5 processes required',
    );
  });

  it('environment mismatch', () => {
    const base = report({ 'warm-resolve': metric(100) });
    expect(() => assertReport(base, report({ 'warm-resolve': metric(100) }, { ...environment, node: 'other' })))
      .toThrow('environment mismatch: node');
    expect(() => assertReport(base, report({ 'warm-resolve': metric(100) }, { ...environment, cpu: 'other' })))
      .toThrow('environment mismatch: cpu');
    expect(() => assertReport(base, report({ 'warm-resolve': metric(100) }, { ...environment, flags: '[]' })))
      .toThrow('environment mismatch: flags');
  });

  it('import sample exemption', () => {
    const imported: MetricReport = {
      unit: 'ns',
      processes: Array.from({ length: 5 }, () => [1]),
      processMedians: [1, 1, 1, 1, 1],
      median: 1,
      mad: 0,
    };
    const names = assertReport(
      report({ import: imported, 'warm-resolve': metric(100) }),
      report({ import: imported, 'warm-resolve': metric(100) }),
    ) ?? [];
    expect([...names]).toContain('import');
  });

  it('typescript mismatch', () => {
    const base = report({ 'warm-resolve': metric(100) });
    expect(() => assertReport(base, report({ 'warm-resolve': metric(100) }, { ...environment, typescript: '0.0.0' })))
      .toThrow('environment mismatch: typescript');
  });

  it('params mismatch', () => {
    const base = report({ 'warm-resolve': metric(100) });
    const other: BenchReport = { ...base, params: { ...base.params, samples: 8 } };
    expect(() => assertReport(base, other)).toThrow('params mismatch');
  });

  it('params k mismatch', () => {
    const base = report({ 'warm-resolve': metric(100) });
    const left: BenchReport = { ...base, params: { ...base.params, k: { 'flat|full|open|10': { create: 64 } } } };
    const right: BenchReport = { ...base, params: { ...base.params, k: { 'flat|full|open|10': { create: 128 } } } };
    expect(() => assertReport(left, right)).toThrow('params mismatch');
  });

  it('an errored candidate case keeps the other cases compared', () => {
    const rowK = { create: 1000 };
    const caseOf = (size: number): BenchCase => ({
      shape: 'flat', profile: 'full', mode: 'open', size, metrics: { 'warm-resolve': metric(100) },
    });
    const base = report({});
    const baseline: BenchReport = {
      environment,
      params: { ...base.params, sizes: [10, 100], k: { 'flat|full|open|10': rowK, 'flat|full|open|100': rowK } },
      cases: [caseOf(10), caseOf(100)],
    };
    const candidate: BenchReport = {
      environment,
      params: { ...base.params, sizes: [10, 100], k: { 'flat|full|open|10': rowK } },
      cases: [caseOf(10), { shape: 'flat', profile: 'full', mode: 'open', size: 100, error: 'batch k exceeded' }],
    };
    const run = runCli(baseline, candidate);
    expect(run.status).toBe(1);
    expect(`${run.stdout}\n${run.stderr}`).not.toContain('params mismatch');
    const lines = run.stdout.split('\n');
    expect(lines).toContain('flat\tfull\topen\t10\twarm-resolve\t100\t100\t1.000\t0.000\tpass');
    expect(lines).toContain('flat\tfull\topen\t100\t-\t-\t-\t-\t-\tfail');
    expect(lines).toContain('verdict fail');
  });

  it('a different k for a measured case is refused', () => {
    const caseOf = (size: number): BenchCase => ({
      shape: 'flat', profile: 'full', mode: 'open', size, metrics: { 'warm-resolve': metric(100) },
    });
    const base = report({});
    const make = (width: number, second: BenchCase): BenchReport => ({
      environment,
      params: {
        ...base.params,
        sizes: [10, 100],
        k: { 'flat|full|open|10': { create: width }, 'flat|full|open|100': { create: 1000 } },
      },
      cases: [caseOf(10), second],
    });
    expect(() => assertReport(make(1000, caseOf(100)), make(10_000, caseOf(100))))
      .toThrow('params mismatch: k flat|full|open|10');
    const errored: BenchCase = { shape: 'flat', profile: 'full', mode: 'open', size: 100, error: 'batch k exceeded' };
    expect(() => assertReport(make(1000, caseOf(100)), make(10_000, errored)))
      .toThrow('params mismatch: k flat|full|open|10');
    expect(assertReport(make(1000, caseOf(100)), make(1000, errored))).toContain('warm-resolve');
  });

  it('empty report is refused', () => {
    const base = report({ 'warm-resolve': metric(100) });
    const empty: BenchReport = { ...base, cases: [] };
    const run = runCli(empty, empty);
    expect(run.status).toBe(1);
    expect(`${run.stdout}\n${run.stderr}`).toContain('report has no case');
  });

  it('missing baseline case fails', () => {
    const base = report({ 'warm-resolve': metric(100) });
    const run = runCli(base, { ...base, cases: [] });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('fail');
  });

  it('errored case fails', () => {
    const base = report({ 'warm-resolve': metric(100) });
    const item = base.cases[0];
    if (!item) throw new Error('missing case');
    const run = runCli(base, { ...base, cases: [{ ...item, error: 'compile failed' }] });
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('fail');
  });

  it('missing metric fails', () => {
    const run = runCli(
      report({ 'warm-resolve': metric(100), create: metric(50) }),
      report({ 'warm-resolve': metric(100) }),
    );
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('fail');
  });

  it('recomputes medians from processes', () => {
    const lied: MetricReport = {
      ...metric(200),
      processMedians: [100, 100, 100, 100, 100],
      median: 100,
      mad: 0,
    };
    const run = runCli(report({ 'warm-resolve': metric(100) }), report({ 'warm-resolve': lied }));
    expect(run.status).toBe(1);
  });

  it('large build is exempt from the five-median rule', () => {
    const warm = metric(100);
    const buildOf = (value: number): MetricReport => ({
      unit: 'ms',
      processes: [Array.from({ length: 7 }, () => value)],
      processMedians: [value],
      median: value,
      mad: 0,
    });
    const make = (buildMedian: number): BenchReport => ({
      environment,
      params: {
        sizes: [1000],
        shapes: ['flat'],
        profiles: ['full'],
        modes: ['open'],
        processes: 5,
        samples: 7,
        resolveCount: 1000,
        resolveBatches: 7,
      },
      cases: [{
        shape: 'flat',
        profile: 'full',
        mode: 'open',
        size: 1000,
        metrics: { 'warm-resolve': warm, build: buildOf(buildMedian) },
      }],
    });
    const run = runCli(make(10), make(40));
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('exempt');
    const small = report({ 'warm-resolve': warm, build: buildOf(10) });
    expect(() => assertReport(small, small)).toThrow('at least 7 samples per process and 5 processes required');
  });
});

describe('import minimal 10 residual', () => {
  const covered = 'flat\tminimal\topen\t10\timport';

  it('import minimal 10 over 1.10 is a residual, not a pass', () => {
    const run = runCli(rowsReport([importRow(flatMedians(100))]), rowsReport([importRow(flatMedians(115))]), true);
    expect(verdictOf(run.stdout, covered)).toBe('residual');
    expect(run.stdout.split('\n')).toContain('verdict pass');
    expect(run.status).toBe(0);
  });

  it('the residual cap holds at 1.10, 1.20 and above 1.20', () => {
    const wrong: string[] = [];
    for (const [shape, mode] of [['flat', 'open'], ['chain', 'closed'], ['multi', 'open'], ['diamond', 'closed']]) {
      const at = { shape, mode };
      for (const [candidate, verdict, status] of [
        [1100, 'pass', 0],
        [1101, 'residual', 0],
        [1200, 'residual', 0],
        [1201, 'fail', 1],
      ] as const) {
        const run = runCli(
          rowsReport([importRow(flatMedians(1000), at)]),
          rowsReport([importRow(flatMedians(candidate), at)]),
        );
        const got = verdictOf(run.stdout, `${shape}\tminimal\t${mode}\t10\timport`);
        if (got !== verdict || run.status !== status) wrong.push(`${shape} ${mode} ${candidate}: ${got} exit ${run.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the residual cap covers no other row', () => {
    const others: readonly [Row, string][] = [
      [{ profile: 'full', size: 10, metrics: { import: flatMedians(100) } }, 'flat\tfull\topen\t10\timport'],
      [{ profile: 'minimal', size: 100, metrics: { import: flatMedians(100) } }, 'flat\tminimal\topen\t100\timport'],
      [{ profile: 'minimal', size: 10, shape: 'chain', metrics: { build: flatMedians(100) } }, 'chain\tminimal\topen\t10\tbuild'],
      [{ profile: 'minimal', size: 10, shape: 'diamond', metrics: { create: flatMedians(100) } }, 'diamond\tminimal\topen\t10\tcreate'],
    ];
    const scaled = (row: Row): Row => ({
      ...row,
      metrics: Object.fromEntries(Object.entries(row.metrics).map(([name]) => [name, flatMedians(115)])),
    });
    const baseline = rowsReport([importRow(flatMedians(100)), ...others.map(([row]) => row)]);
    const candidate = rowsReport([importRow(flatMedians(115)), ...others.map(([row]) => scaled(row))]);
    const run = runCli(baseline, candidate);
    expect(verdictOf(run.stdout, covered)).toBe('residual');
    for (const [, key] of others) expect(verdictOf(run.stdout, key), key).toBe('fail');
    expect(run.status).toBe(1);
  });

  it('a residual row does not hide a fail or an inconclusive row', () => {
    const warm = (medians: readonly number[]): Row => ({ profile: 'full', size: 10, metrics: { 'warm-resolve': medians } });
    const failing = runCli(
      rowsReport([importRow(flatMedians(100)), warm(flatMedians(100))]),
      rowsReport([importRow(flatMedians(115)), warm(flatMedians(125))]),
    );
    expect(verdictOf(failing.stdout, covered)).toBe('residual');
    expect(failing.stdout.split('\n')).toContain('verdict fail');
    expect(failing.status).toBe(1);
    const noisy = [50, 100, 125, 150, 200];
    for (const order of ['residual first', 'residual last']) {
      const rows = (residual: Row, other: Row) => (order === 'residual first' ? [residual, other] : [other, residual]);
      const run = runCli(
        rowsReport(rows(importRow(flatMedians(100)), warm(flatMedians(100)))),
        rowsReport(rows(importRow(flatMedians(115)), warm(noisy))),
      );
      expect(verdictOf(run.stdout, covered), order).toBe('residual');
      expect(verdictOf(run.stdout, 'flat\tfull\topen\t10\twarm-resolve'), order).toBe('inconclusive');
      expect(run.stdout.split('\n'), order).toContain('verdict inconclusive');
      expect(run.status, order).toBe(0);
    }
  });

  it('the residual needs a delta above the noise and wins over inconclusive', () => {
    const baseline = rowsReport([importRow(flatMedians(100))]);
    // noise 12 (between 10% and 15% of 100), delta 15: above the noise, so residual and not inconclusive.
    const above = runCli(baseline, rowsReport([importRow([109, 109, 115, 121, 121])]), true);
    expect(verdictOf(above.stdout, covered)).toBe('residual');
    expect(above.stdout.split('\n')).toContain('verdict pass');
    expect(above.status).toBe(0);
    // noise 15 = delta 15 and noise 20 > delta 15: never residual.
    for (const medians of [[107.5, 107.5, 115, 122.5, 122.5], [105, 105, 115, 125, 125]]) {
      const run = runCli(baseline, rowsReport([importRow(medians)]));
      expect(verdictOf(run.stdout, covered), medians.join()).toBe('inconclusive');
    }
  });

  it('the residual is declared once and other rows keep 1.10', () => {
    const lib = readFileSync(path.join(root, 'scripts/ci/lib/performance-budget.mjs'), 'utf8');
    const cliSource = readFileSync(cli, 'utf8');
    expect(lib.match(/1\.20?\b/g) ?? []).toHaveLength(1);
    expect(lib.match(/'minimal'/g) ?? []).toHaveLength(1);
    expect(cliSource).not.toMatch(/1\.20?\b|'minimal'/);
    const run = runCli(
      rowsReport([importRow(flatMedians(1000)), { profile: 'full', size: 10, metrics: { import: flatMedians(1000) } }]),
      rowsReport([importRow(flatMedians(1101)), { profile: 'full', size: 10, metrics: { import: flatMedians(1101) } }]),
    );
    expect(verdictOf(run.stdout, covered)).toBe('residual');
    expect(verdictOf(run.stdout, 'flat\tfull\topen\t10\timport')).toBe('fail');
  });

  it('the dossier records the residual and amends the not-accepted lines', () => {
    const read = (file: string): string => readFileSync(path.join(root, 'contributing/release', file), 'utf8');
    const qualification = read('qualification.md');
    const paragraph = qualification.split('\n\n').find((item) => item.includes('49118076170')) ?? '';
    for (const text of [
      '2026-12-14', 'residual', '`import`', '`minimal`', 'size 10', '1.108 to 1.198', '49032332363', '49118076170',
      '49140463765', '1.20', 'user', 'No other fail',
    ]) {
      expect(paragraph, text).toContain(text);
    }
    const accepted = qualification.split('\n').find((item) => item.startsWith('- The fails of run `49032332363`')) ?? '';
    expect(accepted).not.toContain('They are not residual limits.');
    for (const text of ['except', '`import`', '`minimal`', 'size 10', 'residual', '2026-12-14']) {
      expect(accepted, text).toContain(text);
    }
    expect(qualification).toContain('`import` size 10: 4 rows (1.108 to 1.132).');
    expect(qualification).toContain('Not accepted. Open in #243.');
    const pointers: readonly [string, string][] = [
      ['exact-archives.md', 'They are not accepted.'],
      ['production-readiness.md', 'and are not accepted.'],
    ];
    for (const [file, kept] of pointers) {
      const line = read(file).split('\n').find((item) => item.includes(kept)) ?? '';
      expect(line, file).toContain(kept);
      for (const text of ['2026-12-14', 'residual', '`import`', '`minimal`', 'size 10', 'qualification.md']) {
        expect(line, `${file} ${text}`).toContain(text);
      }
    }
  });

  it('every performance-budget citation in runtime-cost.md points at the code it names', () => {
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/runtime-cost.md'), 'utf8');
    const source = (file: string): string[] => readFileSync(path.join(root, file), 'utf8').split('\n');
    const files = {
      lib: source('scripts/ci/lib/performance-budget.mjs'),
      cli: source('scripts/ci/performance-budget.mjs'),
    };
    // cited range -> what its first and last line must hold
    const named: Record<string, [RegExp, RegExp]> = {
      'lib:8': [/samples\.length < 5/, /samples\.length < 5/],
      'lib:20-27': [/export function compareBudget/, /^}/],
      'lib:24-26': [/ratio > 1\.1 && delta > noise/, /verdict: 'pass'/],
      'lib:33-38': [/k is compared per case/, /^}/],
      'lib:40-49': [/function assertBatchK/, /^}/],
      'lib:51-58': [/function assertEnvironment/, /params mismatch/],
      'lib:65-67': [/name === 'build' && size >= 1000/, /return;/],
      'lib:65-72': [/name === 'build' && size >= 1000/, /if \(short\) throw/],
      'lib:70-71': [/import runs once per process/, /if \(name === 'import'\) return/],
      'lib:75-77': [/export function assertReport/, /report has no case/],
      'lib:95': [/export const RESIDUAL = /, /cap: 1\.2/],
      'lib:97-100': [/function limitOf/, /^}/],
      'cli:1': [/Compares two runtime reports/, /Compares two runtime reports/],
      'cli:7-10': [/args\.length !== 4/, /^}/],
      'cli:14-16': [/readFileSync\(baselinePath\)/, /readFileSync\(candidatePath/],
      'cli:21-22': [/console\.error\(error instanceof Error/, /process\.exit\(1\)/],
      'cli:31-33': [/function mediansFromProcesses/, /^}/],
      'cli:43-59': [/for \(const item of baseline\.cases/, /^\s*}$/],
      'cli:48-51': [/if \(!other \|\| item\.error \|\| other\.error\)/, /^\s*}$/],
      'cli:60-68': [/Sizes 1000 and 5000 publish one build group/, /^\s*}$/],
      'cli:69-70': [/const leftDist = distribution/, /const rightDist = distribution/],
      'cli:71': [/compareBudget\(leftDist, rightDist, /, /compareBudget\(leftDist, rightDist, /],
      'cli:90': [/process\.exit\(summary === 'fail' \? 1/, /process\.exit\(summary === 'fail' \? 1/],
    };
    const wrong: string[] = [];
    let cited = 0;
    for (const text of doc.split('\n')) {
      let last = '';
      for (const match of text.matchAll(/([\w./-]+\.mjs):(\d+(?:-\d+)?)|`:(\d+(?:-\d+)?)`/g)) {
        const [, file, full, bare] = match;
        if (file) last = file;
        if (!last.endsWith('performance-budget.mjs')) continue;
        if (bare) {
          wrong.push(`:${bare}: bare citation after ${last}`);
          continue;
        }
        const which = file === 'scripts/ci/lib/performance-budget.mjs' ? 'lib' : file === 'scripts/ci/performance-budget.mjs' ? 'cli' : undefined;
        const ref = full ?? '';
        const patterns = which ? named[`${which}:${ref}`] : undefined;
        if (!which || !patterns) {
          wrong.push(`${file}:${ref}: not a known citation`);
          continue;
        }
        cited += 1;
        const lines = files[which];
        const [from = 0, to = from] = ref.split('-').map(Number);
        if (!patterns[0].test(lines[from - 1] ?? '') || !patterns[1].test(lines[to - 1] ?? '')) {
          wrong.push(`${which}:${ref}: ${lines[from - 1]?.trim()} ... ${lines[to - 1]?.trim()}`);
        }
      }
    }
    expect(cited).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
    const budget = doc.slice(doc.indexOf('\n## Budget'), doc.indexOf('\n## ', doc.indexOf('\n## Budget') + 1));
    for (const text of ['`residual`', '1,20', '`import`', '`minimal`', 'taille 10', 'scripts/ci/lib/performance-budget.mjs:95']) {
      expect(budget, text).toContain(text);
    }
  });
});
