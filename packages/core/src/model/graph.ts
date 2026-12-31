/**
 * Unique identifier for a token (interface name or class name).
 */
export type TokenId = string;

/**
 * How a service was registered in the container.
 * - `explicit`: Provider was explicitly specified.
 * - `autowire`: Token is both the token and provider (self-binding).
 * - `parent`: Inherited from parent container.
 * - `factory`: Provider is a factory function.
 * - `value`: A pre-built value registered directly.
 * - `alias`: `useExisting`, a token that answers what another token answers. It owns nothing.
 */
export type RegistrationType = 'explicit' | 'autowire' | 'parent' | 'factory' | 'value' | 'alias';

/** The token an alias stands for, as the registration names it. A chain is not followed here: the target may be an alias too. */
export interface AliasTarget {
  tokenId: TokenId;
  /** True when the target is `useInterface<T>()`: its runtime key is its id. */
  isInterfaceToken?: boolean;
  /** As {@link ServiceDefinition.typeLabel}, read from the `useExisting` expression. */
  typeLabel?: string;
}

/**
 * Where a copied expression sits in its source file. Plain data: `start` and `length` are
 * UTF-16 offsets into the text of `file` as the analysis read it.
 */
export interface SourceOrigin {
  file: string;
  start: number;
  length: number;
}

/**
 * A class the generator names, as plain data: what the analysis read from the compiler symbol of that class, written
 * once at analysis time. The generator reads nothing else of a class.
 */
export interface ClassReference {
  /**
   * Identity: the declaring file relative to the project root (forward slashes), `#`, and the start of the first
   * declaration (`src/a.ts#12`). One declaration has one id, whatever name reaches it (an alias, a re-export, a
   * namespace import); two declarations never share one. A symbol with no declaration has no file: its id is `#`, its name
   * and a number.
   */
  id: string;
  /** The name of the symbol: `default` for a default export. */
  name: string;
  /** The declaring file, relative to the project root, forward slashes. Absent when the symbol has no declaration. */
  file?: string;
  /**
   * The declaring file as the compiler spells it: the module an import of the class names. `file` is for identity and
   * stays the same from one machine to the next; `path` is the file to import. Absent with `file`.
   */
  path?: string;
  /** The name written at the declaration, when `name` is `default`. Absent for an anonymous default class. */
  declaredName?: string;
  /** The class declares type parameters. */
  generic?: true;
  /** The symbol is a class declaration (a token bound to a class, not to a value that holds one). */
  classBinding?: true;
  /** The declaring file runs code when it is loaded. */
  loadEffect?: true;
  /** The name the declaring module exports the class under, when an import of it has to read another name than `name`. */
  exportedAs?: string;
  /**
   * No import of `path` gives the class: the file is a declaration file, which has no JavaScript, or it does not export the
   * class as a value. The output reads it from what holds it: a binding of its own file, or the partial that registers it.
   */
  unimportable?: true;
  /** Declared by a script or a lib: in scope under its own name in every file. */
  global?: true;
  /**
   * The module specifier the user wrote for a class of a declaration file (`oldlib`): the output imports this, never
   * `path`, which has no JavaScript.
   */
  specifier?: string;
}

/**
 * A change the plugin makes inside a copied expression: the range `start`..`end` of the origin file
 * (absolute UTF-16 offsets) is written as `text`. Plain data. The text around it is still a copy.
 */
export interface SourceRewrite {
  start: number;
  end: number;
  text: string;
}

/**
 * A named type a generated file can refer to. Plain data, read where the type was written.
 * The generator names it with an `import type` (no runtime dependency), or by its own name where
 * the type sits in the file the output is written into.
 */
export interface TypeReference {
  /** The declared name of the type. */
  name: string;
  /** The file that declares it. */
  file: string;
  /** The name `file` exports it under (`default` for a default export). Absent: `file` does not export it. */
  exportName?: string;
  /** True for a type declared in a script file or in a lib: in scope in every file. */
  global?: true;
}

/**
 * A name a copied expression reads that is bound in its own file and is not part of the expression:
 * an import, or a top-level declaration the file exports. Plain data. The expression is copied into
 * another file, where the name means nothing until the generator imports the module and rewrites each read.
 */
export interface CopiedBinding {
  /**
   * Each read of the name inside the copied expression: absolute UTF-16 offsets in the origin file.
   * `shorthand` is the name when the read is an object shorthand (`{ Remote }`), which also writes the key.
   * `type` marks a read in a type position (a type reference, a `typeof` query, an `implements` clause): it is erased,
   * so it needs no runtime import.
   */
  ranges: ReadonlyArray<{ start: number; end: number; shorthand?: string; type?: true }>;
  /** The module that exports what the name stands for. */
  file: string;
  /** The name that module exports it under (`default` included). Absent: the name is the whole module (`import * as ns`). */
  exportName?: string;
  /**
   * The name `file` itself gives the declaration (`class Tag` exported as `Label` is `Tag`). Absent for a whole
   * module or an anonymous declaration. Where the copy lands in `file`, this is the name to read.
   */
  localName?: string;
}

/**
 * What a factory reads that a copy of its text in another file cannot: the output then calls the function of the partial
 * itself. Plain data, absolute UTF-16 offsets in the origin file.
 */
export interface UnboundReads {
  /** Each read of a name the file binds and no module of the project exports. `type`: in a type position, erased. */
  names: ReadonlyArray<{ start: number; end: number; type?: true }>;
  /** The text depends on the folder it is written in (a relative `import()`, `import.meta`, `__dirname`). */
  place?: true;
}

/** Where a registration of an extended partial is read at run time: `<binding>.injections[<index>]`. */
export interface PartialRead {
  /** The expression that names the partial in the container's file (`P.part`, `part`, `part.extends[0]`). */
  binding: string;
  index: number;
}

/**
 * Represents a single service definition in the dependency graph.
 */
export interface ServiceDefinition {
  /** Unique identifier for this service token. */
  tokenId: TokenId;

  /**
   * The concrete class implementation.
   * Undefined if the provider is a factory function.
   */
  implementationClass?: ClassReference;

  /**
   * The class of the token (if it is a Class/Value).
   * Undefined if the token is a virtual interface ID.
   */
  tokenClass?: ClassReference;

  /** Where the registration happened (for error reporting): the file, and the start and length of its text. */
  registrationOrigin?: SourceOrigin;

  /** Where the `token` property of an object literal registration sits. Absent when the registration has none. */
  tokenPropertyOrigin?: SourceOrigin;

  /** How this service was registered. */
  type: RegistrationType;

  /** Lifecycle of the service instance. */
  lifecycle: 'singleton' | 'transient';

  /** True if the token is an interface (requires string literal key). */
  isInterfaceToken?: boolean;

  /** `Repo<O>`: an interface token written with type arguments, which its id does not say. Read by {@link tokenLabel}. */
  typeLabel?: string;

  /** `typeLabel` names one member of a union (`Repo<O> | Closable`): a message says it, a graph draws no label. */
  unionTypeLabel?: true;

  /** True if the token is a value token for primitives. */
  isValueToken?: boolean;

  /** The raw source text of the factory function (for code generation). */
  factorySource?: string;

  /**
   * The provider is an arrow or a function expression with no parameter and no `arguments`.
   * The generator calls it with no lease. Absent on a hand-built graph and on every other provider.
   */
  factoryParameterless?: true;

  /** Where `factorySource` was read: file, start and length of the provider expression. Plain data. */
  factoryOrigin?: SourceOrigin;

  /** Changes to apply inside `factoryOrigin` when the factory is copied. `factorySource` stays the original text. */
  factoryRewrites?: readonly SourceRewrite[];

  /**
   * The names the factory text reads that its own file binds (an import, an exported top-level class).
   * Where the factory is copied into another file, the generator imports their module and rewrites each read.
   * A name its file does not export has no entry: it is in `factoryUnbound`.
   */
  factoryBindings?: readonly CopiedBinding[];

  /** What the factory text reads that no other file can import. Absent: a copy of the text reads everything it needs. */
  factoryUnbound?: UnboundReads;

  /** The registration of the extended partial this one comes from. Absent on a registration of the container itself. */
  partialRead?: PartialRead;

  /**
   * Only an `alias` registration has one. Its `lifecycle` is a filler nobody reads: an alias is a singleton of nothing,
   * the lifecycle and the owner are the target's.
   */
  aliasTarget?: AliasTarget;

  /** The raw source text of the value expression (for 'value' type). */
  valueSource?: string;

  /** Where `valueSource` was read: file, start and length of the useValue expression. Plain data. */
  valueOrigin?: SourceOrigin;

  /** Changes to apply inside `valueOrigin` when the value is copied. `valueSource` stays the original text. */
  valueRewrites?: readonly SourceRewrite[];

  /**
   * Expression that reads a useValue capture.
   * A direct value names a const emitted once before the class.
   * A partial value reads the `extends` expression the consumer wrote (`P.part`, `p`, `part`), then `.injections[i].useValue`.
   */
  valueCapture?: string;

  /**
   * True when `valueCapture` is an expression read where the container is built (a partial's
   * `P.part.injections[i].useValue`), not the name of a const hoisted before the class.
   * Absent: `valueCapture` names a hoisted const. The generator never guesses it from the text.
   */
  valueCaptureRead?: boolean;

  /** True if this injection is scoped to the local container. */
  isScoped?: boolean;

  /** True if the factory function is async (requires initialize() before resolve()). */
  isAsync?: boolean;

  /** True if the implementation class has dispose(): void, or `[Symbol.dispose]()` when `symbolDisposer` is set */
  isDisposable?: boolean;

  /** True if the implementation class has dispose(): Promise<void>, or `[Symbol.asyncDispose]()` when `symbolDisposer` is set */
  isAsyncDisposable?: boolean;

  /**
   * True if the disposer is a method keyed by `Symbol.dispose` (`isDisposable`) or `Symbol.asyncDispose`
   * (`isAsyncDisposable`) and not one named `dispose`: the generated code finds it at run time. The key is the
   * checker's symbol of the lib, never the text of a name.
   */
  symbolDisposer?: boolean;

  /**
   * Local identifier name for the implementation symbol when it is a default export.
   * E.g. for `import Auth from './AuthService'` where `export default class AuthService {}`,
   * this is `"Auth"` — the name actually in scope in the container file.
   * Needed because resolveSymbol() follows the alias chain to the `"default"` export symbol,
   * losing the local binding name that must appear in generated `new <name>()` expressions.
   */
  implementationLocalName?: string;

  /**
   * Local identifier name for the token symbol when it is a default export.
   * Same rationale as implementationLocalName — needed for correct `this.resolve(token)` generation.
   */
  tokenLocalName?: string;

  /**
   * The identifier the registration's own file uses for the provider class, when the provider is
   * written as a plain identifier (`provider: Renamed`, `{ token: Renamed }`). It is the local binding of
   * an import, so it can differ from the class name (`import { Logger as Renamed }`).
   */
  implementationBinding?: string;

  /** Same as `implementationBinding`, for a class token. */
  tokenBinding?: string;

  /**
   * The type an interface token stands for (`useInterface<ILogger>()`), when it is a plain named type
   * the output can name. Absent: the token is a class, or its type is anonymous, generic or not nameable.
   */
  tokenType?: TypeReference;

  /** Stable id of this registration, distinct from the token id. */
  registrationId?: string;

  /** `owned` in the declaring container, `borrowed` when supplied by a parent. */
  ownership?: 'owned' | 'borrowed';

  /** Constructor edges for this registration, one per kept parameter position. */
  dependencyEdges?: DependencyEdge[];

  /** Container key that captured a `useValue`, when this registration is a value. */
  capturedInContainerId?: string;

  /** Declared factory resolutions. Absent when this registration is not a factory. */
  factoryDependencies?: FactoryDependency[];

  /** Compatible mode: the factory has no dependencies list, so its subgraph cannot be shaken. */
  opaque?: boolean;

  /**
   * Position of a scope input in the list `scopeInputs` declares. Only a scope input has one: it is a `value`
   * registration with no expression, borrowed, whose value the scope was given by `createScope({ values })`.
   */
  inputSlot?: number;
}

/** One scope input of a builder: its token, its position in `scopeInputs` and the expression that names it. */
export interface ScopeInput {
  tokenId: TokenId;
  /** Index in the declared list. A scope stores its value under this number. */
  slot: number;
}

/** One entry of a factory `dependencies` list. `containerId` is `containerKeyFor` of the config. */
export interface FactoryDependency {
  tokenId: TokenId;
  all: boolean;
  source: string;
  containerId: string;
  /** As {@link ServiceDefinition.typeLabel}, read from this entry. */
  typeLabel?: string;
}

/** `strict` requires a dependencies list. `compatible` keeps a historical factory and marks it opaque. */
export type ValidationMode = 'strict' | 'compatible';

/** One constructor parameter demand. `paramIndex` is the source position. */
export interface DependencyEdge {
  tokenId: TokenId;
  paramIndex: number;
  /** The constructor parameter name, for a message that names it. Absent on an edge that is not a source parameter. */
  paramName?: string;
  optional: boolean;
  multi: boolean;
  origin: 'declared' | 'inherited';
  /** As {@link ServiceDefinition.typeLabel}, read from the annotation of the parameter. */
  typeLabel?: string;
}

/** A parent registration borrowed by a child container. `containerId` holds the parent containerKey. */
export interface BorrowedRegistration {
  registrationId: string;
  tokenId: TokenId;
  containerId: string;
}

// ============================================================================
// CONFIG GRAPH TYPES (for modular validation)
// ============================================================================

/**
 * Type of container configuration.
 */
export type ConfigType = 'builder' | 'partial';

/** A partial named in `extends`: its configuration identity and the expression the consumer wrote. */
export interface ExtendsLink {
  key: string;
  binding: string;
  /** Position of the partial in the `extends` list. */
  index: number;
}

// ============================================================================
// INHERITED TOKEN TYPES
// ============================================================================

/**
 * A token inherited from parent or extends.
 */
export interface InheritedToken {
  /** Token ID */
  tokenId: TokenId;

  /** Source of inheritance */
  source: TokenSource;

  /** Token text for error messages */
  tokenText: string;
}

/**
 * Source of an inherited token.
 */
export interface TokenSource {
  /** Source config name */
  name: string;

  /** Type of source */
  type: 'parent' | 'extends';

  /** Full chain for deep inheritance */
  chain?: string[];
}

// ============================================================================
// DEPENDENCY GRAPH (legacy, for code generation)
// ============================================================================

/**
 * A node in the dependency graph representing a service and its dependencies.
 */
export interface DependencyNode {
  /** The service definition. */
  service: ServiceDefinition;

  /** Token IDs of dependencies required by this service's constructor. */
  dependencies: TokenId[];

  /**
   * Subset of `dependencies` that are optional — the constructor parameter is
   * marked `?` or typed `T | undefined`. These are exempt from the
   * missing-dependency validators (build and LSP) when unregistered anywhere,
   * and codegen resolves them to `undefined` instead of failing the build.
   */
  optionalDependencies?: Set<TokenId>;
}

/** The other spelling of a token: see {@link DependencyGraph.otherSpellings}. */
export interface OtherSpelling {
  /** The class a token registered by its interface key also answers. */
  classToken?: ClassReference;
  /** `classToken` is declared after the container, in its file: the output reads it only when a token misses. */
  late?: true;
}

/**
 * Complete dependency graph for a container configuration.
 */
export interface DependencyGraph<E = AnalysisError> {
  /** Unique container ID (from 'name' field or generated hash) */
  containerId: string;

  /**
   * Identity of this config: hash of the project-relative POSIX path, the
   * call position and the config text. Never the container name.
   */
  containerKey?: string;

  /** Parent registrations borrowed by this container. `containerId` is the parent containerKey. */
  borrowedRegistrations?: BorrowedRegistration[];

  /** All service nodes indexed by their token ID. */
  nodes: Map<TokenId, DependencyNode>;

  /** Root services that are explicitly requested or exported. */
  roots: TokenId[];

  /** Absent means open. ADR006 line 9. Distinct from `roots`, which stays []. */
  optimizationMode?: 'open' | 'closed';

  /** Simple tokens a closed container exports through resolve. */
  publicRoots?: TokenId[];

  /** Multi tokens a closed container exports through resolveAll. */
  publicMultiRoots?: TokenId[];

  /** Tokens constructed once from initialize, without becoming public. */
  eagerRoots?: TokenId[];

  /** Literal `runtime.profile`. Absent means full. ADR007 "Profils de génération". */
  runtimeProfile?: 'full' | 'minimal';

  /** Literal `initialization.concurrency`: how many initialization steps run at once. Absent means 1, the sequential order. */
  initializationConcurrency?: number;

  /**
   * The scope inputs of the container, in declared order. Each one is also a node of `nodes`: a borrowed singleton `value` with an `inputSlot`.
   * Absent: the container has no input and `createScope()` takes no argument.
   */
  scopeInputs?: ScopeInput[];

  /** One reason per registration id. ADR006 line 24. */
  retention?: Map<string, RetentionReason>;

  /** Optional container name for debugging. */
  containerName?: string;

  /** The exported variable name used for the container (e.g., 'appContainer'). */
  exportedVariableName?: string;

  /** Export modifier for the container variable: 'export', 'export default', 'none', or undefined (defaults to 'export'). */
  variableExportModifier?: 'export' | 'export default' | 'none';

  /** Start position of the variable statement containing defineBuilderConfig (where to insert generated code). */
  variableStatementStart?: number;

  /** Start position of the defineBuilderConfig expression in the source file. */
  defineBuilderConfigStart?: number;

  /**
   * `defineBuilderConfigStart` with every CRLF counted as one character: what the identity of the container names its
   * declaration by, equal for a file with LF and the same file with CRLF.
   */
  defineBuilderConfigIdentityOffset?: number;

  /** End position of the defineBuilderConfig expression in the source file. */
  defineBuilderConfigEnd?: number;

  /** Legacy container variable names to delegate to. */
  legacyContainers?: string[];

  /**
   * Tokens the partials folded into this container declare with `expects`, in fold order, without
   * duplicates. The host has to provide them. Nothing generates code from it.
   */
  expectedExternalTokens?: Set<TokenId>;

  /** Tokens provided by the parent container (used for validation). */
  parentProvidedTokens?: Set<TokenId>;

  /**
   * Subset of `parentProvidedTokens` that codegen can safely delegate to at
   * runtime via a string-keyed `this.resolve(tokenId)` call: the interface and
   * value tokens of a NeoSyringe parent, which its generated `resolveLocal()`
   * compares as strings. A `declareContainerTokens` entry is never one: the old
   * container knows no string key.
   *
   * Bare class-based tokens registered in a parent (e.g. `{ token: SomeClass }`)
   * are deliberately excluded — the parent's own `resolveLocal()` compares by
   * class identity, not by string, and codegen has no access to the parent's
   * class reference from the child's call site. Generating a string-keyed
   * `resolve()` call for those would silently never match, which is why they
   * are tracked separately instead of being lumped into `parentProvidedTokens`.
   */
  parentResolvableTokens?: Set<TokenId>;

  /**
   * For parent-provided tokens that are bare class registrations (not interface
   * tokens, so absent from `parentResolvableTokens`), and for the classes a
   * `declareContainerTokens` entry names, the class needed to
   * reference it from the child's generated code (passed to
   * Generator's import-resolution so the child can emit
   * `this.resolve(TheClass)` instead of failing to wire it). Populated only
   * when a class could actually be captured for the registration.
   */
  parentClassTokens?: Map<TokenId, ClassReference>;

  /**
   * True when the `useContainer` parent (transitively) has async factories of
   * its own, i.e. its generated container has an `initialize()` method that
   * must run before any of its services can be resolved. Lets a child with no
   * async factories of its own still generate an `initialize()` that cascades
   * into `this.legacy`, rather than silently leaving the caller to discover
   * and sequence the parent's initialization manually.
   */
  parentHasAsyncInitialize?: boolean;

  /** Analysis errors collected during extraction (duplicates, type mismatches, etc.). */
  errors?: E[];

  /** Multi-registration nodes (token -> ordered list of nodes) */
  multiNodes?: Map<TokenId, DependencyNode[]>;

  /**
   * The tokens of this container, and of its parents, that the program also writes in the other spelling: a class registered
   * by one of `Foo` and `useInterface<Foo>()` and named by the other. `classToken` is the class a token registered by its
   * interface key also answers; without it, the token is registered by its class and also answers its interface key.
   */
  otherSpellings?: Map<TokenId, OtherSpelling>;

  /** Absolute path of the source file this graph was extracted from. */
  sourceFileName?: string;
}

// ============================================================================
// ERROR TYPES
// ============================================================================

/**
 * Type of analysis error.
 */
export type AnalysisErrorType = 'duplicate' | 'type-mismatch' | 'cycle' | 'missing' | 'unsupported';

/**
 * Context for error messages.
 */
export interface ErrorContext {
  /** Token text */
  tokenText?: string;

  /** Conflict source name */
  conflictSource?: string;

  /** Dependency chain (for cycles) */
  chain?: string[];

  /** The constructor parameter nothing provides, and the class a `useProperty` can name for it. */
  paramName?: string;
  className?: string;
  /** The registration that lacks `multi: true` is a `useValue`, which takes none: the fix is another registration. */
  useValue?: true;
  /** The token as it is written, `Repo<O>`, when its id does not say it: what the fix names. */
  tokenLabel?: string;

  /**
   * Which cause of the error's code this is, set where the analyzer knows it. The fix hint reads it: it is never
   * read back from the message.
   */
  reason?: DiagnosticReason;
}

/**
 * Causes of a diagnostic code that need their own fix. A cause without a reason keeps the hint of its code.
 * - `NEO_CONFIG_UNSUPPORTED`: `value-owned`, `open-mode-roots`, `unsupported-mode`, `eager-alias`,
 *   `partial-scope-inputs`, `partial-initialization`, `inline-shape`, `static-option`, `container-shape`, `undeclared-name`
 *   (a provider that nothing declares here, or one its module does not export).
 * - `NEO_DUPLICATE_PROVIDER`: `parent-override` (a token the parent container already registers), `container-name` (two
 *   containers of one file with the same `name`).
 * - `NEO_UNKNOWN_CONTAINER`: `unknown-receiver`, `dynamic-list` (a `resolveMany` list that is not a literal).
 * - `NEO_TOKEN_UNSUPPORTED`: `interface-token-unfollowed` (an interface token the build cannot follow to its
 *   `useInterface<T>()` call, at the token expression), `unresolved-import` (an import a registration needs that names no module,
 *   at its specifier; also a `useInterface<T>()` or `useProperty` call of any file over such an import or over a name its module
 *   does not export), `undeclared-name` (the token of a registration, or the token of a `resolve` or `override` call, is a name
 *   nothing declares here, or one its module does not export: at the registration or the call), `declared-entry` (a consumer of a `declareContainerTokens` entry that is no class generated code
 *   can import), `unnamed-type` (a mapped, inferred or function type, or an intersection: no declaration names it),
 *   `type-only-class` (a class a registration or a `resolve` or `override` call names by a name imported as a type only),
 *   `type-only-name` (a `resolve` or `override` call, or a `const` a provider holds, names an interface or a type written as a
 *   value). The other reasons are in the message.
 * - `NEO_MISSING_PROVIDER` and `NEO_TOKEN_UNSUPPORTED` of a constructor parameter: `primitive`, `object-literal`, and for a
 *   missing array of a class or an interface `array`.
 * - `NEO_MISSING_PROVIDER`: `type-arguments` (a class with type arguments, `Repo<User>`, where only the class `Repo` is registered),
 *   `other-spelling` (a class with type parameters registered by `useInterface<Box>()` and written `Box`, which the container
 *   cannot name; also `NEO_UNDECLARED_FACTORY_DEP` for a factory context call that writes it, and `NEO_DUPLICATE_PROVIDER`
 *   when both spellings register the class).
 * - `NEO_TOKEN_BOUNDARY_UNSUPPORTED`: `workspace-link`, `contract-version`. The other reasons keep the fix of the code.
 * - `type-mismatch`, a type with no `NEO_*` code: `provider-type` (a provider that is not assignable to the type of its token).
 * - `NEO_UNDECLARED_FACTORY_DEP`: `undeclared-token` (a literal call on the factory context for a token outside
 *   `dependencies`), `captured-container` (a call on another container the factory captured,
 *   declared in its file or imported).
 * - `NEO_MULTI_REQUIRES_RESOLVE_ALL`: `multi-only-parameter` (a required constructor parameter of a token that only has
 *   `multi: true` registrations). A cause without a reason is an alias of a multi token or a `resolve()` of one.
 *   A list read of a token never registered with `multi: true`: `single-registration`, `single-root` (a closed
 *   container), `single-only` (an alias or a scope input), `single-parent-list` (a closed container reads its parent),
 *   and at a factory `single-dependency`, `single-root-dependency`, `single-only-dependency`.
 * - `NEO_DUPLICATE_PROVIDER` of a token registered with and without `multi: true`: `mixed-multi`, and
 *   `mixed-multi-alias` when the registration without it is an alias.
 */
export type DiagnosticReason =
  | 'value-owned'
  | 'unresolved-import'
  | 'undeclared-name'
  | 'container-name'
  | 'open-mode-roots'
  | 'unsupported-mode'
  | 'eager-alias'
  | 'partial-scope-inputs'
  | 'partial-initialization'
  | 'parent-override'
  | 'unknown-receiver'
  | 'dynamic-list'
  | 'inline-shape'
  | 'static-option'
  | 'container-shape'
  | 'undeclared-token'
  | 'captured-container'
  | 'multi-only-parameter'
  | 'single-registration'
  | 'single-root'
  | 'single-only'
  | 'single-parent-list'
  | 'single-dependency'
  | 'single-root-dependency'
  | 'single-only-dependency'
  | 'mixed-multi'
  | 'mixed-multi-alias'
  | 'interface-token-unfollowed'
  | 'declared-entry'
  | 'primitive'
  | 'array'
  | 'object-literal'
  | 'type-arguments'
  | 'provider-type'
  | 'unnamed-type'
  | 'type-only-class'
  | 'type-only-name'
  | 'other-spelling'
  | 'workspace-link'
  | 'contract-version';

/** Machine-readable diagnostic codes this analyzer emits. */
export type DiagnosticCode =
  | 'NEO_CONFIG_UNSUPPORTED'
  | 'NEO_FACTORY_DEPENDENCIES_REQUIRED'
  | 'NEO_DUPLICATE_PROVIDER'
  | 'NEO_MISSING_PROVIDER'
  | 'NEO_UNKNOWN_CONTAINER'
  | 'NEO_MULTI_REQUIRES_RESOLVE_ALL'
  | 'NEO_CYCLE'
  | 'NEO_UNDECLARED_FACTORY_DEP'
  | 'NEO_FACTORY_CONTEXT_EXPIRED'
  | 'NEO_FACTORY_RETURNED_PROMISE'
  | 'NEO_ASYNC_TRANSIENT'
  | 'NEO_TOKEN_BOUNDARY_UNSUPPORTED'
  | 'NEO_TOKEN_UNSUPPORTED'
  | 'NEO_TOKEN_COLLISION'
  | 'NEO_ROOT_NOT_EXPORTED'
  | 'NEO_CLOSED_REQUIRES_STRICT'
  | 'NEO_DISPOSABLE_TRANSIENT_CAPTURED';

/**
 * Why one registration stays or goes.
 * T19 reads `kind` and `token`. ADR006 lines 24 and 29-31.
 * Rank when several apply: root, eager, multi-contribution-of, dependency-of, parent-boundary, unreachable.
 */
export type RetentionReason =
  | { kind: 'root' }
  | { kind: 'eager' }
  | { kind: 'dependency-of'; token: TokenId }
  | { kind: 'multi-contribution-of'; token: TokenId }
  | { kind: 'parent-boundary' }
  | { kind: 'unreachable' };

/**
 * An error detected during dependency graph analysis. Plain data: it round-trips through JSON, and it holds no compiler
 * object. The analyzer builds `LocatedError` and the snapshot hands out this form.
 */
export interface AnalysisError {
  /** Type of error. */
  type: AnalysisErrorType;

  /** Stable diagnostic code. Messages may change; codes do not. */
  code?: DiagnosticCode;

  /** `warning` in compatible mode. Absent means an error. */
  severity?: 'error' | 'warning';

  /** Error message. */
  message: string;

  /** Where the error sits: the file, and the start and length of its text. */
  origin: SourceOrigin;

  /** The 0-based line of the start of the error. */
  line: number;

  /** The 0-based character of the start of the error, in its line. */
  character: number;

  /** Additional context for the message. */
  context?: ErrorContext;

  /** `containerKey` of the container the resolve call was checked against. */
  containerId?: string;

  /**
   * On `unresolved-import` in a tsconfig project: the first registration that needs the import. Also on a duplicate that
   * comes from a partial of another file: the registration that brings it. Also on a captured transient whose singleton a
   * partial writes: the element of `extends` that brings it. The editor shows the error there when its cause is in another
   * file.
   */
  neededBy?: SourceOrigin;
}
