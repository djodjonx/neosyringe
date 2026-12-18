import { CompilerViewClosedError, type ProgramView, type SourceFileRef } from '../../compiler';
import { guarded } from '../shared/guard';
import { revisionOf } from '../shared/reads';
import type { NativeCompiler, NativeProgram } from './api';
import { createSemantics } from './semantics';
import { createSyntax } from './syntax';

const SNAPSHOT_GONE = /snapshot \d+ not found/;

/** A call whose snapshot was disposed by its opener fails with `snapshot N not found`; the port says the view is closed. */
function closedOr(error: unknown): unknown {
  return error instanceof Error && SNAPSHOT_GONE.test(error.message) ? new CompilerViewClosedError(error.message) : error;
}

/**
 * A view of one native program. `close()` makes every later call throw. It does not dispose the snapshot: the opener does,
 * and a call after that throws the same error.
 */
export function createView(compiler: NativeCompiler, program: NativeProgram): ProgramView {
  let closed = false;
  const before = (): void => {
    if (closed) throw new CompilerViewClosedError();
  };
  const sourceFiles = (): readonly SourceFileRef[] =>
    program.getSourceFileNames().flatMap((name) => program.getSourceFile(name) ?? []);
  const files = guarded(
    {
      sourceFiles,
      sourceFile: (fileName: string): SourceFileRef | undefined => program.getSourceFile(fileName),
      rootOf: (file: SourceFileRef) => file,
    },
    before,
    closedOr,
  );
  return {
    get revision() {
      before();
      return revisionOf(sourceFiles().flatMap((file) => [file.fileName, Reflect.get(file, 'contentHash') as string]));
    },
    syntax: guarded(createSyntax(compiler), before, closedOr),
    semantics: guarded(createSemantics(compiler, program), before, closedOr),
    ...files,
    close: () => {
      closed = true;
    },
  };
}
