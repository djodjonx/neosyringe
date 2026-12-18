import type * as ts from 'typescript';
import type { ProgramView } from '../../compiler';
import { createView } from './view';

/** The binding for TypeScript 5.9 and 6.0. It receives the compiler module: core imports none for it. */
export function createClassicBinding(compiler: typeof ts): { viewOf(program: ts.Program): ProgramView } {
  return { viewOf: (program) => createView(compiler, program) };
}
