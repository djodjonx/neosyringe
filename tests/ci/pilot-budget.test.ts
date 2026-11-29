import { describe, expect, it } from 'vitest';
import { comparePilotRuns } from '../../scripts/ci/lib/pilot-budget.mjs';
import type { PilotRun } from '../../scripts/ci/lib/pilot-budget.mjs';

function runs(cpu: readonly number[]): PilotRun[] {
  return cpu.map((value) => ({
    requests: 1,
    cpuUserMs: value,
    cpuSystemMs: 0,
    allocatedBytesPerRequest: 10,
    throughputPerSecond: 100,
    latencyMs: { p50: 1, p95: 2, p99: 3 },
  }));
}

function cpuVerdict(baseline: readonly number[], candidate: readonly number[]): string | undefined {
  return comparePilotRuns(runs(baseline), runs(candidate)).find((row) => row.name === 'cpuMsPerRequest')?.verdict;
}

describe('pilot budget', () => {
  it('B1 +12% cpu with MAD 1% fails', () => {
    expect(cpuVerdict([99, 99, 100, 101, 101], [110.88, 110.88, 112, 113.12, 113.12])).toBe('fail');
  });

  it('B2 +12% cpu with MAD 8% is inconclusive', () => {
    expect(cpuVerdict([92, 92, 100, 108, 108], [103.04, 103.04, 112, 120.96, 120.96])).toBe('inconclusive');
  });

  it('B3 a lower cpu never fails', () => {
    expect(cpuVerdict([99, 99, 100, 101, 101], [79.2, 79.2, 80, 80.8, 80.8])).toBe('pass');
  });
});
