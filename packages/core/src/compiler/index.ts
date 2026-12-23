// The compiler port: what core asks a compiler. Types, and the error of a closed view. No import of `typescript`.
export { CompilerProcessError, CompilerViewClosedError, isRecordedView, programOf, recordProgram } from './view';
export type { ModuleResolution, ProgramView } from './view';
export { CompilerSessionClosedError, optionsFingerprint } from './session';
export type { CompilerSession, EmitDiagnostic, EmitOutcome, EmitSink, EmittingSession, SessionOptions, SessionScope, SessionStats, SourceStore } from './session';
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
export type { CompilerBinding, EmitFolders, ParsedFile, ProjectInput, ResolvedProject, SelectedBinding, SourceFiles, ViewHooks } from './binding';
