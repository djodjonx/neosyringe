// Handles are opaque to the analyzer. Each is a small structural subset that the real compiler objects satisfy, so a
// binding hands them out as they are and identity maps keep working. No handle exposes a kind or a flag.

/** A syntax node. */
export interface NodeRef {
  readonly pos: number;
  readonly end: number;
}

/** A node that is a source file. */
export interface SourceFileRef extends NodeRef {
  readonly fileName: string;
}

export interface SymbolRef {
  readonly name: string;
}

export interface TypeRef {
  getSymbol(): SymbolRef | undefined;
}

export interface SignatureRef {
  getParameters(): readonly SymbolRef[];
}

/** A range of one file, `start` without leading trivia. Offsets are character positions. */
export interface Span {
  readonly file: string;
  readonly start: number;
  readonly end: number;
}

/** A symbol declaration: where it is, and the node that sits there. `node` is `===` to the node of a walk of the file. */
export interface Declaration {
  readonly span: Span;
  readonly node: NodeRef;
}
