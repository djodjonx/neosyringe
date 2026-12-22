import { CompilerProcessError, CompilerViewClosedError, recordProgram, type ProgramView, type SourceFileRef } from '../../compiler';
import { guarded } from '../shared/guard';
import { revisionOf } from '../shared/reads';
import { processOr } from './process';
import type { NativeCompiler, NativeProgram } from './api';
import { createSemantics } from './semantics';
import { createSyntax } from './syntax';

const SNAPSHOT_GONE = /snapshot \d+ not found/;

/** A call whose snapshot was disposed by its opener fails with `snapshot N not found`; the port says the view is closed. */
function closedOr(error: unknown): unknown {
  return error instanceof Error && SNAPSHOT_GONE.test(error.message) ? new CompilerViewClosedError(error.message) : error;
}

/** A closed snapshot is a closed view; a dead compiler process is a process error that names the operation; the rest is as it came. */
function translate(error: unknown, operation: string): unknown {
  const closed = closedOr(error);
  return closed === error ? processOr(error, operation) : closed;
}

/**
 * A view of one native program. `close()` makes every later call throw. It does not dispose the snapshot: the opener does,
 * and a call after that throws the same error. `owned` is the revision the owner of the view keeps (a session counts its own
 * changes); without it, a hash of every file name and content hash. `release` runs once, at the first `close()`: a view that owns its
 * snapshot disposes it there. `died` runs with the cause when a read finds the process gone: the owner of the process learns it there.
 */
export function createView(
  compiler: NativeCompiler,
  program: NativeProgram,
  owned?: string,
  release?: () => void,
  died?: (cause: Error) => void,
): ProgramView {
  let closed = false;
  const failed = (error: unknown, operation: string): unknown => {
    const translated = translate(error, operation);
    if (translated instanceof CompilerProcessError) died?.(translated.cause);
    return translated;
  };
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
    failed,
    'view',
  );
  const view: ProgramView = {
    get revision() {
      before();
      return owned ?? revisionOf(sourceFiles().flatMap((file) => [file.fileName, Reflect.get(file, 'contentHash') as string]));
    },
    syntax: guarded(createSyntax(compiler), before, failed, 'syntax'),
    semantics: guarded(createSemantics(compiler, program), before, failed, 'semantics'),
    ...files,
    close: () => {
      if (closed) return;
      closed = true;
      release?.();
    },
  };
  // The native program stays behind the view, as the classic one does: the analyzer takes a recorded view as it is.
  recordProgram(view, program);
  return view;
}
