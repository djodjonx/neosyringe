import type * as ts from 'typescript';
import { CompilerViewClosedError, recordProgram, type NodeRef, type ProgramView, type SourceFileRef } from '../../compiler';
import { guarded } from '../shared/guard';
import { revisionOf } from '../shared/reads';
import type { DenoGraph } from './denoGraph';
import { recordedClassicResolution } from './modules';
import { createSemantics } from './semantics';
import { createSyntax } from './syntax';

type Compiler = typeof ts;

/**
 * A view of one classic `ts.Program`. `close()` makes every later call throw; the program itself is not touched.
 * `revision` is the one the owner of the view gives (a session keeps its own count); without it, a hash of every file name and text.
 * `graph` is the one of a Deno project: it says why an import names no file.
 */
export function createView(compiler: Compiler, program: ts.Program, owned?: string, graph?: DenoGraph): ProgramView {
  let closed = false;
  const before = (): void => {
    if (closed) throw new CompilerViewClosedError();
  };
  const keep = (error: unknown): unknown => error;
  // A program does not change: its revision is read once.
  let revision: string | undefined = owned;
  const syntax = createSyntax(compiler);
  const files = guarded(
    {
      sourceFiles: (): readonly SourceFileRef[] => program.getSourceFiles(),
      sourceFile: (fileName: string): SourceFileRef | undefined => program.getSourceFile(fileName),
      rootOf: (file: SourceFileRef) => file,
      resolutionOf: (specifier: NodeRef) => recordedClassicResolution(program, syntax, specifier).resolution,
    },
    before,
    keep,
  );
  const view: ProgramView = {
    get revision() {
      before();
      revision ??= revisionOf(program.getSourceFiles().flatMap((file) => [file.fileName, file.text]));
      return revision;
    },
    syntax: guarded(syntax, before, keep),
    semantics: guarded(createSemantics(compiler, program), before, keep),
    ...files,
    ...(graph === undefined ? {} : { importFailure: (fileName: string, specifier: string) => graph.failureOf(fileName, specifier) }),
    close: () => {
      closed = true;
    },
  };
  // The classic program stays behind the view: a host that opened a view hands it to a call that reads a program.
  recordProgram(view, program);
  return view;
}
