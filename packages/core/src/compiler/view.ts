import type { NodeRef, SourceFileRef } from './handles';
import type { Semantics } from './semantics';
import type { Syntax } from './syntax';

/** Thrown by any call on a view after `close()`, and by a call whose compiler snapshot is gone. */
export class CompilerViewClosedError extends Error {
  override readonly name = 'CompilerViewClosedError';

  constructor(message = 'The compiler view is closed.') {
    super(message);
  }
}

/**
 * Thrown by a call on a view when the compiler process behind it failed: it was killed, it exited, or its channel is closed.
 * `operation` is the port operation (`semantics.typeText`), `cause` the error the compiler gave. A closed view is not this error.
 */
export class CompilerProcessError extends Error {
  override readonly name = 'CompilerProcessError';

  constructor(
    readonly operation: string,
    override readonly cause: Error,
  ) {
    super(`The compiler process failed in ${operation}: ${cause.message}`, { cause });
  }
}

/** How a program resolved a module specifier: to a file, or to no file. */
export type ModuleResolution = 'resolved' | 'unresolved';

/** A semantic error the compiler reports in one file. Line and character are zero-based. */
export interface CompilerError {
  readonly line: number;
  readonly character: number;
  readonly code: number;
  /** The head of the message. */
  readonly text: string;
  /** The lines of the message chain under the head, indented as `tsc` prints them. */
  readonly chain: readonly string[];
  /** The diagnostic of the compiler: a classic host lists it as it is. */
  readonly source: object;
}

/** One program, read through the port. */
export interface ProgramView {
  /** Changes when a file of the view changes. */
  readonly revision: string;
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  sourceFiles(): readonly SourceFileRef[];
  /** Every source file of the program, whatever {@link sourceFiles} lists. Absent when the two are the same. */
  projectFiles?(): readonly SourceFileRef[];
  sourceFile(fileName: string): SourceFileRef | undefined;
  rootOf(file: SourceFileRef): NodeRef;
  /** What the program recorded for the module specifier node of an import or an export, or `undefined` when it recorded nothing. */
  resolutionOf(specifier: NodeRef): ModuleResolution | undefined;
  /**
   * Why an import of a file names no file, as the runtime that resolves the imports of the project says it. Only a project of
   * such a runtime (Deno) has this.
   */
  importFailure?(fileName: string, specifier: string): string | undefined;
  /**
   * What the compiler says of an import it resolved to no file: the head text of the semantic diagnostic at that specifier,
   * or `undefined` when it has none there (`@ts-ignore`, a program that gives no diagnostics). It asks for the diagnostics
   * of that one file. A project without `importFailure` has this.
   */
  compilerFailure?(specifier: NodeRef): string | undefined;
  /**
   * The semantic errors of one file, as the compiler reports them on this program. It asks for the diagnostics of that one
   * file. A view of a binding has it.
   */
  compilerErrors?(file: SourceFileRef): readonly CompilerError[];
  /**
   * An object that stays the same from one program of a session to the next while the answers over a file hold: the file, what it
   * reaches through its imports and their resolutions, and what types every file (a script, `declare module`, `declare global`)
   * are the same. Absent on a view no session keeps files for.
   */
  stampOf?(file: SourceFileRef): object;
  /** A second call does nothing. */
  close(): void;
}

// A registered symbol, not a module-level map: two copies of core (a host that loads one beside the analyzer's) read the same record.
const PROGRAM = Symbol.for('neosyringe.view.program');

/** The binding that made `view` records the program behind it: a host that opened a view hands it to a call that reads a program. */
export function recordProgram(view: ProgramView, program: object): void {
  Object.defineProperty(view, PROGRAM, { value: program });
}

/** True for a view that a binding made and recorded. */
export function isRecordedView(source: object): source is ProgramView {
  return Reflect.has(source, PROGRAM);
}

/** The program behind a view of a binding, or `source` itself when it is not a recorded view. */
export function programOf<P extends object>(source: P | ProgramView): P {
  return isRecordedView(source) ? (Reflect.get(source, PROGRAM) as P) : source;
}
