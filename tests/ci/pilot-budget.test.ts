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

  it('B4 +12% cpu on di only fails while manual is unchanged', () => {
    const ios = ['no delay', '2ms mock database delay'] as const;
    const baseCpu = [99, 99, 100, 101, 101];
    const hotCpu = [110.88, 110.88, 112, 113.12, 113.12];
    const side = (variant: string, cpu: readonly number[]): PilotRun[] => ios.flatMap((io) => runs(cpu).map((run) => ({
      ...run,
      variant,
      io,
      node: 'v22.0.0',
    })));
    const rows = comparePilotRuns(
      [...side('di', baseCpu), ...side('manual', baseCpu)],
      [...side('di', hotCpu), ...side('manual', baseCpu)],
    );
    const cpu = rows.filter((row) => row.name === 'cpuMsPerRequest');
    expect(cpu.filter((row) => row.variant === 'di').map((row) => row.verdict)).toEqual(['fail', 'fail']);
    expect(cpu.filter((row) => row.variant === 'manual').map((row) => row.verdict)).toEqual(['pass', 'pass']);
  });

  it('B5 a group present on one side only fails', () => {
    const only = (variant: string): PilotRun[] => runs([99, 99, 100, 101, 101]).map((run) => ({
      ...run,
      variant,
      io: 'no delay',
      node: 'v22.0.0',
    }));
    expect(() => comparePilotRuns([...only('di'), ...only('manual')], only('manual'))).toThrow(/one side only/);
  });

  it('B6 a different node on the two sides fails', () => {
    const tagged = (node: string): PilotRun[] => runs([99, 99, 100, 101, 101]).map((run) => ({ ...run, node }));
    expect(() => comparePilotRuns(tagged('v22.0.0'), tagged('v24.0.0'))).toThrow(/node/);
  });
});
