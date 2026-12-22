import type { Declaration, NodeRef, SignatureRef, SymbolRef, TypeRef } from './handles';
import type { SignatureKindName, SymbolFact, TupleElementName, TypeFact } from './names';

/** A literal type value. A big integer is its decimal text and its sign. */
export type LiteralValue = string | number | { readonly base10Value: string; readonly negative: boolean };

/** The reads on symbols and types. Asking twice for the same symbol or type gives `===` handles. */
export interface Semantics {
  symbolAt(node: NodeRef): SymbolRef | undefined;
  /**
   * `symbolAt` of each node, in order: the same handles, `[]` for `[]`. A native view sends one request for the whole list, where
   * a loop of `symbolAt` sends one per node.
   */
  symbolsAt(nodes: readonly NodeRef[]): readonly (SymbolRef | undefined)[];
  /** The symbol an alias stands for; the symbol itself when it is not an alias. */
  aliasedSymbol(symbol: SymbolRef): SymbolRef;
  /** One step of an alias chain, or `undefined` when the symbol is not an alias. */
  immediateAliasOf(symbol: SymbolRef): SymbolRef | undefined;
  shorthandValueSymbol(node: NodeRef): SymbolRef | undefined;
  exportsOf(moduleSymbol: SymbolRef): readonly SymbolRef[];
  /**
   * The names in scope at a node that have a declaration outside the default library.
   * The default-library names are left out on purpose: the two compilers ship different library files.
   */
  namesInScope(at: NodeRef): ReadonlySet<string>;
  /**
   * The symbols in scope at a node, with a name, a value, a type, a namespace or an alias: the library ones too (`Symbol`, `Array`), and
   * the globals another file of the program declares. Test `isDefaultLibSymbol` to tell the library from the program.
   */
  scopeSymbols(at: NodeRef): readonly SymbolRef[];
  /** True when every declaration of the symbol sits in a default library file (the global `Symbol`, `Promise`, ...). */
  isDefaultLibSymbol(symbol: SymbolRef): boolean;
  /**
   * True when the file of the node is a library of the compiler: named `lib.<name>.d.ts`, and one the compiler ships or serves as
   * its default library. A project file of that name is not one, whatever directive it holds.
   */
  isDefaultLibFile(node: NodeRef): boolean;
  nameOf(symbol: SymbolRef): string;
  symbolIs(symbol: SymbolRef, fact: SymbolFact): boolean;
  declarationsOf(symbol: SymbolRef): readonly Declaration[];
  valueDeclarationOf(symbol: SymbolRef): Declaration | undefined;
  declarationOfSignature(signature: SignatureRef): Declaration | undefined;

  typeAt(node: NodeRef): TypeRef;
  /** `typeAt` of each node, in order, on the terms of `symbolsAt`. */
  typesAt(nodes: readonly NodeRef[]): readonly TypeRef[];
  typeFromTypeNode(node: NodeRef): TypeRef;
  typeOfSymbol(symbol: SymbolRef, at?: NodeRef): TypeRef;
  /** `typeOfSymbol(symbol)` of each symbol, in order, on the terms of `symbolsAt`. It has no `at`: a read at a node stays single. */
  typesOfSymbols(symbols: readonly SymbolRef[]): readonly TypeRef[];
  declaredTypeOf(symbol: SymbolRef): TypeRef;
  /** The text `typeToString` prints with no node and no flag. */
  typeText(type: TypeRef): string;
  /**
   * The text `typeToString` prints for `type` at `at`: no truncation, and an alias written in full where it is declared
   * outside the scope of `at`.
   */
  typeTextAt(type: TypeRef, at: NodeRef): string;
  isAssignable(source: TypeRef, target: TypeRef): boolean;
  nonNullable(type: TypeRef): TypeRef;
  typeIs(type: TypeRef, fact: TypeFact): boolean;
  /** The members of a union or an intersection; `[]` for any other type. */
  partsOf(type: TypeRef): readonly TypeRef[];
  /** The type arguments of a type reference; `[]` for any other type, a union included. */
  typeArgumentsOf(type: TypeRef): readonly TypeRef[];
  targetOf(type: TypeRef): TypeRef | undefined;
  aliasOf(type: TypeRef): { readonly symbol: SymbolRef; readonly typeArguments: readonly TypeRef[] } | undefined;
  symbolOfType(type: TypeRef): SymbolRef | undefined;
  propertiesOf(type: TypeRef): readonly SymbolRef[];
  propertyOf(type: TypeRef, name: string): SymbolRef | undefined;
  baseTypesOf(type: TypeRef): readonly TypeRef[];
  signaturesOf(type: TypeRef, kind: SignatureKindName): readonly SignatureRef[];
  returnTypeOf(signature: SignatureRef): TypeRef;
  parametersOf(signature: SignatureRef): readonly SymbolRef[];
  literalValueOf(type: TypeRef): LiteralValue | undefined;
  substitutionBaseOf(type: TypeRef): TypeRef | undefined;
  tupleOf(type: TypeRef): { readonly elements: readonly TupleElementName[]; readonly readonly: boolean } | undefined;
}
