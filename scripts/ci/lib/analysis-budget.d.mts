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

export interface AnalysisCheck {
  readonly failed: boolean;
  readonly lines: readonly string[];
}

/** The verdict of the reports of every machine. */
export interface AnalysisVerdict extends AnalysisCheck {
  /** The raw native / classic ratios, in machine then measure order; empty when there is no verdict. */
  readonly ratios: readonly number[];
  /** For information; `null` when there is no verdict. */
  readonly median: number | null;
  /** The compared value, the geometric mean of `ratios`; `null` when there is no verdict. */
  readonly geomean: number | null;
  readonly factor: number | null;
}

export interface MachineReport {
  readonly machine: string;
  readonly index: number;
  /** One bench report per process. */
  readonly measures: readonly unknown[];
}

export const LARGE_PROJECT: string;
export const NATIVE: string;
export const CLASSIC: string;
export const MIN_RUNS: number;
export const MACHINES: number;
export const PROCESSES: number;
export const ANALYSIS_BUDGET: AnalysisBudget;
export function factorOf(runs: readonly { readonly ratio: number }[]): number | null;
export function readLarge(report: unknown): LargeReading;
export function runOf(runId: number, nativeMs: number, classicMs: number): AnalysisRun;
export function checkAnalysis(report: unknown, budget: AnalysisBudget): AnalysisCheck;
export function measureMachine(index: number, bench?: () => unknown): MachineReport;
export function checkReports(reports: readonly unknown[], budget: AnalysisBudget): AnalysisVerdict;
export function documentProblems(budget: AnalysisBudget, markdown: string): string[];
export function runBench(): unknown;
