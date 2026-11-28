import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { latencySummary, measureVariants, percentile, verifyVariantResults } from '../bench/lib/pilot-build.mjs';

// The checks of the pilot bench that need no build and no server: what it refuses, in which order it checks, how it
// reads a latency. The bench itself (tests/bench/pilot-cost.mjs) is run by hand and reports numbers; these tests assert none.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const report = {
  replies: [{ id: 'r1', status: 200 }],
  reported: ['BusinessError: order rejected for acme'],
  drained: { completed: true, pending: 0 },
  listeners: 0,
  resources: { txBuilt: 1, txDisposed: 1 },
};

describe('T12 pilot bench', () => {
  it('T12-P19b bench refuses a variant whose results differ', () => {
    expect(() => verifyVariantResults(report, structuredClone(report))).not.toThrow();
    expect(() => verifyVariantResults(report, { ...report, replies: [{ id: 'r1', status: 500 }] })).toThrow(/differ on replies/);
    expect(() => verifyVariantResults(report, { ...report, resources: { txBuilt: 1, txDisposed: 0 } })).toThrow(/differ on resources/);
    expect(() => verifyVariantResults(report, { ...report, reported: [] })).toThrow(/differ on reported/);
    expect(() => verifyVariantResults(report, undefined)).toThrow(/differ/);
  });

  it('T12-P19b bench verifies DI and manual results before sampling', async () => {
    const calls: string[] = [];
    const variants = [{ name: 'di' }, { name: 'manual' }];
    const rows = await measureVariants(variants, {
      verify: (variant) => {
        calls.push(`verify:${variant.name}`);
      },
      sample: (variant) => {
        calls.push(`sample:${variant.name}`);
        return { runs: 1 };
      },
    });
    expect(calls).toEqual(['verify:di', 'verify:manual', 'sample:di', 'sample:manual']);
    expect(rows).toEqual([{ name: 'di', runs: 1 }, { name: 'manual', runs: 1 }]);
  });

  it('T12-P19b bench samples nothing when one variant is refused', async () => {
    const calls: string[] = [];
    await expect(measureVariants([{ name: 'di' }, { name: 'manual' }], {
      verify: (variant) => {
        calls.push(`verify:${variant.name}`);
        if (variant.name === 'manual') throw new Error('the manual variant differs');
      },
      sample: (variant) => {
        calls.push(`sample:${variant.name}`);
        return {};
      },
    })).rejects.toThrow('the manual variant differs');
    expect(calls).toEqual(['verify:di', 'verify:manual']);
  });

  it('T12-P19b a percentile is a request, not the mean of a batch', () => {
    const samples = [...Array.from({ length: 99 }, () => 1), 100];
    expect(percentile(samples, 0.5)).toBe(1);
    expect(percentile(samples, 0.99)).toBe(1);
    expect(percentile([...samples, 100], 0.99)).toBe(100);
    expect(latencySummary([3, 1, 2])).toEqual({ count: 3, p50: 2, p95: 3, p99: 3 });
    expect(() => percentile([], 0.5)).toThrow('no samples');
  });

  it('T12-P19b the bench scripts go through the checks and print no verdict of their own', () => {
    const cost = readFileSync(path.join(repoRoot, 'tests/bench/pilot-cost.mjs'), 'utf8');
    expect(cost).toContain('measureVariants(variants');
    expect(cost).toContain('verifyVariantResults(report.di, report.manual)');
    expect(cost).toContain('production-http.expected.json');
    const soak = readFileSync(path.join(repoRoot, 'tests/bench/scopes-soak.mjs'), 'utf8');
    expect(soak).toContain('expectedSoak(cycles)');
    expect(soak).toContain('NEOSYRINGE_SOAK_OUT');
    expect(soak).toContain('--expose-gc');
  });
});
