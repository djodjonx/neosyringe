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

/** One program, read through the port. */
export interface ProgramView {
  /** Changes when a file of the view changes. */
  readonly revision: string;
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  sourceFiles(): readonly SourceFileRef[];
  sourceFile(fileName: string): SourceFileRef | undefined;
  rootOf(file: SourceFileRef): NodeRef;
  /** A second call does nothing. */
  close(): void;
}
