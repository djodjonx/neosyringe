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
  /** `di` or `manual`. Absent on a hand-built row: one group with the others that omit it. */
  readonly variant?: string;
  /** The io label of the row, for example `no delay`. */
  readonly io?: string;
  /** `process.version` of the run. Every row of a report carries the same one. */
  readonly node?: string;
}

export interface PilotVerdict {
  readonly name: string;
  readonly verdict: 'pass' | 'fail' | 'inconclusive';
  readonly ratio: number;
  readonly noise: number;
  readonly variant?: string;
  readonly io?: string;
}

export function comparePilotRuns(baseline: readonly PilotRun[], candidate: readonly PilotRun[]): readonly PilotVerdict[];
