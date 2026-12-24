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
  getSymbolAtLocation(nodes: readonly NativeNode[]): (NativeSymbol | undefined)[];
  getAliasedSymbol(symbol: NativeSymbol): NativeSymbol;
  getImmediateAliasedSymbol(symbol: NativeSymbol): NativeSymbol | undefined;
  getShorthandAssignmentValueSymbol(node: NativeNode): NativeSymbol | undefined;
  getExportsOfModule(symbol: NativeSymbol): readonly NativeSymbol[];
  getSymbolsInScope(location: NativeNode, meaning: number): readonly NativeSymbol[];
  getTypeAtLocation(node: NativeNode): NativeType;
  getTypeAtLocation(nodes: readonly NativeNode[]): NativeType[];
  getTypeFromTypeNode(node: NativeNode): NativeType;
  getTypeOfSymbol(symbol: NativeSymbol): NativeType;
  getTypeOfSymbol(symbols: readonly NativeSymbol[]): NativeType[];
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
  /** A program a caller made may have none: a view of it records no resolution. */
  getResolvedModuleFromModuleSpecifier?(specifier: NativeNode, fileName: string): { readonly resolvedFileName?: string } | undefined;
  /** Of one file, or of the whole program. A program a caller made may have none: an unresolved import then has no text of the compiler. */
  getSemanticDiagnostics?(fileName?: string): readonly NativeDiagnostic[];
  /** The options of the project: the tokens manifest reads its emit folders. */
  getCompilerOptions?(): object;
}

/** A diagnostic of the compiler process: the part a session reads. */
export interface NativeDiagnostic {
  readonly fileName?: string;
  readonly code: number;
  readonly category: number;
  readonly text: string;
  /** Zero-based line and UTF-16 character of the start, when the diagnostic has a position. */
  readonly startPosition?: { readonly line: number; readonly character: number };
}

/** What `emitToString` gives: every file the compiler would write, by its output path, and the source it came from. */
export interface NativeEmitOutput {
  readonly emitSkipped: boolean;
  readonly diagnostics: readonly NativeDiagnostic[];
  readonly outputFiles: ReadonlyMap<string, { readonly text: string; readonly sourceFileName?: string }>;
}

/** What `parseConfigFile` gives: the options as the compiler's own numeric object, the files the tsconfig lists. */
export interface NativeConfig {
  readonly fileNames: readonly string[];
  readonly options: object;
  readonly errors: readonly NativeDiagnostic[];
  /** The JSON of the tsconfig as written: `references` is read from it. */
  readonly raw?: unknown;
}

/** A program the session built from its own roots and options (`createPrograms`), not opened from a tsconfig. */
export interface NativeSessionProgram extends NativeProgram {
  getProgramDiagnostics(): readonly NativeDiagnostic[];
  getSyntacticDiagnostics(): readonly NativeDiagnostic[];
  getGlobalDiagnostics(): readonly NativeDiagnostic[];
  getSemanticDiagnostics(fileName?: string): readonly NativeDiagnostic[];
  /** The files the project options say to emit, from the texts the process reads. Nothing is written. */
  emitToString(): NativeEmitOutput;
  getResolvedModuleFromModuleSpecifier(specifier: NativeNode, fileName: string): { readonly resolvedFileName?: string } | undefined;
  getCompilerOptions(): object;
}

export interface NativeSnapshot {
  readonly operation: { readonly createdPrograms: readonly NativeSessionProgram[] };
  dispose(): void;
}

/** The host filesystem callbacks the process calls back. The 7.1 client wants all eight; `serverFS` names what stays with the process. */
export interface NativeFileSystem {
  readFile(fileName: string): string | undefined;
  fileExists(fileName: string): boolean;
  directoryExists: unknown;
  getAccessibleEntries: unknown;
  realpath: unknown;
  stat: unknown;
  writeFile: unknown;
  removeFile: unknown;
}

/** One compiler process, spoken to through `typescript/sync`. */
export interface NativeApi {
  parseConfigFile(file: string): NativeConfig;
  createSnapshot(params: {
    createPrograms: readonly { rootFiles: readonly string[]; compilerOptions: object }[];
  }): NativeSnapshot;
  close(): void;
}

/** The three modules the binding is given. The enums are read by name, so no number is ever written in core. */
export interface NativeCompiler {
  /** The version of the package the modules came from. The binding is the one of the 7.1 line when it is not given. */
  readonly version?: string;
  readonly sync: {
    readonly SymbolFlags: object;
    readonly TypeFlags: object;
    readonly ElementFlags: object;
    readonly ModifierFlags: object;
    readonly TypeFormatFlags: object;
    readonly DiagnosticCategory: object;
    /** The enums of the options a project with no tsconfig is read with. */
    readonly ModuleKind: object;
    readonly ModuleResolutionKind: object;
    readonly ScriptTarget: object;
    /** The client of a compiler process. Only a session and `readProject` start one, through `startProcess`. */
    readonly API: new (options: never) => object;
  };
  readonly ast: { readonly SyntaxKind: object; readonly NodeFlags: object; readonly getNameOfDeclaration: (node: never) => unknown };
  readonly is: { readonly isExpression: (node: never) => boolean };
  /** `typescript/fs`: the names a session gives the process for the callbacks it serves itself. Only `openSession` reads it. */
  readonly fs: { readonly serverFS: { readonly useOS: symbol; readonly noop: symbol } };
}
