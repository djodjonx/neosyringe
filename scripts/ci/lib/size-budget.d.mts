export type SizeProfile = 'full' | 'minimal';

export type SizeBudget = Readonly<Record<SizeProfile, number>>;

export interface SizeReading {
  readonly measured: Partial<Record<SizeProfile, number>>;
  readonly missing: readonly string[];
}

export interface SizeVerdict {
  readonly failed: boolean;
  readonly lines: readonly string[];
}

export const SIZE_BUDGET: SizeBudget;
export const SIZE_PROFILES: readonly SizeProfile[];
export const SIZE_POINTS: readonly number[];
export function sizeCaseKey(profile: string, size: number): string;
export function sizeBenchEnv(inherited: Readonly<Record<string, string | undefined>>, reportPath: string): Record<string, string | undefined>;
export function runSizeBench(): unknown;
export function bytesPerService(small: number, large: number): number;
export function measureReport(report: unknown): SizeReading;
export function compareSize(measured: Readonly<Record<SizeProfile, number>>, budget: SizeBudget): SizeVerdict;
export function documentedMeasure(markdown: string): Partial<Record<SizeProfile, number>>;
export function budgetProblems(budget: SizeBudget, markdown: string): string[];
