export interface PilotLatency {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
}

export interface PilotRun {
  readonly requests: number;
  readonly cpuUserMs: number;
  readonly cpuSystemMs: number;
  readonly allocatedBytesPerRequest: number;
  readonly throughputPerSecond: number;
  readonly latencyMs: PilotLatency;
}

export interface PilotVerdict {
  readonly name: string;
  readonly verdict: 'pass' | 'fail' | 'inconclusive';
  readonly ratio: number;
  readonly noise: number;
}

export function comparePilotRuns(baseline: readonly PilotRun[], candidate: readonly PilotRun[]): readonly PilotVerdict[];
