import type * as ts from 'typescript';

/** The classic compiler module, and the objects of its API: the names the files outside the bindings use without importing `typescript`. */
export type Compiler = typeof ts;
export type ClassicProgram = ts.Program;
export type ClassicChecker = ts.TypeChecker;
export type ClassicOptions = ts.CompilerOptions;
export type ClassicDiagnostic = ts.Diagnostic;
export type ClassicResolutionMode = ts.ResolutionMode;
