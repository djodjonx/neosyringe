import type * as ts from 'typescript';
import { CompilerViewClosedError, recordProgram, type NodeRef, type ProgramView, type SourceFileRef } from '../../compiler';
import type { CompilerError } from '../../compiler/view';
import { guarded } from '../shared/guard';
import { revisionOf } from '../shared/reads';
import type { DenoGraph } from './denoGraph';
import { recordedClassicResolution } from './modules';
import { createSemantics } from './semantics';
import { createSyntax } from './syntax';

type Compiler = typeof ts;

/** The lines of a message chain, two more spaces at each level. */
function chainLines(chain: readonly ts.DiagnosticMessageChain[] | undefined, indent: string): string[] {
  return (chain ?? []).flatMap(({ messageText, next }) => [`${indent}${messageText}`, ...chainLines(next, `${indent}  `)]);
}

/**
 * A view of one classic `ts.Program`. `close()` makes every later call throw; the program itself is not touched.
 * `revision` is the one the owner of the view gives (a session keeps its own count); without it, a hash of every file name and text.
 * `graph` is the one of a Deno project: it says why an import names no file. In any other project the compiler says it.
 */
export function createView(
  compiler: Compiler,
  program: ts.Program,
  owned?: string,
  graph?: DenoGraph,
  /** What the session of a scoped view gives: every file of the program, and the stamps of its files. */
  { whole, stampOf }: { whole?: () => readonly SourceFileRef[]; stampOf?: (file: SourceFileRef) => object } = {},
): ProgramView {
  let closed = false;
  const before = (): void => {
    if (closed) throw new CompilerViewClosedError();
  };
  const keep = (error: unknown): unknown => error;
  // A program does not change: its revision is read once.
  let revision: string | undefined = owned;
  const syntax = createSyntax(compiler);
  const compilerErrors = (file: SourceFileRef): readonly CompilerError[] => {
    // A program object a caller made may have no `getSemanticDiagnostics`.
    const lookup = program as Partial<Pick<ts.Program, 'getSemanticDiagnostics'>>;
    return (lookup.getSemanticDiagnostics?.(file as ts.SourceFile) ?? []).flatMap((diagnostic) => {
      const { code, messageText } = diagnostic;
      const at = diagnostic.start;
      if (at === undefined) return [];
      const position = syntax.positionOf(file, at);
      if (typeof messageText === 'string') return [{ ...position, code, text: messageText, chain: [], source: diagnostic }];
      const { next } = messageText;
      return [{ ...position, code, text: messageText.messageText, chain: chainLines(next, '  '), source: diagnostic }];
    });
  };
  const compilerFailure = (specifier: NodeRef): string | undefined => {
    const file = syntax.sourceFileOf(specifier);
    const { line, character } = syntax.positionOf(file, syntax.spanOf(specifier).start);
    return compilerErrors(file).find((error) => error.line === line && error.character === character)?.text;
  };
  const files = guarded(
    {
      sourceFiles: (): readonly SourceFileRef[] => program.getSourceFiles(),
      ...(whole ? { projectFiles: whole } : {}),
      ...(stampOf ? { stampOf } : {}),
      sourceFile: (fileName: string): SourceFileRef | undefined => program.getSourceFile(fileName),
      rootOf: (file: SourceFileRef) => file,
      compilerErrors,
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
    ...(graph === undefined
      ? guarded({ compilerFailure }, before, keep)
      : { importFailure: (fileName: string, specifier: string) => graph.failureOf(fileName, specifier) }),
    close: () => {
      closed = true;
    },
  };
  // The classic program stays behind the view: a host that opened a view hands it to a call that reads a program.
  recordProgram(view, program);
  return view;
}
