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

/**
 * The test files of `folder` that import another package's source by path. `folder` is `packages/<name>/tests` or
 * `tests/<name>`; its `.ts .tsx .mts .cts .js .mjs .cjs` files are read, declaration files and the folders
 * `node_modules`, `dist` and `fixtures` out. A file counts once, when one relative import leads into
 * `packages/<other>/src`; for `tests/<name>` every package is another one. A `vi.mock` or `vi.doMock` of a public name
 * that returns, directly, the import of the source file of that name is not counted.
 */
export interface TestImports {
  folder: string;
  files: number;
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
  /** Sorted by folder. A folder with no counted file is not listed. */
  testImports: TestImports[];
  compilerSurface: CompilerSurface;
}

export function measure(root: string): ArchitectureReport;
export function check(report: ArchitectureReport, baseline: ArchitectureReport): string[];
export function checkRecord(root: string): string[];
export function formatSurface(surface: CompilerSurface): string;
