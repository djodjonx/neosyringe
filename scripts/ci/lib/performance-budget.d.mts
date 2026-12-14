export interface Distribution {
  readonly median: number;
  readonly mad: number;
  readonly samples: readonly number[];
}

export interface BudgetVerdict {
  readonly verdict: 'pass' | 'fail' | 'inconclusive' | 'residual';
  readonly ratio: number;
  readonly noise: number;
}

export interface BudgetRow {
  readonly metric: string;
  readonly profile: string;
  readonly size: number;
}

export interface BenchEnvironment {
  readonly node: string;
  readonly typescript: string;
  readonly sha: string;
  readonly dirty: boolean;
  readonly cpu: string;
  readonly cores: number;
  readonly memory: number;
  readonly os: string;
  readonly flags: string;
  readonly timerResolutionNs: number;
}

export type BenchParam =
  | string
  | number
  | boolean
  | readonly BenchParam[]
  | { readonly [key: string]: BenchParam };

export interface MetricReport {
  readonly unit: string;
  readonly processes: readonly (readonly number[])[];
  readonly processMedians: readonly number[];
  readonly median: number;
  readonly mad: number;
}

export interface BenchCase {
  readonly shape: string;
  readonly profile: string;
  readonly mode: string;
  readonly size: number;
  readonly checksum?: number;
  readonly buildMs?: number;
  readonly module?: { readonly raw: number; readonly min: number; readonly gzip: number };
  readonly error?: string;
  readonly metrics?: Readonly<Record<string, MetricReport>>;
}

export interface BenchReport {
  readonly environment: BenchEnvironment;
  readonly params: Readonly<Record<string, BenchParam>>;
  readonly cases: readonly BenchCase[];
}

export function distribution(samples: readonly number[]): Distribution;
export const RESIDUAL: Readonly<{ metric: string; profile: string; size: number; cap: number }>;
export function compareBudget(baseline: Distribution, candidate: Distribution, row?: BudgetRow): BudgetVerdict;
export function caseKey(item: BenchCase): string;
export function assertReport(baseline: BenchReport, candidate: BenchReport): readonly string[];

export interface Gating {
  /** The message of an invalid `--gate` list. */
  readonly error: string | undefined;
  readonly gates: (metric: string) => boolean;
  readonly label: (verdict: string, metric: string) => string;
}
export function parseGate(argv: readonly string[]): { readonly args: readonly string[]; readonly gating: Gating };
