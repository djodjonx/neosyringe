export interface LayerViolation {
  from: string;
  to: string;
  rule: string;
}

export interface LongFile {
  file: string;
  lines: number;
}

export interface LongFunction {
  file: string;
  name: string;
  lines: number;
}

export interface WideFunction {
  file: string;
  name: string;
  parameters: number;
}

/** area -> owner -> member -> number of reads. */
export type CompilerSurface = Record<string, Record<string, Record<string, number>>>;

export interface ArchitectureReport {
  layerViolations: LayerViolation[];
  typescriptImports: string[];
  unlayeredFiles: string[];
  globalCompilerReads: number;
  ambientRootReads: number;
  casts: { analyzer: number };
  longFiles: LongFile[];
  longFunctions: LongFunction[];
  wideFunctions: WideFunction[];
  importCycles: string[][];
  compilerSurface: CompilerSurface;
}

export function measure(root: string): ArchitectureReport;
export function check(report: ArchitectureReport, baseline: ArchitectureReport): string[];
export function checkRecord(root: string): string[];
export function formatSurface(surface: CompilerSurface): string;
