import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cli = path.join(root, 'scripts/ci/size-budget.mjs');
const lib = path.join(root, 'scripts/ci/lib/size-budget.mjs');
const bench = path.join(root, 'tests/bench/runtime-cost.mjs');
const doc = path.join(root, 'contributing/benchmarks/size-budget.md');
const scratch: string[] = [];
const REAL_TIMEOUT = 600_000;

type Profile = 'full' | 'minimal';
type Budget = Record<Profile, number>;

interface LibSurface {
  SIZE_BUDGET: Budget;
  budgetProblems: (budget: Budget, markdown: string) => string[];
}

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

afterAll(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'size-budget-'));
  scratch.push(dir);
  return dir;
}

function runCli(args: string[], env: Record<string, string> = {}): Run {
  const run = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, ...env },
  });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

interface FixtureCase {
  shape: string;
  profile: string;
  mode: string;
  size: number;
  module?: { min?: unknown };
  error?: string;
}

function minCase(profile: string, size: number, min: unknown, extra: Partial<FixtureCase> = {}): FixtureCase {
  return { shape: 'flat', profile, mode: 'open', size, module: { min }, ...extra };
}

// The raw report holds other cases than the four the check keeps. They must not move the value.
function distractors(): FixtureCase[] {
  return [
    minCase('full', 100, 1, { mode: 'closed' }),
    minCase('full', 1000, 999_999_999, { mode: 'closed' }),
    minCase('minimal', 100, 1, { shape: 'chain' }),
    minCase('minimal', 1000, 999_999_999, { shape: 'chain' }),
    minCase('full', 10, 5),
  ];
}

function fixture(mins: Record<Profile, [number, number]>, mutate: (cases: FixtureCase[]) => FixtureCase[] = (cases) => cases): string {
  const cases = [
    minCase('full', 100, mins.full[0]),
    minCase('full', 1000, mins.full[1]),
    minCase('minimal', 100, mins.minimal[0]),
    minCase('minimal', 1000, mins.minimal[1]),
    ...distractors(),
  ];
  const file = path.join(tempDir(), 'report.json');
  writeFileSync(file, `${JSON.stringify({ params: {}, cases: mutate(cases) })}\n`);
  return file;
}

// 900 services between the two sizes: a step of 900 bytes is one byte per service.
const SEVEN: Record<Profile, [number, number]> = { full: [10_000, 16_300], minimal: [5_000, 8_150] };

function lineOf(text: string, profile: Profile): string {
  return text.split('\n').find((line) => line.startsWith(`${profile} `)) ?? '';
}

function measuredOf(run: Run, profile: Profile): string {
  const match = /measured=(-?\d+(?:\.\d+)?)/.exec(lineOf(run.stdout, profile));
  return match?.[1] ?? '';
}

let clean: Run | undefined;
function cleanCheck(): Run {
  clean ??= runCli([]);
  return clean;
}

describe('size budget', () => {
  it('the real check passes on this checkout with the recorded budget', () => {
    const run = cleanCheck();
    expect(run.status, run.stderr).toBe(0);
    for (const profile of ['full', 'minimal'] as const) {
      expect(lineOf(run.stdout, profile), run.stdout).toMatch(/^(full|minimal) measured=\d+\.\d{2} budget=\d+\.\d{2}/);
    }
  }, REAL_TIMEOUT);

  it('both budgets equal the new record, below the base budgets', async () => {
    const surface = (await import(pathToFileURL(lib).href)) as LibSurface;
    // The base budgets were full 385.15 and minimal 366.15: a budget only goes down.
    expect(surface.SIZE_BUDGET.full).toBeLessThan(385.15);
    expect(surface.SIZE_BUDGET.minimal).toBeLessThan(366.15);
    // Measured on this checkout: both rows are on their budget (no `record=` is left to record).
    const run = cleanCheck();
    expect(run.status, run.stderr).toBe(0);
    for (const profile of ['full', 'minimal'] as const) {
      expect(lineOf(run.stdout, profile), run.stdout).toMatch(/^(full|minimal) measured=\d+\.\d{2} budget=\d+\.\d{2} diff=0\.00$/);
      expect(measuredOf(run, profile), run.stdout).toBe(surface.SIZE_BUDGET[profile].toFixed(2));
    }
  }, REAL_TIMEOUT);

  it('budget equal passes, one step above exits 1', () => {
    const report = fixture(SEVEN);
    const equal = runCli(['--report', report, '--budget', '{"full":7,"minimal":3.5}']);
    expect(equal.status, equal.stderr).toBe(0);
    expect(measuredOf(equal, 'full')).toBe('7.00');
    expect(measuredOf(equal, 'minimal')).toBe('3.50');
    const fullStep = runCli(['--report', report, '--budget', '{"full":6.99,"minimal":3.5}']);
    expect(fullStep.status).toBe(1);
    const minimalStep = runCli(['--report', report, '--budget', '{"full":7,"minimal":3.49}']);
    expect(minimalStep.status).toBe(1);
    // A byte count that is not a multiple of 900 rounds to two decimals: 1000 / 900 = 1.11.
    const rounded = fixture({ full: [10_000, 11_000], minimal: [5_000, 6_000] });
    expect(runCli(['--report', rounded, '--budget', '{"full":1.11,"minimal":1.11}']).status).toBe(0);
    expect(runCli(['--report', rounded, '--budget', '{"full":1.1,"minimal":1.11}']).status).toBe(1);
  });

  it('the failure shows measured, budget and difference per profile', () => {
    const run = runCli(['--report', fixture(SEVEN), '--budget', '{"full":6.5,"minimal":3.5}']);
    expect(run.status).toBe(1);
    expect(lineOf(run.stdout, 'full')).toMatch(/^full measured=7\.00 budget=6\.50 diff=0\.50\b/);
    expect(lineOf(run.stdout, 'minimal')).toMatch(/^minimal measured=3\.50 budget=3\.50 diff=0\.00\b/);
  });

  it('two runs on the same checkout report equal bytes per service', () => {
    const first = cleanCheck();
    const second = runCli([]);
    expect(first.status, first.stderr).toBe(0);
    expect(second.status, second.stderr).toBe(0);
    for (const profile of ['full', 'minimal'] as const) {
      expect(measuredOf(first, profile)).not.toBe('');
      expect(measuredOf(second, profile)).toBe(measuredOf(first, profile));
    }
  }, REAL_TIMEOUT);

  it('below the budget exits 0 and prints the value to record', () => {
    const run = runCli(['--report', fixture(SEVEN), '--budget', '{"full":8,"minimal":4}']);
    expect(run.status, run.stderr).toBe(0);
    expect(lineOf(run.stdout, 'full')).toMatch(/record=7\.00/);
    expect(lineOf(run.stdout, 'minimal')).toMatch(/record=3\.50/);
    const equal = runCli(['--report', fixture(SEVEN), '--budget', '{"full":7,"minimal":3.5}']);
    expect(equal.status).toBe(0);
    expect(equal.stdout).not.toContain('record=');
  });

  it('a generator setting that changes the bytes changes bytesPerService', () => {
    expect(existsSync(cli), 'the check exists').toBe(true);
    const dir = tempDir();
    const measured = (value: string): Run => {
      const reportPath = path.join(dir, `report-${value}.json`);
      const env = { ...process.env } as Record<string, string | undefined>;
      for (const name of ['OBSERVATION', 'BROKEN', 'CORE_ROOT']) delete env[`NEOSYRINGE_BENCH_${name}`];
      const run = spawnSync(process.execPath, [bench], {
        encoding: 'utf8',
        cwd: root,
        env: {
          ...env,
          NEOSYRINGE_BENCH_SIZES: '100,1000',
          NEOSYRINGE_BENCH_SHAPES: 'flat',
          NEOSYRINGE_BENCH_MODES: 'open',
          NEOSYRINGE_BENCH_PROFILES: 'full,minimal',
          NEOSYRINGE_BENCH_RESOLVE_COUNT: '1000',
          NEOSYRINGE_BENCH_SIZE_ONLY: '1',
          NEOSYRINGE_BENCH_DISPATCH_LINEAR_MAX: value,
          NEOSYRINGE_BENCH_REPORT: reportPath,
        },
      });
      expect(run.status, run.stderr).toBe(0);
      return runCli(['--report', reportPath, '--budget', '{"full":1000000,"minimal":1000000}']);
    };
    const table = measured('0');
    const linear = measured('Infinity');
    expect(measuredOf(table, 'full')).not.toBe('');
    expect(measuredOf(linear, 'full')).not.toBe(measuredOf(table, 'full'));
    expect(measuredOf(linear, 'minimal')).not.toBe(measuredOf(table, 'minimal'));
    // The doc says why: the default puts size 100 on the linear cases and size 1000 on the table.
    const text = readFileSync(doc, 'utf8');
    expect(text).toContain('DISPATCH_LINEAR_MAX');
    expect(text).toMatch(/128/);
    expect(text).toMatch(/slope/i);
  }, REAL_TIMEOUT);

  it('a budget above the documented measure fails', async () => {
    expect(existsSync(lib), 'the lib exists').toBe(true);
    expect(existsSync(doc), 'the doc exists').toBe(true);
    const surface = (await import(pathToFileURL(lib).href)) as LibSurface;
    const text = readFileSync(doc, 'utf8');
    expect(surface.budgetProblems(surface.SIZE_BUDGET, text)).toEqual([]);
    for (const profile of ['full', 'minimal'] as const) {
      const above = { ...surface.SIZE_BUDGET, [profile]: Math.round((surface.SIZE_BUDGET[profile] + 0.01) * 100) / 100 };
      const problems = surface.budgetProblems(above, text);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(profile);
    }
    expect(text).toMatch(/esbuild bump/i);
    expect(text).toMatch(/records? new numbers/i);
  });

  it('a missing module.min fails with its code and message', () => {
    const budget = '{"full":100,"minimal":100}';
    const check = (report: string): Run => runCli(['--report', report, '--budget', budget]);
    const expectMissing = (run: Run, keys: string[]): void => {
      expect(run.status, run.stdout).toBe(2);
      for (const key of keys) expect(run.stderr).toContain(`SIZE_CASE_MISSING: ${key}\n`);
      expect(run.stdout).not.toContain('measured=');
    };
    const drop = (match: (item: FixtureCase) => boolean) => (cases: FixtureCase[]) => cases.filter((item) => !match(item));
    const isCase = (profile: string, size: number) => (item: FixtureCase) =>
      item.shape === 'flat' && item.profile === profile && item.mode === 'open' && item.size === size;
    // module.min absent
    expectMissing(
      check(fixture(SEVEN, (cases) => cases.map((item) => (isCase('full', 1000)(item) ? { ...item, module: {} } : item)))),
      ['flat|full|open|1000'],
    );
    // an error case, with no module
    expectMissing(
      check(fixture(SEVEN, (cases) => cases.map((item) => (isCase('minimal', 100)(item)
        ? { shape: item.shape, profile: item.profile, mode: item.mode, size: item.size, error: 'boom' } : item)))),
      ['flat|minimal|open|100'],
    );
    // a case absent from the report, a report without the minimal profile
    expectMissing(check(fixture(SEVEN, drop(isCase('full', 100)))), ['flat|full|open|100']);
    expectMissing(
      check(fixture(SEVEN, drop((item) => item.profile === 'minimal' && item.mode === 'open' && item.shape === 'flat'))),
      ['flat|minimal|open|100', 'flat|minimal|open|1000'],
    );
    // module.min not a finite number: a string, null (what JSON makes of NaN)
    for (const bad of ['12', null]) {
      expectMissing(
        check(fixture(SEVEN, (cases) => cases.map((item) => (isCase('full', 100)(item) ? { ...item, module: { min: bad } } : item)))),
        ['flat|full|open|100'],
      );
    }
    // an error in a case the check does not keep is not its business
    const ignored = fixture(SEVEN, (cases) => [...cases, { shape: 'chain', profile: 'full', mode: 'open', size: 100, error: 'boom' }]);
    expect(check(ignored).status).toBe(0);
  });

  it('an inherited generator setting does not change the check', () => {
    const base = cleanCheck();
    expect(base.status, base.stderr).toBe(0);
    const polluted = runCli([], {
      NEOSYRINGE_BENCH_DISPATCH_LINEAR_MAX: '0',
      NEOSYRINGE_BENCH_OBSERVATION: 'on-subscriber',
      NEOSYRINGE_BENCH_BROKEN: '1',
    });
    expect(polluted.status, polluted.stderr).toBe(0);
    expect(polluted.stdout).toBe(base.stdout);
  }, REAL_TIMEOUT);
});
