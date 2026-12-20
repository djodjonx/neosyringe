import { createRequire } from 'node:module';
import type { NativeCompiler } from './api';

/**
 * The modules of the installed TypeScript 7.1: the only place that imports `typescript/sync`, `typescript/ast`, `typescript/ast/is`
 * and `typescript/fs`. They are read when the first call reaches the compiler, never when core loads: a TypeScript before 7.1 has none
 * of them. `from` is a file URL or a path, as for `installedCompiler`.
 */
export function installedNativeCompiler(from: string = import.meta.url): NativeCompiler {
  const load = createRequire(from);
  const root = load('typescript') as { version: string };
  return {
    version: root.version,
    sync: load('typescript/sync'),
    ast: load('typescript/ast'),
    is: load('typescript/ast/is'),
    fs: load('typescript/fs'),
  };
}
