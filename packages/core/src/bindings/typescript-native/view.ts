import { CompilerProcessError, CompilerViewClosedError, recordProgram, type ModuleResolution, type NodeRef, type ProgramView, type SourceFileRef } from '../../compiler';
import type { CompilerError } from '../../compiler/view';
import { guarded } from '../shared/guard';
import { revisionOf } from '../shared/reads';
import { MissingCompilerPartError, processOr } from './process';
import type { NativeCompiler, NativeDiagnostic, NativeNode, NativeProgram } from './api';
import { createSemantics } from './semantics';
import { createSyntax } from './syntax';

export const SNAPSHOT_GONE = /snapshot \d+ not found/;

/** A call whose snapshot was disposed by its opener fails with `snapshot N not found`; the port says the view is closed. */
function closedOr(error: unknown): unknown {
  return error instanceof Error && SNAPSHOT_GONE.test(error.message) ? new CompilerViewClosedError(error.message) : error;
}

/** A closed snapshot is a closed view; a dead compiler process is a process error that names the operation; the rest is as it came. */
function translate(error: unknown, operation: string): unknown {
  const closed = closedOr(error);
  return closed === error ? processOr(error, operation) : closed;
}

/** What the owner of a view learns of the compiler process behind it. */
export interface ViewOwner {
  /** The names of every file of the program, when the view's program lists a part of it. */
  whole?: () => readonly string[];
  /** A read found the process gone. */
  died?(cause: Error): void;
  /** The client lacks a part the view reads: the owner ends its process before the view throws. */
  refused?(): void;
}

/** A diagnostic with the messages the compiler puts under its head message, each with its own chain. */
type Chained = NativeDiagnostic & { readonly messageChain?: readonly Chained[] };

/** The lines of a message chain, two more spaces at each level. */
function chainLines(chain: readonly Chained[] | undefined, indent: string): string[] {
  return (chain ?? []).flatMap((link) => [`${indent}${link.text}`, ...chainLines(link.messageChain, `${indent}  `)]);
}

/**
 * A view of one native program. `close()` makes every later call throw. It does not dispose the snapshot: the opener does,
 * and a call after that throws the same error. `owned` is the revision the owner of the view keeps (a session counts its own
 * changes); without it, a hash of every file name and content hash. `release` runs once, at the first `close()`: a view that owns its
 * snapshot disposes it there. `owner` is told of a process that is gone, and of a client the view refuses.
 */
export function createView(
  compiler: NativeCompiler,
  program: NativeProgram,
  owned?: string,
  release?: () => void,
  owner: ViewOwner = {},
): ProgramView {
  let closed = false;
  const failed = (error: unknown, operation: string): unknown => {
    const translated = translate(error, operation);
    if (translated instanceof CompilerProcessError) owner.died?.(translated.cause);
    return translated;
  };
  const before = (): void => {
    if (closed) throw new CompilerViewClosedError();
  };
  const sourceFiles = (): readonly SourceFileRef[] =>
    program.getSourceFileNames().flatMap((name) => program.getSourceFile(name) ?? []);
  // Declaration files are left out before they are asked for: each one is a request to the compiler.
  const projectFiles = (): readonly SourceFileRef[] =>
    (owner.whole?.() ?? [])
      .filter((name) => !/\.d(\.[^./\\]+)?\.[cm]?ts$/.test(name) && !name.includes('/node_modules/'))
      .flatMap((name) => program.getSourceFile(name) ?? []);
  const contentHashOf = (file: SourceFileRef): string => {
    const hash: unknown = Reflect.get(file, 'contentHash');
    if (typeof hash === 'string') return hash;
    owner.refused?.();
    throw new MissingCompilerPartError('contentHash', compiler.version);
  };
  const syntax = createSyntax(compiler);
  const resolutionOf = (specifier: NodeRef): ModuleResolution | undefined => {
    if (program.getResolvedModuleFromModuleSpecifier === undefined) return undefined;
    const fileName = syntax.fileNameOf(syntax.sourceFileOf(specifier));
    const resolved = program.getResolvedModuleFromModuleSpecifier(specifier as NativeNode, fileName);
    return resolved?.resolvedFileName === undefined ? 'unresolved' : 'resolved';
  };
  const compilerErrors = (file: SourceFileRef): readonly CompilerError[] =>
    (program.getSemanticDiagnostics?.(syntax.fileNameOf(file)) ?? []).flatMap((diagnostic) => {
      const { startPosition, code, text, messageChain }: Chained = diagnostic;
      if (startPosition === undefined) return [];
      const { line, character } = startPosition;
      return [{ line, character, code, text, chain: chainLines(messageChain, '  '), source: diagnostic }];
    });
  const compilerFailure = (specifier: NodeRef): string | undefined => {
    const file = syntax.sourceFileOf(specifier);
    const { line, character } = syntax.positionOf(file, syntax.spanOf(specifier).start);
    return compilerErrors(file).find((error) => error.line === line && error.character === character)?.text;
  };
  const files = guarded(
    {
      compilerFailure,
      compilerErrors,
      sourceFiles,
      ...(owner.whole ? { projectFiles } : {}),
      sourceFile: (fileName: string): SourceFileRef | undefined => program.getSourceFile(fileName),
      rootOf: (file: SourceFileRef) => file,
      resolutionOf,
    },
    before,
    failed,
    'view',
  );
  const view: ProgramView = {
    get revision() {
      before();
      return owned ?? revisionOf(sourceFiles().flatMap((file) => [file.fileName, contentHashOf(file)]));
    },
    syntax: guarded(syntax, before, failed, 'syntax'),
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
