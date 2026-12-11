import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Topic 16 bench smoke (P21). The bench (tests/bench/override-many-cost.mjs) measures N `override()` calls against one
 * `overrideMany` on a container built by the Analyzer and the Generator of the built packages. This test runs it on 10 services
 * and one mock: it asserts that both strategies are reported and that nothing is said about which one is better (the numbers
 * are those of one machine, read in contributing/benchmarks/topic-16-override-many.md). It also asserts that a container whose
 * resolved value differs from the one a mock must give is refused before anything is timed.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bench = path.join(root, 'tests/bench/override-many-cost.mjs');
const worker = path.join(root, 'tests/bench/override-many-worker.mjs');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('T16 overrideMany bench smoke', () => {
  it('P21 the bench reports both strategies on 10 services and 1 mock, and prints no verdict', () => {
    const run = spawnSync(process.execPath, [bench], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120_000,
      env: {
        ...process.env,
        NEOSYRINGE_BENCH_SERVICES: '10',
        NEOSYRINGE_BENCH_MOCKS: '1',
        NEOSYRINGE_BENCH_SAMPLES: '1',
        NEOSYRINGE_BENCH_ROUNDS: '1',
      },
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(/^\| 10 \| 1 \| sequential override\(\) \|/m);
    expect(run.stdout).toMatch(/^\| 10 \| 1 \| one overrideMany\(\) \|/m);
    expect(run.stdout).not.toMatch(/faster|slower|wins|gain|negligible|verdict|recommend/i);
  }, 120_000);

  it('P21 the suite mode runs a real vitest run per strategy on 2 generated tests and prints no verdict', () => {
    const run = spawnSync(process.execPath, [bench, '--suite'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120_000,
      env: {
        ...process.env,
        NEOSYRINGE_BENCH_SERVICES: '10',
        NEOSYRINGE_BENCH_MOCKS: '1',
        NEOSYRINGE_BENCH_SUITE_TESTS: '2',
      },
    });
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    expect(run.stdout).toMatch(/^\| 10 \| 1 \| 2 \| \d+\.\d \| \d+\.\d \| \d+\.\d+ \|$/m);
    expect(run.stdout).not.toMatch(/faster|slower|wins|gain|negligible|verdict|recommend/i);
  }, 120_000);

  it('P21 a container whose resolved value differs from the one the mocks must give is refused before anything is timed', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 't16-bench-'));
    scratch.push(dir);
    // A container that ignores its overrides: the root answers its own sum (3 nodes), never the 1000 + k of a mock.
    const lying = path.join(dir, 'lying.cjs');
    writeFileSync(lying, [
      'class S1 { sum() { return 1; } }',
      'class S2 { sum() { return 1; } }',
      'class S0 { sum() { return 3; } }',
      'const box = {',
      '  resolve: () => new S0(),',
      '  override: async () => {},',
      '  overrideMany: async () => {},',
      '  clearOverrides: async () => {},',
      '};',
      'module.exports = { box, S0, S1, S2 };',
      '',
    ].join('\n'));
    const run = spawnSync(process.execPath, [worker, lying, 'batch', '3', '1', 'lying'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NEOSYRINGE_BENCH_SAMPLES: '1' },
    });
    expect(run.stderr).toContain('lying: the resolved value differs');
    expect(run.stdout).toBe('');
    expect(run.status).toBe(1);
  });
});
