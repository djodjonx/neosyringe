export interface BuildIdentity {
  readonly sourceSha: string;
  readonly dirty: boolean;
  readonly lockfileSha256: string;
  readonly coreDistSha256: string;
}

export interface PerformanceGroup {
  readonly id: string;
  readonly baselineSha: string;
  readonly sizes: readonly number[];
  readonly shapes: readonly string[];
  readonly profiles: readonly string[];
  readonly modes: readonly string[];
}

export interface PerformancePlan {
  readonly schemaVersion: 1;
  readonly processes: number;
  readonly samples: number;
  readonly groups: readonly PerformanceGroup[];
  /** A slice of the weekly matrix: the plan is one group of the full plan, and no receipt comes from it. */
  readonly partial?: boolean;
  /** The metrics that move the verdict of the budget. Absent: every metric does. */
  readonly gating?: readonly string[];
  /** 1 to 3: a case with an `inconclusive` gating row is measured again that many times at most. Absent: never. */
  readonly remeasure?: number;
}

/** One long measure step. `report` and `log` are the files of the step. */
export interface MeasureStep {
  readonly group: PerformanceGroup;
  readonly name: string;
  readonly root: string;
  readonly extra: Readonly<Record<string, string>>;
  readonly report: string;
  readonly log: string;
}

/** `status` is the exit code, null when the process did not exit. `error` is a spawn error, a timeout or a signal. */
export interface MeasureDone {
  readonly status: number | null;
  readonly error?: string;
}

export type GroupVerdict = 'pass' | 'fail' | 'inconclusive' | 'error';

export interface GroupRecord {
  readonly id: string;
  readonly verdict: GroupVerdict;
  readonly reason?: string;
  readonly baseline: BuildIdentity;
  readonly candidate: BuildIdentity;
  readonly baselineReportSha256?: string;
  readonly candidateReportSha256?: string;
  /** One entry per case measured again, in order. Absent when none ran. */
  readonly remeasures?: readonly {
    readonly case: string;
    readonly attempt: number;
    readonly baselineReportSha256: string;
    readonly candidateReportSha256: string;
  }[];
}

export interface GroupsResult {
  readonly lines: readonly string[];
  readonly groups: readonly GroupRecord[];
  readonly verdict: 'pass' | 'fail';
  readonly exitCode: 0 | 1;
  /** True when the plan was one slice: such a run gives no receipt. */
  readonly partial?: boolean;
}

export interface GroupsOptions {
  readonly plan: PerformancePlan;
  readonly candidateRoot: string;
  readonly baselinesDir: string;
  readonly outDir: string;
  readonly measure: (step: MeasureStep) => MeasureDone;
  /** Milliseconds. Called once before and once after each step. Default: `performance.now`. */
  readonly clock?: () => number;
  /** Receives each `performance step <group> <step>: <s> s` line as the step ends. Default: `console.log`. */
  readonly onLine?: (line: string) => void;
}

export interface ReceiptInput {
  readonly sourceSha: string;
  readonly artifactSet: string;
  readonly planSha256: string;
}

export function runGroups(options: GroupsOptions): GroupsResult;
export function receiptOf(result: GroupsResult, input: ReceiptInput): Record<string, unknown> | null;
