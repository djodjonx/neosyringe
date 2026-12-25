import type * as ts from 'typescript';
import type { NodeRef, Semantics, SymbolRef, Syntax, SourceFileRef } from '../../compiler';
import type {
  AnalysisError,
  ClassReference,
  ConfigType,
  DependencyEdge,
  DependencyGraph,
  ExtendsLink,
  ServiceDefinition,
  SourceOrigin,
  TokenId,
  BorrowedRegistration,
  CopiedBinding,
  ScopeInput,
} from '../../model/graph';
import { relativeToRoot } from './projectRelative';
import { child, children, textOfName } from './syntaxReads';


/**
 * The compiler's types, spelled in one place: a file of the analyzer that names a node, a source file or a call writes `ts.Node`
 * after `import type { ts } from './plainFacts'` and imports no compiler module itself. A symbol, a type and a signature are the
 * handles of the port (`SymbolRef`, `TypeRef`, `SignatureRef`), never a compiler type.
 */
export type { ts };

/**
 * The compiler objects a layer of the analyzer names without importing `typescript` itself: a node, a symbol, a program.
 * The file `plainFacts.ts` is the one place the analyzer spells them.
 */
export type CompilerNode = ts.Node;
export type CompilerSourceFile = ts.SourceFile;
export type CompilerCall = ts.CallExpression;

/**
 * The graph types that hold a compiler object (#326): they are declared here, the one analyzer file that names the compiler,
 * so the model imports none. `analyzer/types.ts` keeps their names.
 */
/** Diagnostic for a constructor shape the analyzer will not treat as zero dependencies. */
type DiagnosticReason = import('../../model/graph').DiagnosticReason;

export interface ConstructorDiagnostic {
  code: 'NEO_CONFIG_UNSUPPORTED' | 'NEO_TOKEN_BOUNDARY_UNSUPPORTED' | 'NEO_TOKEN_UNSUPPORTED';
  message: string;
  paramName?: string;
  /** The kind of a refused parameter and the class a property token can name, for the fix. */
  reason?: DiagnosticReason;
  className?: string;
  /** Where the error sits when it is not the registration (the `provider` expression). */
  node?: ts.Node;
  /** The parameter or the `extends` clause the refusal comes from. */
  causedAt?: ts.Expression | ts.ParameterDeclaration;
}

/** Effective construct signature shared by the legacy and modular paths. */
export interface ConstructorSignature {
  edges: DependencyEdge[];
  diagnostics: ConstructorDiagnostic[];
}

/**
 * One entry of `declareContainerTokens<{ ... }>`, as what generated code can hand the old container for it. A class is
 * handed as itself. A consumer of any other entry is refused.
 */
export interface DeclaredEntry {
  /** The declared type as written, for a message. */
  name: string;
  /** The entry names no class (`not-a-class`), or one instance of a generic class (`generic`). */
  refusal?: 'not-a-class' | 'generic';
  /** The class of the entry. Absent on a refused one. */
  symbol?: SymbolRef;
  /** The file that names the class without an import. Absent for a class of a declaration file, or a nested one. */
  localFile?: string;
  /**
   * How another file imports the class: the name its module exports it under, and for a class of a declaration file the
   * specifier the user wrote, or the module that specifier names. Absent: no file can import it.
   */
  importedBy?: { exportedAs: string; specifier?: string; path?: string };
}

/**
 * Represents a collected configuration (defineBuilderConfig or definePartialConfig).
 */
export interface ConfigGraph {
  /** Unique container ID (from 'name' field or generated hash) */
  containerId: string;

  /**
   * Identity of this config: hash of the project-relative POSIX path, the
   * call position and the config text. Never the container name.
   */
  containerKey?: string;

  /** Variable name (appContainer, sharedPartial) */
  name: string;

  /** Configuration type */
  type: ConfigType;

  /** Source file containing this config */
  sourceFile: SourceFileRef;

  /** AST node of the call expression */
  node: ts.CallExpression;

  /** Local injections (tokenId -> info) */
  localInjections: Map<TokenId, InjectionInfo>;

  /** Duplicate injections detected during collection (for error reporting) */
  duplicates: InjectionInfo[];

  /** Extended partial names - BUILDER ONLY */
  extendsRefs: string[];

  /** Parent container reference - BUILDER ONLY */
  useContainerRef: string | null;

  /** Tokens provided by legacy parent containers (declareContainerTokens) - BUILDER ONLY */
  legacyParentTokens?: Set<TokenId>;

  /** What generated code can hand the old container for each of `legacyParentTokens` - BUILDER ONLY */
  legacyParentEntries?: Map<TokenId, DeclaredEntry>;

  /**
   * Token IDs declared as external dependencies by a partial config (via `expects`).
   * These tokens will be provided by the host BuilderConfig, not by the partial itself.
   * PARTIAL ONLY — undefined for builder configs.
   */
  expectedExternalTokens?: Set<TokenId>;

  /** Container name from config */
  containerName?: string;

  /** Errors from useValue primitive type violations */
  valueErrors?: LocatedError[];

  /** Multi-registrations (token -> ordered list of injection infos) */
  multiInjections?: Map<TokenId, InjectionInfo[]>;

  /** Absent means open. ADR006 line 9. `roots` on DependencyGraph stays empty. */
  optimizationMode?: 'open' | 'closed';

  /** Simple exported roots of a closed container. */
  publicRoots?: TokenId[];

  /** `{ all: token }` roots. resolveAll is allowed for these tokens only. */
  publicMultiRoots?: TokenId[];

  /** Eager tokens. They start once and are not public roots. ADR006 line 12. */
  eagerRoots?: TokenId[];

  /** Literal `runtime.profile`. Absent means full. ADR007 "Profils de génération". */
  runtimeProfile?: 'full' | 'minimal';

  /** Literal `initialization.concurrency`, a positive integer. Absent means 1, the sequential initialization. BUILDER ONLY. */
  initializationConcurrency?: number;

  /** The inputs of a literal `scopeInputs`, in declared order. A rejected entry is not listed. BUILDER ONLY. */
  scopeInputs?: ScopeInput[];

  /**
   * Partials listed in `extends`, as configuration identities, in array order.
   * `key` is the `containerKey` of the partial, `binding` the text written in `extends`.
   * An element that is not a partial has no link.
   */
  extendsLinks?: ExtendsLink[];

  /** `containerKey` of the config named by `useContainer`, followed through aliases. */
  useContainerKey?: string;

  /** What `useContainer` names: a NeoSyringe config or a `declareContainerTokens` shim. */
  useContainerKind?: 'config' | 'declared';

  /**
   * Errors of injections that never became a registration (parser errors, a partial spread),
   * in source order. They are also listed in `valueErrors`.
   */
  rejectedInjections?: LocatedError[];

  /** Errors of the literal `optimization` and `runtime` blocks. They are also listed in `valueErrors`. */
  optimizationErrors?: LocatedError[];

  /**
   * Parsed injections dropped because the same token is registered with and without `multi: true`.
   * They own no registration here, but a host that extends this config may still see them as one.
   */
  conflicts?: InjectionInfo[];
}

/**
 * A `defineBuilderConfig` call the collector could not turn into a config.
 * `shape`: not assigned to a variable or `export default`, so it cannot be located for replacement.
 * `failed`: parsing the call threw. The snapshot reports that error at the call. The graph step throws it again.
 * An argument that is not an object literal is a config with `NEO_CONFIG_UNSUPPORTED`, not a rejection.
 */
export type RejectedBuilder =
  | { node: ts.CallExpression; reason: 'shape' }
  | { node: ts.CallExpression; reason: 'failed'; error: unknown };

/** Everything one collection found, in discovery order. */
export interface ConfigCollection {
  configs: Map<string, ConfigGraph>;
  rejected: RejectedBuilder[];
  /** Builders and partials as found, with rejected builders in place. */
  discovery: ReadonlyArray<ConfigGraph | RejectedBuilder>;
}

/**
 * Information about a single injection.
 */
export interface InjectionInfo {
  readonly __kind: 'info';

  /** Service definition */
  definition: ServiceDefinition;

  /** AST node for error positioning */
  node: ts.Node;

  /** Token text for error messages */
  tokenText: string;

  /** Is this a scoped override? */
  isScoped: boolean;

  /** True when registered with multi: true */
  isMulti: boolean;

  /** Warnings produced while parsing this injection. The registration is kept. */
  warnings?: LocatedError[];

  /** Errors found in the calls an inline factory makes on its context. The registration is kept. */
  contextErrors?: LocatedError[];
}

/**
 * An error as the analyzer builds it: the plain fields of `AnalysisError`, but for the position, and the compiler objects
 * it comes from. The snapshot turns it into an `AnalysisError`. A `LocatedError` never leaves the analyzer.
 */
export interface LocatedError extends Omit<AnalysisError, 'origin' | 'line' | 'character'> {
  /** The AST node where the error occurred. */
  node: ts.Node;

  /** The source file containing the error. */
  sourceFile: SourceFileRef;

  /** What was read when the error was raised: the error of a broken import takes its place when this names one. */
  causedAt?: ts.Expression | ts.ParameterDeclaration;
}

/** A graph while the analyzer builds it: its errors still hold their compiler objects. The snapshot hands out a `DependencyGraph`. */
export type LocatedGraph = DependencyGraph<LocatedError>;

/** A graph read for what is not its errors: the analyzer's own graph, or the one it hands out. */
export type AnyGraph = DependencyGraph<AnalysisError | LocatedError>;

/**
 * Result of analyzing a file or program.
 */
export interface AnalysisResult {
  /** All configs collected */
  configs: Map<string, ConfigGraph>;

  /** Detected errors */
  errors: AnalysisError[];

  /** Primary graph for code generation */
  primaryGraph?: DependencyGraph;
}

/** The declaration nodes of a symbol, as compiler nodes. */
export function declarationNodes(semantics: Semantics, symbol: SymbolRef): ts.Declaration[] {
  return semantics.declarationsOf(symbol).map((declaration) => declaration.node as ts.Declaration);
}

/** The node of the value declaration of a symbol, when it has one. */
export function valueDeclarationNode(semantics: Semantics, symbol: SymbolRef): ts.Declaration | undefined {
  return semantics.valueDeclarationOf(symbol)?.node as ts.Declaration | undefined;
}

/**
 * The plain facts the generator derives from the compiler objects of the graph model (#315): the class reference of a
 * symbol, where a node sits, and the position of an error.
 */

/** File, start and length of the exact text `node.getText(sourceFile)` returns. `file` is the name the program holds. */
export function originOf(syntax: Syntax, node: ts.Node): SourceOrigin {
  const sourceFile = syntax.sourceFileOf(node);
  const { start, end } = syntax.spanOf(node);
  return { file: syntax.fileNameOf(sourceFile), start, length: end - start };
}

/**
 * The plain error of a located one: the same fields, with `origin`, `line` and `character` (both 0-based, of the start of
 * the node) in place of `node` and `sourceFile`. The compiler objects stay with the analyzer: the copy holds none, and
 * `JSON.stringify` of it loses nothing.
 */
export function plainErrorOf(syntax: Syntax, error: LocatedError): AnalysisError {
  const { node, sourceFile, causedAt, ...rest } = error;
  const origin = originOf(syntax, node);
  const position = syntax.positionOf(sourceFile, origin.start);
  return { ...rest, origin, line: position.line, character: position.character };
}

/** The plain errors of the located ones, in the same order. */
export function stampErrors(syntax: Syntax, errors: readonly LocatedError[]): AnalysisError[] {
  return errors.map((error) => plainErrorOf(syntax, error));
}

/**
 * Makes the errors of a graph plain, in place: the compiler table keys a graph by its identity, so the graph the snapshot
 * hands out is the one the build made. Returns the same graph.
 */
export function stampGraph(syntax: Syntax, graph: LocatedGraph): DependencyGraph {
  return Object.assign(graph, { errors: graph.errors === undefined ? undefined : stampErrors(syntax, graph.errors) });
}

/** The plain reference of a class symbol. One symbol gives one object, and one declaration gives one object. */
export interface ClassReferences {
  of(symbol: SymbolRef): ClassReference;
}

/**
 * Whether the statements of a file are all pure declarations. A copy of the generator's rule
 * (`Generator.ts` `hasTopLevelEffect`, ADR006 lines 35-38) that reads the tree through a `Syntax`: the generator is a layer
 * that never imports the analyzer, and #316 deletes its copy.
 */
class LoadEffect {
  constructor(private readonly syntax: Syntax) {}

  of(file: SourceFileRef): boolean {
    return children<ts.Statement>(this.syntax, file, 'statements').some((statement) => !this.pure(statement));
  }

  private pure(statement: ts.Statement): boolean {
    const { syntax } = this;
    if (syntax.is(statement, 'InterfaceDeclaration') || syntax.is(statement, 'TypeAliasDeclaration') || syntax.is(statement, 'FunctionDeclaration')) return true;
    if (syntax.is(statement, 'ImportDeclaration')) return this.importIsTypeOnly(statement);
    if (syntax.is(statement, 'ExportDeclaration')) return this.exportIsTypeOnly(statement);
    if (syntax.is(statement, 'ClassDeclaration')) return !this.classRuns(statement);
    return false;
  }

  private importIsTypeOnly(statement: ts.Statement): boolean {
    const { syntax } = this;
    const clause = child(syntax, statement, 'importClause');
    if (!clause || child(syntax, clause, 'name')) return false;
    if (syntax.hasFact(clause, 'isTypeOnly')) return true;
    const named = child(syntax, clause, 'namedBindings');
    if (!named || !syntax.is(named, 'NamedImports')) return false;
    const elements = children(syntax, named, 'elements');
    return elements.length > 0 && elements.every((element) => syntax.hasFact(element, 'isTypeOnly'));
  }

  private exportIsTypeOnly(statement: ts.Statement): boolean {
    const { syntax } = this;
    if (syntax.hasFact(statement, 'isTypeOnly')) return true;
    const clause = child(syntax, statement, 'exportClause');
    if (!clause || !syntax.is(clause, 'NamedExports')) return false;
    const elements = children(syntax, clause, 'elements');
    return elements.length > 0 && elements.every((element) => syntax.hasFact(element, 'isTypeOnly'));
  }

  private classRuns(statement: ts.Statement): boolean {
    const { syntax } = this;
    if (this.decorated(statement) || this.definitionRuns(statement)) return true;
    for (const member of children<ts.ClassElement>(syntax, statement, 'members')) {
      if (this.decorated(member) || syntax.is(member, 'ClassStaticBlockDeclaration')) return true;
      if (!syntax.is(member, 'PropertyDeclaration') || !child(syntax, member, 'initializer')) continue;
      if (syntax.hasModifier(member, 'static')) return true;
    }
    return false;
  }

  /** A heritage call, a non-literal computed name, or a parameter decorator runs when the class is defined. */
  private definitionRuns(statement: ts.Statement): boolean {
    const { syntax } = this;
    for (const clause of children(syntax, statement, 'heritageClauses')) {
      if (syntax.tokenOf(clause) !== 'ExtendsKeyword') continue;
      if (children(syntax, clause, 'types').some((typeNode) => !this.heritageIsStable(child<ts.Expression>(syntax, typeNode, 'expression')))) return true;
    }
    for (const member of children<ts.ClassElement>(syntax, statement, 'members')) {
      if (syntax.is(member, 'Constructor')) {
        if (children(syntax, member, 'parameters').some((parameter) => this.decorated(parameter))) return true;
        continue;
      }
      const name = this.namedMember(member);
      if (name && this.computedNameRuns(name)) return true;
    }
    return false;
  }

  private heritageIsStable(expression: ts.Expression | undefined): boolean {
    const { syntax } = this;
    if (expression === undefined) return false;
    if (syntax.is(expression, 'Identifier')) return true;
    if (!syntax.is(expression, 'PropertyAccessExpression')) return false;
    return this.heritageIsStable(child<ts.Expression>(syntax, expression, 'expression'));
  }

  private namedMember(member: ts.ClassElement): ts.PropertyName | undefined {
    const { syntax } = this;
    if (syntax.is(member, 'PropertyDeclaration') || syntax.is(member, 'MethodDeclaration') || syntax.is(member, 'GetAccessor') || syntax.is(member, 'SetAccessor')) {
      return child<ts.PropertyName>(syntax, member, 'name');
    }
    return undefined;
  }

  private computedNameRuns(name: ts.PropertyName): boolean {
    const { syntax } = this;
    if (!syntax.is(name, 'ComputedPropertyName')) return false;
    const expression = child(syntax, name, 'expression');
    if (expression === undefined) return false;
    return !(syntax.is(expression, 'StringLiteral') || syntax.is(expression, 'NumericLiteral') || syntax.is(expression, 'NoSubstitutionTemplateLiteral'));
  }

  private decorated(node: NodeRef): boolean {
    return this.syntax.hasModifier(node, 'decorator');
  }
}

class References implements ClassReferences {
  private readonly bySymbol = new WeakMap<SymbolRef, ClassReference>();
  private readonly byId = new Map<string, ClassReference>();
  private readonly effects = new Map<NodeRef, boolean>();
  private readonly loadEffect: LoadEffect;
  private unplaced = 0;

  constructor(
    private readonly syntax: Syntax,
    private readonly semantics: Semantics,
    private readonly root: string,
  ) {
    this.loadEffect = new LoadEffect(syntax);
  }

  of(symbol: SymbolRef): ClassReference {
    const known = this.bySymbol.get(symbol);
    if (known) return known;
    const declaration = declarationNodes(this.semantics, symbol)[0];
    const reference = declaration ? this.placed(symbol, declaration) : this.unplacedOf(symbol);
    this.bySymbol.set(symbol, reference);
    return reference;
  }

  /** A symbol with a declaration: its id is the file and the start of the declaration, so every name of it shares one. */
  private placed(symbol: SymbolRef, declaration: ts.Declaration): ClassReference {
    const { syntax } = this;
    const sourceFile = syntax.sourceFileOf(declaration);
    const file = relativeToRoot(this.root, syntax.fileNameOf(sourceFile)).replace(/\\/g, '/');
    const id = `${file}#${syntax.spanOf(declaration).start}`;
    const existing = this.byId.get(id);
    if (existing) return existing;
    const reference: ClassReference = { id, name: this.semantics.nameOf(symbol), file, path: syntax.fileNameOf(sourceFile) };
    this.describe(reference, symbol);
    if (syntax.hasFact(sourceFile, 'isDeclarationFile')) reference.unimportable = true;
    else if (this.fileRuns(sourceFile)) reference.loadEffect = true;
    this.byId.set(id, reference);
    return reference;
  }

  /** A symbol with no declaration has no file: its id is `#`, its name and a number, in the order the symbols are met. */
  private unplacedOf(symbol: SymbolRef): ClassReference {
    this.unplaced += 1;
    const reference: ClassReference = { id: `#${this.semantics.nameOf(symbol)}:${this.unplaced}`, name: this.semantics.nameOf(symbol) };
    this.describe(reference, symbol);
    return reference;
  }

  private describe(reference: ClassReference, symbol: SymbolRef): void {
    const declaredName = this.declaredNameOf(symbol);
    if (declaredName !== undefined) reference.declaredName = declaredName;
    if (this.isGeneric(symbol)) reference.generic = true;
    if (this.semantics.symbolIs(symbol, 'class')) reference.classBinding = true;
  }

  private fileRuns(file: SourceFileRef): boolean {
    let runs = this.effects.get(file);
    if (runs === undefined) {
      runs = this.loadEffect.of(file);
      this.effects.set(file, runs);
    }
    return runs;
  }

  /** The name written at the declaration of a default export (the generator reads it when no local name is known). */
  private declaredNameOf(symbol: SymbolRef): string | undefined {
    if (this.semantics.nameOf(symbol) !== 'default') return undefined;
    const declaration = declarationNodes(this.semantics, symbol)[0];
    if (!declaration) return undefined;
    const { syntax } = this;
    if (syntax.is(declaration, 'ClassDeclaration') || syntax.is(declaration, 'FunctionDeclaration')) {
      const name = child(syntax, declaration, 'name');
      if (name) return textOfName(syntax, name);
    }
    return undefined;
  }

  /** A class that declares type parameters, written as a declaration or held by a variable (`providerTypes.ts`). */
  private isGeneric(symbol: SymbolRef): boolean {
    const { syntax } = this;
    return declarationNodes(this.semantics, symbol).some((declaration) => {
      const held = syntax.is(declaration, 'VariableDeclaration') ? child(syntax, declaration, 'initializer') : undefined;
      const written = syntax.is(declaration, 'ClassDeclaration') ? declaration : held && syntax.is(held, 'ClassExpression') ? held : undefined;
      return written !== undefined && children(syntax, written, 'typeParameters').length > 0;
    });
  }
}

/** One set of references per analysis: the reads it makes of a symbol and the root its ids are measured from. */
export function createClassReferences(syntax: Syntax, semantics: Semantics, root: string): ClassReferences {
  return new References(syntax, semantics, root);
}
