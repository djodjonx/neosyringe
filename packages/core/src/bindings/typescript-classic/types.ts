import type * as ts from 'typescript';

/** The classic compiler module, and the objects of its API: the names the files outside the bindings use without importing `typescript`. */
export type Compiler = typeof ts;
export type ClassicProgram = ts.Program;
export type ClassicChecker = ts.TypeChecker;
export type ClassicOptions = ts.CompilerOptions;
export type ClassicDiagnostic = ts.Diagnostic;
export type ClassicResolutionMode = ts.ResolutionMode;

/** What the classic compiler read of a configuration file, with its own diagnostics: `resolveProjectConfig` hands them out as they are. */
export interface ClassicProject {
  configPath: string;
  root: string;
  options: ClassicOptions;
  fileNames: string[];
  parseErrors: readonly ClassicDiagnostic[];
  /** Absolute paths of `references`. Empty when the file lists none. */
  references: string[];
}
