export interface AnalysisRow {
  readonly binding: string;
  readonly project: string;
  readonly files: number;
  readonly analysisMs: number;
  readonly compilerCalls: number;
  readonly sessionOpenMs: number;
}

export interface AnalysisRun {
  readonly runId: number;
  readonly nativeMs: number;
  readonly classicMs: number;
  readonly ratio: number;
}

export interface AnalysisBudget {
  readonly runs: readonly AnalysisRun[];
  readonly factor: number | null;
}

export interface LargeReading {
  readonly problems: readonly string[];
  readonly nativeMs?: number;
  readonly classicMs?: number;
}

export interface AnalysisVerdict {
  readonly failed: boolean;
  readonly lines: readonly string[];
}

export interface AnalysisMeasures extends AnalysisVerdict {
  /** Calls of `measure`, the unusable one included. */
  readonly measures: number;
  /** The raw native / classic ratio of each usable measure. */
  readonly ratios: readonly number[];
  readonly median: number | null;
}

export interface MeasureOptions {
  /** The run id printed in each `ANALYSIS_RUN` line; `null` when absent. */
  readonly runId?: number | null;
  /** The most measures taken; default `MAX_MEASURES`. */
  readonly max?: number;
}

export const LARGE_PROJECT: string;
export const NATIVE: string;
export const CLASSIC: string;
export const MIN_RUNS: number;
export const MAX_MEASURES: number;
export const ANALYSIS_BUDGET: AnalysisBudget;
export function factorOf(runs: readonly { readonly ratio: number }[]): number | null;
export function readLarge(report: unknown): LargeReading;
export function runOf(runId: number, nativeMs: number, classicMs: number): AnalysisRun;
export function checkAnalysis(report: unknown, budget: AnalysisBudget): AnalysisVerdict;
export function checkMeasures(measure: () => unknown, budget: AnalysisBudget, options?: MeasureOptions): AnalysisMeasures;
export function documentProblems(budget: AnalysisBudget, markdown: string): string[];
export function runBench(): unknown;
