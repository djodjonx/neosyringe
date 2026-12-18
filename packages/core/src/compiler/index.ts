// The compiler port: what core asks a compiler. Types, and the error of a closed view. No import of `typescript`.
export { CompilerViewClosedError } from './view';
export type { ProgramView } from './view';
export type { Declaration, NodeRef, SignatureRef, SourceFileRef, Span, SymbolRef, TypeRef } from './handles';
export type {
  ModifierName,
  NodeFact,
  NodeGroupName,
  NodeListRole,
  NodeRole,
  SignatureKindName,
  SymbolFact,
  SyntaxKindName,
  TupleElementName,
  TypeFact,
} from './names';
export type { LiteralValue, Semantics } from './semantics';
export type { Syntax } from './syntax';
