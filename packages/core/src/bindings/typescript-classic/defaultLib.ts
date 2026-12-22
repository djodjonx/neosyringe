import type * as ts from 'typescript';
import type { Compiler } from './types';

/** The folder of the default library of a classic compiler for `options`, with `/`. The one read of `getDefaultLibFilePath`. */
export function defaultLibDirectory(compiler: Compiler, options: ts.CompilerOptions): string {
  const lib = compiler.getDefaultLibFilePath(options).replace(/\\/g, '/');
  return lib.slice(0, lib.lastIndexOf('/'));
}
