import type { NodeRef, SignatureRef, SourceFileRef, SymbolRef, TypeRef } from '../../compiler';

// The part of TypeScript 7.1 (`typescript/sync`, `typescript/ast`, `typescript/ast/is`) this binding reads. Core imports none of
// these modules: the caller loads them and hands them to `createNativeBinding`. Every name below was read on 7.1.2.

/** The object a symbol keeps for a declaration. `resolve()` gives the node of the file walk. */
export interface NativeHandle {
  resolve(): NativeNode;
}

export interface NativeNode extends NodeRef {
  readonly kind: number;
  readonly flags: number;
  readonly parent?: NativeNode;
  readonly modifiers?: Iterable<NativeNode>;
  getStart(sourceFile?: NativeFile, includeJsDocComment?: boolean): number;
  getEnd(): number;
  getText(): string;
  getSourceFile(): NativeFile;
  forEachChild(visit: (child: NativeNode) => unknown): unknown;
}

export interface NativeFile extends NativeNode, SourceFileRef {
  readonly contentHash: string;
  readonly text: string;
  getLineAndCharacterOfPosition(offset: number): { readonly line: number; readonly character: number };
}

export interface NativeSymbol extends SymbolRef {
  readonly flags: number;
  readonly declarations?: readonly NativeHandle[];
  readonly valueDeclaration?: NativeHandle;
}

export interface NativeType extends TypeRef {
  readonly flags: number;
  getSymbol(): NativeSymbol | undefined;
  getAliasSymbol(): NativeSymbol | undefined;
  getAliasTypeArguments(): readonly NativeType[] | undefined;
  getTypes(): readonly NativeType[];
  getProperties(): readonly NativeSymbol[];
  getProperty(name: string): NativeSymbol | undefined;
  getBaseTypes(): readonly NativeType[] | undefined;
  getCallSignatures(): readonly NativeSignature[];
  getConstructSignatures(): readonly NativeSignature[];
  getTarget(): NativeType;
  getBaseType(): NativeType | undefined;
  isUnionType(): boolean;
  isIntersectionType(): boolean;
  isTypeReference(): boolean;
  isTupleType(): boolean;
}

export interface NativeSignature extends SignatureRef {
  readonly declaration?: NativeHandle;
  getParameters(): readonly NativeSymbol[];
}

export interface NativeChecker {
  getSymbolAtLocation(node: NativeNode): NativeSymbol | undefined;
  getAliasedSymbol(symbol: NativeSymbol): NativeSymbol;
  getImmediateAliasedSymbol(symbol: NativeSymbol): NativeSymbol | undefined;
  getShorthandAssignmentValueSymbol(node: NativeNode): NativeSymbol | undefined;
  getExportsOfModule(symbol: NativeSymbol): readonly NativeSymbol[];
  getSymbolsInScope(location: NativeNode, meaning: number): readonly NativeSymbol[];
  getTypeAtLocation(node: NativeNode): NativeType;
  getTypeFromTypeNode(node: NativeNode): NativeType;
  getTypeOfSymbol(symbol: NativeSymbol): NativeType;
  getTypeOfSymbolAtLocation(symbol: NativeSymbol, node: NativeNode): NativeType;
  getDeclaredTypeOfSymbol(symbol: NativeSymbol): NativeType;
  typeToString(type: NativeType, enclosingDeclaration?: NativeNode, flags?: number): string;
  isTypeAssignableTo(source: NativeType, target: NativeType): boolean;
  getNonNullableType(type: NativeType): NativeType;
  getPropertiesOfType(type: NativeType): readonly NativeSymbol[];
  getReturnTypeOfSignature(signature: NativeSignature): NativeType;
  getTypeArguments(type: NativeType): readonly NativeType[];
  isArrayType(type: NativeType): boolean;
  isTupleType(type: NativeType): boolean;
}

export interface NativeProject {
  readonly checker: NativeChecker;
}

export interface NativeProgram {
  getProject(): NativeProject;
  getSourceFile(fileName: string): NativeFile | undefined;
  getSourceFileNames(): readonly string[];
  isSourceFileDefaultLibrary(file: NativeFile): boolean;
}

/** The three modules the binding is given. The enums are read by name, so no number is ever written in core. */
export interface NativeCompiler {
  readonly sync: { readonly SymbolFlags: object; readonly TypeFlags: object; readonly ElementFlags: object; readonly ModifierFlags: object; readonly TypeFormatFlags: object };
  readonly ast: { readonly SyntaxKind: object; readonly NodeFlags: object; readonly getNameOfDeclaration: (node: never) => unknown };
  readonly is: { readonly isExpression: (node: never) => boolean };
}
