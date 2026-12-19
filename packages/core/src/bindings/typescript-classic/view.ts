import type * as ts from 'typescript';
import { CompilerViewClosedError, type ProgramView, type SourceFileRef } from '../../compiler';
import { guarded } from '../shared/guard';
import { revisionOf } from '../shared/reads';
import { createSemantics } from './semantics';
import { createSyntax } from './syntax';

type Compiler = typeof ts;

/** A view of one classic `ts.Program`. `close()` makes every later call throw; the program itself is not touched. */
export function createView(compiler: Compiler, program: ts.Program): ProgramView {
  let closed = false;
  const before = (): void => {
    if (closed) throw new CompilerViewClosedError();
  };
  const keep = (error: unknown): unknown => error;
  // A program does not change: its revision is read once.
  let revision: string | undefined;
  const files = guarded(
    {
      sourceFiles: (): readonly SourceFileRef[] => program.getSourceFiles(),
      sourceFile: (fileName: string): SourceFileRef | undefined => program.getSourceFile(fileName),
      rootOf: (file: SourceFileRef) => file,
    },
    before,
    keep,
  );
  return {
    get revision() {
      before();
      revision ??= revisionOf(program.getSourceFiles().flatMap((file) => [file.fileName, file.text]));
      return revision;
    },
    syntax: guarded(createSyntax(compiler), before, keep),
    semantics: guarded(createSemantics(compiler, program), before, keep),
    ...files,
    close: () => {
      closed = true;
    },
  };
}
