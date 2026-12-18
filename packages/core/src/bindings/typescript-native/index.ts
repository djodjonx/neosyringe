import type { ProgramView } from '../../compiler';
import type { NativeCompiler, NativeProgram } from './api';
import { createView } from './view';

export type { NativeCompiler, NativeProgram } from './api';

/**
 * The binding for TypeScript 7.1. It receives the modules `typescript/sync`, `typescript/ast` and `typescript/ast/is`:
 * core imports none of them. Opening and disposing the project is the caller's work, out of the port.
 */
export function createNativeBinding(compiler: NativeCompiler): { viewOf(program: NativeProgram): ProgramView } {
  return { viewOf: (program) => createView(compiler, program) };
}
