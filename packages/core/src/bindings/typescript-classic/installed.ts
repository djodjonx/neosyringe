import { createRequire } from 'node:module';
import * as installed from 'typescript';
import type { Compiler } from './types';

/**
 * The compiler module that is installed. Importing it reads nothing: a `typescript` that exports only a version (7.x) loads here,
 * and the first read of anything else is the one that fails.
 *
 * `from` is a file URL or a path: the module is then the one that file would `require`, so a tool installed beside its own
 * TypeScript reads that one when core sits somewhere else (a linked package).
 */
export function installedCompiler(from?: string): Compiler {
  return from === undefined ? installed : (createRequire(from)('typescript') as Compiler);
}
