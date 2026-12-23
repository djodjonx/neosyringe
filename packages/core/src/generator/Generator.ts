import { dirname } from 'node:path';
import { moduleSpecifier } from './moduleSpecifier';
import { ClassReference, DependencyGraph, DependencyNode, SourceRewrite, TokenId, TypeReference } from '../model/graph';
import { DuplicateRegistrationError, TypeMismatchError } from '../model/registrationErrors';
import { topologicalSort } from './TopologicalSorter';
import { generateFactories, generateMultiFactories, readsParentConstructorArg, resolveTokenKey } from './FactoryEmitter';
import type { EmitContext, GetImport } from './emitContext';
import { generateAliasMembers, generateResolveCases, transientTokenTest, generateResolveAllMethod, generateMultiResolveGuard, buildAsyncResolveGuard, containerHasParent, ctorArgReadMethod, legacyParentInterface, manyEntryGuard, parentOpenCheck, resolveListenerOverload, singleOverload, isBorrowedInstance, afterStore } from './ResolveEmitter';
import { emitManyAliases, emitOverrideAliases, emitResolveMany, type ManyNames } from './manyEmitter';
import { hasAsyncFactories, generateInitializeMethod, initSchedulerMember, initializationJobs, generateSyncInitializeMethod, generateEagerSyncInitialize, generateScopeMethod, touchClosedMethod, assertParentsMethod, syncNeoFailMethod, disposerMember, asyncDisposalTypes, asyncDisposalBase, pureInstalledNew, installedCacheField } from './LifecycleEmitter';
import { generateDestroyMethod, generateOverrideMethods, needsDisposer } from './disposalEmitter';
import { exportedRootIds } from '../model/exportedRoots';
import { emitOptimizedContainer } from './DirectEmitter';
import { DISPATCH_LINEAR_MAX, FILL_CHUNK_MAX } from './dispatchEmitter';
import { boundGuard, boundInitializeGuard, hasScopeInputs, inputConstructor, inputMembers } from './inputEmitter';
import { linkedFactoryLeaseHelpers } from './factoryLeaseEmitter';
import { formatTokenText, isFactoryHelper, type ModuleHelpers } from './moduleHelpers';
import { inlineRefs, type HelperRefs } from './helperRefs';
import { controllerTypeName, hasFactory, idleSignalMember, needsSignal, signalMembers, signalTypeName, signalTypes } from './signalEmitter';
import { observationMembers, observationTypes, type ObservationInput } from './observationEmitter';
import { providerTypesOf, type GetProviderTypes } from './providerTypes';
import { isGeneratedLocal } from './generatedLocals';
import { READABLE_NAMES, shortNames, type MemberNames } from './memberNames';
import {
  NamePool,
  realm,
  withRealm,
  concat,
  copyFromSnapshot,
  fragment,
  render,
  snapshotOfFiles,
  type CopyMapping,
  type Fragment,
  type Piece,
  type Snapshot,
  type UserCopy,
} from './fragments';
import {
  artifactDescriptor,
  hashArtifactDescriptor,
  resolveArtifactIdentity,
  type CollisionRegistry,
} from '../model/artifactIdentity';

/**
 * The classes a registration names under a local name that is not the name they export: a default export, keyed by the
 * identity of the class. InjectionParser captures the local name (e.g. "Auth" from `import Auth from './AuthService'`)
 * before resolveSymbol() follows the alias chain and loses it.
 */
function indexDefaultExports(retained: DependencyGraph): Map<string, ClassReference> {
  const defaultExports = new Map<string, ClassReference>();
  const indexLocalNames = (node: DependencyNode) => {
    const { implementationClass, implementationLocalName, tokenClass, tokenLocalName } = node.service;
    if (implementationClass && implementationLocalName) defaultExports.set(implementationClass.id, implementationClass);
    if (tokenClass && tokenLocalName) defaultExports.set(tokenClass.id, tokenClass);
  };
  for (const node of retained.nodes.values()) indexLocalNames(node);
  if (retained.multiNodes) {
    for (const nodes of retained.multiNodes.values()) nodes.forEach(indexLocalNames);
  }
  return defaultExports;
}

/** What the registrations of the container's own file bind, and the classes that file does not bind. */
function bindingsOf(
  retained: DependencyGraph,
  containerFile: string | undefined,
): { bindingById: Map<string, string>; unboundIds: Set<string> } {
  // The container's own file, and what it binds. The generated code is written into this file, so a bare
  // identifier is right only for a name this file owns: the local binding the registration wrote
  // (`import { Logger as Renamed }` is `Renamed`, never `Logger`). A class that a partial of another file
  // registers, or that a registration reaches through a namespace import (`deps.Logger`), has no binding
  // here: the output imports its file and reads the export from the namespace.
  const bindingById = new Map<string, string>();
  const unboundIds = new Set<string>();
  const indexBindings = (node: DependencyNode) => {
    const { implementationClass, implementationBinding, tokenClass, tokenBinding } = node.service;
    const registeredIn = normalizeFile(node.service.registrationOrigin?.file);
    // A hand-built graph has no origin to read: its names are taken as written.
    const readable = registeredIn !== undefined;
    const here = !readable || containerFile === undefined || registeredIn === containerFile;
    const note = (reference: ClassReference | undefined, binding: string | undefined) => {
      if (!reference) return;
      if (here && binding !== undefined) {
        if (!bindingById.has(reference.id)) bindingById.set(reference.id, binding);
      } else if (readable) {
        unboundIds.add(reference.id);
      }
    };
    note(implementationClass, implementationBinding);
    note(tokenClass, tokenBinding);
  };
  for (const node of retained.nodes.values()) indexBindings(node);
  if (retained.multiNodes) {
    for (const nodes of retained.multiNodes.values()) nodes.forEach(indexBindings);
  }
  return { bindingById, unboundIds };
}

/** The types a hoisted useValue constant is declared under, keyed by its capture. */
function hoistedTypes(sourceGraph: DependencyGraph, providerTypes: GetProviderTypes): Map<string, string> {
  // A hoisted useValue constant carries the type its registration is declared under: the user's own
  // `Injection` typed the expression with it, and a bare `const` would widen its literals. Resolved here,
  // before the import lines are written, because naming a type may add an `import type`.
  const hoistTypes = new Map<string, string>();
  visitServices(sourceGraph, (node) => {
    const capture = node.service.valueCapture;
    if (!capture || node.service.valueCaptureRead) return;
    // A pruned value is evaluated once for its effect (ADR006): nothing reads it, so its type is not named, and no `import type` is written for it.
    if (isUnreachable(sourceGraph, node)) return;
    const type = providerTypes(node).creator;
    if (type !== undefined) hoistTypes.set(capture, type);
  });
  return hoistTypes;
}

/**
 * Returns a usable identifier name for a class in the context of direct symbol names
 * (useDirectSymbolNames = true, i.e. the build plugin path where generated code is inlined).
 *
 * When a class is imported as a default export (`import Auth from './AuthService'`), TypeScript
 * resolves the symbol to the `"default"` export symbol: a reserved word that cannot appear
 * as an identifier in `new default(...)`. The name to emit is then the name written at the declaration
 * (`AuthService`), which the analysis recorded in `declaredName`. A default export with no such name keeps `default`.
 *
 * @example
 * // export default class AuthService {}
 * // import Auth from './AuthService'
 * // reference.name === 'default', reference.declaredName === 'AuthService'
 * nameOf(reference) // → 'AuthService'
 */
function nameOf(reference: ClassReference): string {
  if (reference.name !== 'default') return reference.name;
  return reference.declaredName ?? reference.name;
}

/** Where an error that was never stamped sits: nowhere. The position of an analysed graph always holds an origin. */
const NO_ORIGIN = { file: '', start: 0, length: 0 };

/** A file name as one spelling, so two names of one file compare equal. `undefined` stays `undefined`. */
function normalizeFile(fileName: string | undefined): string | undefined {
  return fileName?.replace(/\\/g, '/');
}

/**
 * One `import type { <exportName> as <alias> } from '<file>'` the output asks for, or, with no `exportName`,
 * `import type * as <alias> from '<file>'`. Erased: the output gains no runtime dependency.
 */
interface TypeImport {
  file: string;
  exportName?: string;
  alias: string;
}

/** What the two emitters read of one build. The graph as emitted, its order and its names are in `context`. */
interface BodyState {
  sourceGraph: DependencyGraph;
  imports: Map<string, string>;
  typeImports: Map<string, TypeImport>;
  hoistTypes: Map<string, string>;
  context: EmitContext;
  eagerLines: string[];
  copy: UserCopy;
}

/** The members of the reference class, each made before the class text so that the imports they register keep their order. */
interface ReferenceParts {
  importLines: string[];
  captureLines: Piece[];
  factories: ReturnType<typeof generateFactories>;
  multiFactories: ReturnType<typeof generateMultiFactories>;
  factoryHelpers: ReturnType<typeof linkedFactoryLeaseHelpers>;
  resolveCases: string[];
  stateFields: string;
  eagerField: string;
  rootFields: string;
  assertRootMethod: string;
  runtimeHelpersText: string;
  initializeMethod: string;
  createScopeMethod: string;
  overrideMethods: string;
  destroyMethod: string;
  resolveAllMethod: string;
  resolveMethod: string;
  ctorArg: string;
  aliases: ReturnType<typeof generateAliasMembers>;
}

/** What the identity of an artifact reads: the registry, a test hash, and the root the analysis of the graph used. */
export interface IdentityOptions {
  collisions?: CollisionRegistry;
  hash?: (descriptor: string) => string;
  /** Absent for a caller with no root: the identity is then unrooted. */
  root?: string;
}

/**
 * The options of a {@link Generator}, each by name. Every field is optional: a generator built with `{}` writes the text
 * the optimized emitter writes for a build of its own file, with the debug data in.
 */
export interface GeneratorOptions {
  /**
   * When true, symbol names are referenced directly (e.g. `MyService`) instead of via namespace imports (`Import_0.MyService`).
   * Use true when the generated code is inlined inside the same file as the original definitions (unplugin transform); use false
   * (default) when the generated code is written to a separate output file that needs explicit imports.
   */
  directSymbolNames?: boolean;
  /**
   * Directory where the generated file will be written. Used to compute relative import paths when `directSymbolNames` is
   * false. Defaults to `process.cwd()` when not provided.
   */
  outputDir?: string;
  /**
   * Whether to embed the `_graph`/`_dependencyGraph` debug data (token ids and dependency edges) in the generated source at
   * all. This is a true build-time decision: when false, the literal data is never written into the output, so there is
   * nothing for a bundler's dead-code elimination to depend on, which is what matters for the plain `tsc`/ts-patch path. The
   * getters still exist either way (returning `[]` when disabled), so `container._graph` is never `undefined`. Default true.
   */
  debugHelpers?: boolean;
  /**
   * When true, the generated override() / clearOverrides() perform a real reconfigure. When false they reject
   * NEO_TEST_API_DISABLED. The choice is fixed here so the emitted source never reads `process`. Default false.
   */
  testOverrides?: boolean;
  /**
   * Which container emitter to use. `reference` is the generic resolver, kept as the witness; `optimized` emits one direct
   * accessor per registration (DirectEmitter). Absent: `optimized`, for every profile and mode.
   */
  emitter?: 'reference' | 'optimized';
  /** The registry of the build, a hash a test uses to force two descriptors onto one key, and the root the analysis used. */
  identity?: IdentityOptions;
  /**
   * Where the output comes from. `names` is the pool of the source file this output is written into: pass the same pool to
   * every Generator of one file so their bindings never collide with each other or with a name the file declares. Absent: a
   * private pool, which is right when the output has a file of its own. `snapshot` is the text user expressions are copied
   * from. Absent: the files the graph was read from. `shared` is the registry of the helpers every container of the file
   * calls (see `ModuleHelpers`): the caller writes its block once in the module. Absent: this output carries its own helpers.
   */
  provenance?: {
    snapshot?: Snapshot;
    names?: NamePool;
    shared?: ModuleHelpers;
  };
  /**
   * Internal. `linearMax` is the number of rows up to which a dispatch table of the optimized emitter is the linear
   * `if (token === key)` cases and not the shared table: `0` forces the table, `Infinity` forces the cases. Absent:
   * `DISPATCH_LINEAR_MAX`. The reference emitter has no table and ignores it.
   */
  dispatch?: { linearMax?: number };
  /**
   * Optional production observation (topic 22). `true` writes `observe()` and `stateSnapshot()` into the container and
   * observes its constructs, initialize steps and disposals. Absent or false: none of it is written, and the output is the
   * output of a build that never heard of the option.
   */
  observation?: boolean;
}

/**
 * Generates TypeScript code for the dependency injection container.
 *
 * Takes a validated dependency graph and produces:
 * - Import statements for all dependencies
 * - Factory functions for each service
 * - A NeoContainer class with resolve logic
 *
 * The actual emission logic is split into focused modules:
 * - {@link generateFactories} / {@link generateMultiFactories} (FactoryEmitter)
 * - {@link generateResolveCases} / {@link generateResolveAllMethod} (ResolveEmitter)
 * - {@link generateInitializeMethod} / {@link generateDestroyMethod} (LifecycleEmitter)
 */
export class Generator {
  /** Name of the generated container class — see {@link getGeneratedClassSuffix}. */
  private readonly containerClassName: string;
  /** Name of the generated "not found" error class — see {@link getGeneratedClassSuffix}. */
  private readonly notFoundErrorClassName: string;
  /** Interface that types the `useContainer` parents the class reads. */
  private readonly legacyParentName: string;
  /** Names of the two type aliases `resolveMany` and the factory contexts are written with. */
  private readonly manyNames: ManyNames;
  /** Identity of this container among the artifacts of the build. Keys the names it takes from the pool. */
  private readonly artifactKey: string;
  /** Names of generated top-level bindings. Shared by every Generator of one source file. */
  private readonly names: NamePool;
  /** The helpers of the module this output is written into, when the plugin session shares them. Absent: the class carries its own. */
  private readonly shared: ModuleHelpers | undefined;
  /** What the text of the class calls for the helpers: the names of the module or the members of the class. */
  private readonly helperRefs: HelperRefs;
  /** Set by generate() from the graph that was emitted, so the `new` arguments match that constructor. */
  private emittedParents?: boolean;
  /** The names of the file that a generated local would capture, read through a holder instead (issue #277). */
  private readonly keyRefs = new Set<string>();

  private readonly useDirectSymbolNames: boolean;
  private readonly outputDir: string | undefined;
  private readonly emitDebugHelpers: boolean;
  private readonly testOverrides: boolean;
  private readonly emitter: 'reference' | 'optimized' | undefined;
  private readonly identityOptions: IdentityOptions | undefined;
  private readonly provenance: GeneratorOptions['provenance'];
  private readonly dispatch: GeneratorOptions['dispatch'];
  private readonly observation: boolean;

  /**
   * Creates a new Generator.
   *
   * @param graph - The validated dependency graph to generate code from.
   * @param options - What the generator is told besides the graph, each field by name (see {@link GeneratorOptions}).
   */
  constructor(
    private graph: DependencyGraph,
    options: GeneratorOptions = {},
  ) {
    this.useDirectSymbolNames = options.directSymbolNames ?? false;
    this.outputDir = options.outputDir;
    this.emitDebugHelpers = options.debugHelpers ?? true;
    this.testOverrides = options.testOverrides ?? false;
    this.emitter = options.emitter;
    this.identityOptions = options.identity;
    this.provenance = options.provenance;
    this.dispatch = options.dispatch;
    this.observation = options.observation === true;
    // Check for analysis errors and throw the first one for CLI compatibility
    if (graph.errors && graph.errors.length > 0) {
      const firstError = graph.errors[0];
      const position = { origin: firstError.origin ?? NO_ORIGIN, line: firstError.line ?? 0, character: firstError.character ?? 0 };
      if (firstError.type === 'duplicate') {
        throw new DuplicateRegistrationError(firstError.message, position);
      } else if (firstError.type === 'type-mismatch') {
        throw new TypeMismatchError(firstError.message, position);
      }
    }

    // In useDirectSymbolNames mode (unplugin inline transform), multiple
    // defineBuilderConfig() calls can share the same module scope — e.g. a parent
    // and child container in the same file. Without a per-call-site suffix, every
    // call site would emit an identically-named `class NeoContainer` /
    // `class NeoServiceNotFoundError`, which is a SyntaxError (duplicate lexical
    // declaration) once two of them land in the same scope.
    //
    // In separate-output-file mode (useDirectSymbolNames=false), each container
    // already lives alone in its own generated file, so no suffix is needed —
    // keep names stable there for backward compatibility. The identity is still
    // registered, so two containers that collapse to one key fail in either mode.
    const artifactKey = this.getGeneratedClassSuffix();
    this.artifactKey = artifactKey;
    this.names = this.provenance?.names ?? new NamePool([]);
    const suffix = this.useDirectSymbolNames ? `_${artifactKey}` : '';
    this.containerClassName = this.names.forKey(`class:${artifactKey}`, `NeoContainer${suffix}`);
    this.notFoundErrorClassName = this.names.forKey(`error:${artifactKey}`, `NeoServiceNotFoundError${suffix}`);
    this.legacyParentName = this.names.forKey(`legacy:${artifactKey}`, `NeoLegacyParent${suffix}`);
    this.shared = this.provenance?.shared;
    this.helperRefs = this.shared === undefined ? inlineRefs(this.containerClassName) : this.shared.refs();
    this.manyNames = {
      token: this.names.forKey(`many-token:${artifactKey}`, `__NeoToken${suffix}`),
      values: this.names.forKey(`many-values:${artifactKey}`, `__NeoValues${suffix}`),
      overrideEntry: this.names.forKey(`many-override-entry:${artifactKey}`, `__NeoOverrideEntry${suffix}`),
      overrideInvalid: this.names.forKey(`many-override-invalid:${artifactKey}`, `__NeoOverrideInvalid${suffix}`),
      overrideGuard: this.names.forKey(`many-override-guard:${artifactKey}`, `__NeoOverrideGuard${suffix}`),
    };
  }

  /**
   * Artifact id for this container. The class suffix uses it in direct mode.
   * Registration runs in both modes: a second, different descriptor on the same
   * key throws `identity collision`.
   */
  private getGeneratedClassSuffix(): string {
    const identity = resolveArtifactIdentity({
      sourceFileName: this.graph.sourceFileName,
      defineBuilderConfigStart: this.graph.defineBuilderConfigStart,
      defineBuilderConfigIdentityOffset: this.graph.defineBuilderConfigIdentityOffset,
      containerId: this.graph.containerId,
    }, this.identityOptions?.root);
    const descriptor = artifactDescriptor(identity);
    const key = hashArtifactDescriptor(descriptor, this.identityOptions?.hash);
    this.identityOptions?.collisions?.register(key, descriptor);
    return key;
  }

  /** The namespace alias of an import of `filePath`. One per file for this container, kept free of every other name of the source file. */
  private importAlias(filePath: string, preferred: string): string {
    return this.names.forKey(`import:${this.artifactKey}:${filePath}`, preferred);
  }

  /**
   * Import lines for the symbols registered in `imports`. Must run after every emitter
   * has called getImport: that call is what registers an import.
   */
  private renderImportLines(
    imports: Map<string, string>,
    sourceGraph: DependencyGraph,
    typeImports: ReadonlyMap<string, TypeImport>,
  ): string[] {
    const importLines: string[] = [];
    // Base directory for relative import paths:
    // - useDirectSymbolNames=true: relative to the container source file (so the injected
    //   import resolves correctly from the file's perspective)
    // - useDirectSymbolNames=false: relative to the output directory (generated file)
    const base = this.useDirectSymbolNames
      ? (sourceGraph.sourceFileName ? dirname(sourceGraph.sourceFileName) : process.cwd())
      : (this.outputDir ?? process.cwd());
    const specifierFor = (filePath: string): string => {
      let importPath = moduleSpecifier(base, filePath);
      // Strip TS/TSX extensions in inline mode: the user's own import of the same file
      // typically uses no extension (or .js). Using './login.ts' alongside './login'
      // risks two distinct module specifiers which some toolchains won't deduplicate,
      // breaking the identity comparison token === Import_N.default.
      if (this.useDirectSymbolNames) {
        importPath = importPath.replace(/\.(ts|tsx|mts|cts)$/, '');
      }
      return importPath;
    };
    if (imports.size > 0) {
      for (const [filePath, alias] of imports) {
        importLines.push(`import * as ${alias} from '${specifierFor(filePath)}';`);
      }
    }
    // Types the getters name. `import type` is erased: the output gains no runtime dependency.
    for (const { file, exportName, alias } of typeImports.values()) {
      importLines.push(exportName === undefined
        ? `import type * as ${alias} from '${specifierFor(file)}';`
        : `import type { ${exportName} as ${alias} } from '${specifierFor(file)}';`);
    }
    // A pruned provider's module still runs when it has a top-level effect. ADR006 lines 35-38.
    for (const filePath of loadEffectFiles(sourceGraph)) {
      if (imports.has(filePath)) continue;
      importLines.push(`import '${specifierFor(filePath)}';`);
    }

    return importLines;
  }

  /** The optimized emitter is the default of every profile and mode. The reference emitter is asked for by name. */
  private useOptimizedEmitter(): boolean {
    return this.emitter !== 'reference';
  }

  /**
   * Generates the complete container code as a string.
   * @returns TypeScript source code for the generated container.
   */
  public generate(): string {
    return this.generateRendered().code;
  }

  /**
   * The container code, and where each user expression in it was copied from.
   * `copies` lists a range of `code` and the range of the source file it is a copy of, both in
   * UTF-16 units. An expression the plugin rewrote is generated text and has no entry.
   */
  public generateRendered(): { code: string; copies: readonly CopyMapping[] } {
    const snapshot = this.snapshotOfGraph();
    return render(this.build(copyFromSnapshot(snapshot)).parts, snapshot);
  }

  /**
   * The files the user expressions are copied from. The caller gives them (`provenance.snapshot`); a graph has no tree to
   * read them from. Absent: none, every expression is generated text and `copies` stays empty.
   */
  private snapshotOfGraph(): Snapshot {
    return this.provenance?.snapshot ?? snapshotOfFiles(new Map());
  }

  /**
   * Hoisted useValue consts get their name from the pool, so a name the file declares is never
   * taken twice. A name nobody else wants stays as the analysis wrote it.
   */
  private withPooledCaptures(graph: DependencyGraph): DependencyGraph {
    let changed = false;
    const pooled = (node: DependencyNode): DependencyNode => {
      const capture = node.service.valueCapture;
      if (!capture || node.service.valueCaptureRead) return node;
      const name = this.names.forKey(`capture:${this.artifactKey}:${capture}`, capture);
      if (name === capture) return node;
      changed = true;
      return { ...node, service: { ...node.service, valueCapture: name } };
    };
    const nodes = new Map<TokenId, DependencyNode>();
    for (const [tokenId, node] of graph.nodes) nodes.set(tokenId, pooled(node));
    let multiNodes = graph.multiNodes;
    if (graph.multiNodes) {
      multiNodes = new Map();
      for (const [tokenId, list] of graph.multiNodes) multiNodes.set(tokenId, list.map(pooled));
    }
    return changed ? { ...graph, nodes, multiNodes } : graph;
  }

  /**
   * The values every emitter reads, fixed for this container. `minimal` is the profile the text is written for. Optimized: the
   * reconfiguration state is a test-override feature of the full profile, so a full container built without `testOverrides`,
   * and every minimal container, writes none of that text. Reference: no container is minimal, and `override()` is written
   * for every profile when test overrides are on, so the guards follow that flag.
   */
  private emitContext(parts: Pick<EmitContext, 'graph' | 'sorted' | 'getImport' | 'getForeignImport' | 'hasAsync' | 'closed' | 'minimal' | 'parents' | 'members' | 'providerTypes' | 'copy'>): EmitContext {
    return {
      ...parts,
      reconfigurable: this.testOverrides && !parts.minimal,
      testOverrides: this.testOverrides,
      observation: this.observation,
      className: this.containerClassName,
      notFoundErrorClassName: this.notFoundErrorClassName,
      containerId: this.artifactKey,
      manyNames: this.manyNames,
      names: this.names,
      refs: this.helperRefs,
      shared: this.shared,
    };
  }

  private build(copy: UserCopy): Fragment {
    this.keyRefs.clear();
    const body = withRealm(this.names, () => this.buildBody(copy));
    if (this.keyRefs.size === 0) return body;
    return fragment`${this.keyRefsDeclaration()}\n${body}`;
  }

  /**
   * A name the file declares and a generated body also declares as a local (`token`, `instance`, `result`...) cannot be
   * written bare where the body reads it as a token key or a class: the local would be read instead. The body reads it
   * from a holder declared in front of the class, whose getters run in the scope of the file. A name that no local shares,
   * and a pool that does not hold the name, keep the bare name, so nothing changes where nothing collides.
   */
  private referTo(binding: string): string {
    if (!isGeneratedLocal(binding) || !this.names.reserves(binding)) return binding;
    this.keyRefs.add(binding);
    return `${this.keyRefsName()}.${binding}`;
  }

  private keyRefsName(): string {
    return this.names.forKey(`key-refs:${this.artifactKey}`, `__NeoRefs${this.useDirectSymbolNames ? `_${this.artifactKey}` : ''}`);
  }

  private keyRefsDeclaration(): string {
    const getters = [...this.keyRefs].map((name) => `get ${name}() { return ${name}; }`).join(', ');
    return `const ${this.keyRefsName()} = { ${getters} };`;
  }

  private buildBody(copy: UserCopy): Fragment {
    const sourceGraph = this.withPooledCaptures(this.graph);
    const retained = dropUnreachable(sourceGraph);
    const sorted = topologicalSort(retained.nodes);
    const imports = new Map<string, string>(); // filePath -> importAliasPrefix
    const defaultExports = indexDefaultExports(retained);
    this.registerDefaultImports(defaultExports, imports);
    // The container's own file: the generated code is written into it.
    const containerFile = normalizeFile(sourceGraph.sourceFileName);
    const bindings = bindingsOf(retained, containerFile);
    const { getImport, getForeignImport, namespaceOf } = this.importResolvers(imports, defaultExports, bindings, containerFile);

    // A type in another file is named through an `import type`, kept in `typeImports` until the import lines
    // are written (after every emitter ran). `exportName` undefined is the whole module (`import type * as`).
    const typeImports = new Map<string, TypeImport>();
    const typeAliasOf = (file: string, exportName: string | undefined, preferred: string): string => {
      const key = `${file}\0${exportName ?? ''}`;
      let entry = typeImports.get(key);
      if (!entry) {
        const alias = this.names.forKey(`type:${this.artifactKey}:${key}`, `__neo_Type_${preferred}`);
        entry = { file, exportName, alias };
        typeImports.set(key, entry);
      }
      return entry.alias;
    };

    // A factory of another file is copied into this one: the names its text reads are bound there, not here.
    // Each read becomes a member of a namespace import of the module that exports it (inline layout only: a
    // separate output file binds none of the user's names). A name read only in type positions is imported
    // with `import type`, so the copy adds no runtime dependency the user did not write.
    const emitted = this.useDirectSymbolNames
      ? withBindingRewrites(retained, containerFile, namespaceOf, typeAliasOf)
      : retained;
    const parents = containerHasParent(emitted);
    this.emittedParents = parents;

    // The type of each getter. A type the output cannot name has no text: that getter answers `unknown`
    // (providerTypes.ts).
    const nameType = (reference: TypeReference): string | undefined => {
      if (reference.global) return reference.name;
      // Inline, the output is written into the file that declares the type: its own name is in scope.
      if (this.useDirectSymbolNames && normalizeFile(reference.file) === containerFile) return reference.name;
      // A declaration file has no module specifier this output can write.
      if (reference.exportName === undefined || /\.d\.[cm]?ts$/.test(reference.file)) return undefined;
      return typeAliasOf(reference.file, reference.exportName, reference.name);
    };
    const providerTypes: GetProviderTypes = (node) => providerTypesOf(node.service, getImport, nameType);

    const hoistTypes = hoistedTypes(sourceGraph, providerTypes);

    // A container with no async factories of its own still needs initialize()
    // (and the guard below) if its useContainer parent/legacy chain has them —
    // otherwise resolving from this container before the parent is ready would
    // silently succeed for local tokens and only fail deep inside the parent's
    // own resolve(), with no guidance that it's an initialization-order issue.
    const hasAsync = hasAsyncFactories(emitted) || !!emitted.parentHasAsyncInitialize;
    const closed = emitted.optimizationMode === 'closed';
    // Flag off: the optimized emitter writes short names for its per-service members. Flag on, and the reference emitter: today's names.
    const members: MemberNames = this.useOptimizedEmitter() && !this.emitDebugHelpers ? shortNames() : READABLE_NAMES;
    const eagerLines = eagerSyncLines(emitted, getImport, hasAsync, members);
    // Optimized: the reconfiguration state is a test-override feature of the full profile. A full container
    // built without testOverrides, and every minimal container, writes none of that text.
    // Reference: override() is written for every profile when test overrides are on, so the guards follow that flag.
    // The reference emitter writes the real override() and the reconfiguration state for every profile when test overrides are on.
    const minimal = this.useOptimizedEmitter() && emitted.runtimeProfile === 'minimal';
    const context = this.emitContext({ graph: emitted, sorted, getImport, getForeignImport, hasAsync, closed, minimal, parents, members, providerTypes, copy });

    const build: BodyState = { sourceGraph, imports, typeImports, hoistTypes, context, eagerLines, copy };
    return this.useOptimizedEmitter() ? this.optimizedBody(build) : this.referenceBody(build);
  }

  /** A default export is imported through a namespace import of its file, registered ahead of every other import. */
  private registerDefaultImports(defaultExports: ReadonlyMap<string, ClassReference>, imports: Map<string, string>): void {
    // For default exports in useDirectSymbolNames=true mode, pre-register their source file
    // in the imports map so we generate an explicit `import * as Import_N` statement.
    //
    // WHY: bundlers (rolldown, webpack, esbuild) resolve import bindings by RENAMING them
    // during inlining. A `const __neo_Login = Login` capture was our previous approach, but
    // rolldown fails to rename `Login` in injected code because that reference was added by
    // the transform after its initial scope analysis. The result: `Login is not defined` at
    // runtime in the bundle.
    //
    // The correct fix is to use `import * as Import_N from './path'` + `Import_N.default`:
    // an explicit namespace import is self-contained — the bundler never needs to rename it
    // and always knows what `Import_N.default` refers to.
    if (this.useDirectSymbolNames) {
      for (const reference of defaultExports.values()) {
        const filePath = reference.path;
        if (filePath !== undefined && !imports.has(filePath)) {
          // Use __neo_ prefix to avoid collisions with any existing identifier in the
          // user's file (code is injected inline, not in a separate generated file).
          imports.set(filePath, this.importAlias(filePath, `__neo_Import_${imports.size}`));
        }
      }
    }
  }

  /** The three ways a class is named in the output: a local, a namespace member of its file, a member of a parent's file. */
  private importResolvers(
    imports: Map<string, string>,
    defaultExports: ReadonlyMap<string, ClassReference>,
    bindings: { bindingById: ReadonlyMap<string, string>; unboundIds: ReadonlySet<string> },
    containerFile: string | undefined,
  ): { getImport: GetImport; getForeignImport: GetImport; namespaceOf: (filePath: string) => string } {
    const { bindingById, unboundIds } = bindings;
    const getImport: GetImport = (reference: ClassReference): string => this.referTo(importOf(reference));
    const importOf = (reference: ClassReference): string => {
      if (this.useDirectSymbolNames) {
        // Default exports: use Import_N.default (explicit namespace import, bundler-safe).
        if (defaultExports.has(reference.id)) {
          const alias = reference.path === undefined ? undefined : imports.get(reference.path);
          if (alias) return `${alias}.default`;
        }
        // Named exports: the local binding of the registration is stable — bundlers correctly rename all references.
        const bound = bindingById.get(reference.id);
        if (bound !== undefined) return bound;
        const declared = normalizeFile(reference.path);
        if (unboundIds.has(reference.id) && declared !== undefined && declared !== containerFile) {
          return getForeignImport(reference);
        }
        return nameOf(reference);
      }
      const filePath = reference.path;
      if (filePath === undefined) {
        throw new Error(
          `[Generator] Cannot resolve import for symbol '${reference.name}': no declaration found. ` +
          `Ensure all service implementations have explicit source declarations (no ambient-only types).`
        );
      }
      if (!imports.has(filePath)) {
        imports.set(filePath, this.importAlias(filePath, `Import_${imports.size}`));
      }
      return `${imports.get(filePath)}.${reference.name}`;
    };

    /** The namespace alias of an import of `filePath`, registered on first use. */
    const namespaceOf = (filePath: string): string => {
      const existing = imports.get(filePath);
      if (existing !== undefined) return existing;
      const prefix = this.useDirectSymbolNames ? '__neo_Import_' : 'Import_';
      const alias = this.importAlias(filePath, `${prefix}${imports.size}`);
      imports.set(filePath, alias);
      return alias;
    };

    // Like getImport, but emits an explicit namespace import — used only
    // for a parent-provided class token (see FactoryEmitter.resolveConstructorArgs).
    // The one exception is a class the container's own file declares: it is read by its own name.
    // Unlike the container's own local dependencies (necessarily already imported
    // into this file, since the user wrote `{ token: X }` here themselves), a
    // class living in a useContainer parent's file is not guaranteed to be in
    // scope here at all — so the bare-identifier shortcut getImport takes for
    // same-file/named exports in inline mode is not safe to reuse for this case.
    const getForeignImport: GetImport = (reference: ClassReference): string => this.referTo(foreignImportOf(reference));
    const foreignImportOf = (reference: ClassReference): string => {
      const filePath = reference.path;
      if (filePath === undefined) {
        throw new Error(
          `[Generator] Cannot resolve import for parent-provided class token '${reference.name}': ` +
          `no declaration found.`
        );
      }
      // Inline, a class the container file itself declares is in scope under its own name: the file never imports itself.
      if (this.useDirectSymbolNames && containerFile !== undefined && normalizeFile(filePath) === containerFile) {
        return nameOf(reference);
      }
      return `${namespaceOf(filePath)}.${reference.name}`;
    };
    return { getImport, getForeignImport, namespaceOf };
  }

  /** The container of the optimized emitter, with the module around it. */
  private optimizedBody(build: BodyState): Fragment {
    const { sourceGraph, imports, typeImports, hoistTypes, context, eagerLines, copy } = build;
    const { graph: emitted, getImport, hasAsync, closed, minimal, reconfigurable } = context;
    const observation = this.observation;
    const lifeBase = this.shared !== undefined && minimal && hasAsync && !observation && !reconfigurable && !hasScopeInputs(emitted)
      ? this.shared.claimLife()
      : undefined;
    const state = containerState(context, eagerLines, lifeBase !== undefined);
    const containerClass = emitOptimizedContainer({
      ...context,
      legacyParentName: this.legacyParentName,
      eagerLines,
      dispatchLinearMax: this.dispatch?.linearMax ?? DISPATCH_LINEAR_MAX,
      stateFields: `${state.stateFields}${state.eagerField}`,
      ...rootMembers(emitted, closed, getImport, this.containerClassName),
      runtimeHelpers: runtimeHelpers(context, needsDisposer(emitted, hasAsync), runsJobs(context), needsSignal(emitted, hasAsync) ? this.containerClassName : undefined, lifeBase !== undefined),
      debugGetters: this.emitDebugGetter(emitted),
      asyncDisposalBaseName: this.asyncDisposalBaseName(),
      lifeBase,
    });
    // Imports are read after the class: emitting it is what registers them.
    return fragment`${generatedContainerHeader()}${openModeMark(sourceGraph.optimizationMode)}
${this.renderImportLines(imports, sourceGraph, typeImports).join('\n')}
${concat([...captureHoists(sourceGraph, copy, hoistTypes), ...residualValueReads(sourceGraph)], '\n')}

${containerClass}
${asyncDisposalTypes(this.containerClassName)}${signalTypes(this.containerClassName, lifeBase === undefined ? needsSignal(emitted, hasAsync) : true, hasAsync, hasFactory(emitted) ? this.manyNames : undefined, lifeBase === undefined && hasAsync)}${observation ? observationTypes(this.containerClassName, reconfigurable) : ''}
${this.useDirectSymbolNames ? '' : this.generateContainerVariable()}`;
  }

  /** `resolve()` of the reference class (and its `_resolveInternal`), with the alias members it reads. */
  private referenceResolve(context: EmitContext): { resolveMethod: string; aliases: ReturnType<typeof generateAliasMembers> } {
    const { graph: emitted, sorted, getImport, hasAsync, closed, parents, reconfigurable } = context;
    const resolveGuard = buildAsyncResolveGuard(hasAsync);
    // A successful legacy resolve borrows that instance. A throw must not mark the caller's own result.
    const borrowReset = '';
    const borrowBefore = `const legacyResult = legacyContainer.resolve(token);
                    this._neoBorrow(legacyResult);`;
    const multiGuard = generateMultiResolveGuard(emitted, getImport, hasAsync);
    const assertOne = closed ? 'this._assertRoot(token, false);' : '';
    const aliases = generateAliasMembers(context);
    const legacyLoop = parents ? `
    // 2. Delegate to parent/legacy containers (useContainer's target, whether a
    // NeoSyringe container or a declareContainerTokens() legacy adapter, always
    // ends up here)
    if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    ${borrowBefore}
                    this.notifyResolve(token, legacyResult);
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof ${realm('Error')} && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }
` : '';
    const resolveInterior = `
    ${borrowReset}${parentOpenCheck(hasAsync, false, reconfigurable, parents)}
    ${multiGuard}${multiGuard ? '\n    ' : ''}// 0. An overridden token always wins, even over a cached real instance.
    if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoMock = this.overrides.get(token)!();
        this.instances.set(token, __neoMock);
        this._neoBorrow(__neoMock);
      }
      const overridden = this.instances.get(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }
${aliases ? `\n    ${aliases.step}` : ''}
    // 1. Try to resolve locally (or create if singleton)
    const result = this.resolveLocal(token);
    // A stored undefined is a value. A missing token still falls through.
    if (result !== undefined || this.instances.has(token)${transientTokenTest(emitted, sorted, getImport)}) {
      this.notifyResolve(token, result);
      return result;
    }
${legacyLoop}
    throw new ${this.notFoundErrorClassName}(\`[\${this.name}] Service not found or token not registered: \${${this.helperRefs.formatToken}(token)}\`);`;

    const bound = boundGuard(emitted, 'resolve()');
    const resolveMethod = hasAsync
      ? `${singleOverload('public', 'resolve', this.manyNames.token)}
    ${bound}this._guardPublic();
    ${closed ? assertOne + '\n    ' : ''}return this._resolveInternal(token);
  }

  ${singleOverload('private', '_resolveInternal')}${resolveInterior}
  }`
      : closed
        ? `${singleOverload('public', 'resolve', this.manyNames.token)}
    ${bound}${assertOne}
    return this._resolveInternal(token);
  }

  ${singleOverload('private', '_resolveInternal')}${resolveInterior}
  }`
        : `${singleOverload('public', 'resolve', this.manyNames.token)}
    ${bound}${resolveGuard}${resolveInterior}
  }`;
    return { resolveMethod, aliases };
  }

  /** The container of the reference emitter, with the module around it. */
  private referenceBody(build: BodyState): Fragment {
    const { sourceGraph, imports, typeImports, hoistTypes, context, eagerLines, copy } = build;
    const { graph: emitted, sorted, getImport, hasAsync, closed, reconfigurable } = context;
    const factories = generateFactories(context);
    const resolveCases = generateResolveCases(
      emitted,
      sorted,
      getImport,
      hasAsync,
      this.helperRefs.formatToken,
    );
    const multiFactories = generateMultiFactories(context);
    // The policy and the lease of the declared factories: only the helpers a creator asks for.
    const linkedHelpers = linkedFactoryLeaseHelpers(this.containerClassName, [...factories, ...multiFactories], this.manyNames);
    // Shared, the module holds them: the class only calls them.
    const factoryHelpers = this.shared === undefined ? linkedHelpers : [];
    if (this.shared !== undefined) {
      for (const helper of linkedHelpers) if (isFactoryHelper(helper.id)) this.shared.claim(helper.id);
      this.shared.claim('formatToken');
    }
    const resolveAllMethod = generateResolveAllMethod(context);
    const initializeMethod = hasAsync
      ? generateInitializeMethod(context, eagerLines)
      : eagerLines.length > 0
        ? generateEagerSyncInitialize(eagerLines, false, boundInitializeGuard(emitted), reconfigurable)
        : generateSyncInitializeMethod(false, boundInitializeGuard(emitted), reconfigurable);
    const createScopeMethod = generateScopeMethod(context);
    const destroyMethod = generateDestroyMethod(context);
    const overrideMethods = generateOverrideMethods(context, emitted.runtimeProfile === 'minimal' ? undefined : this.manyNames);

    const importLines = this.renderImportLines(imports, sourceGraph, typeImports);
    const { stateFields, eagerField } = containerState(context, eagerLines);
    const runtimeHelpersText = runtimeHelpers(context, needsDisposer(emitted, hasAsync), runsJobs(context), needsSignal(emitted, hasAsync) ? this.containerClassName : undefined);
    const captureLines: Piece[] = [...captureHoists(sourceGraph, copy, hoistTypes), ...residualValueReads(sourceGraph)];
    const { resolveMethod, aliases } = this.referenceResolve(context);
    const { rootFields, assertRootMethod } = rootMembers(emitted, closed, getImport, this.containerClassName);
    const ctorArg = readsParentConstructorArg(emitted, sorted)
      ? `${ctorArgReadMethod(context, true, 'inline', !hasAsync && !closed ? boundGuard(emitted, 'resolve()') : '')}\n\n  `
      : '';
    return this.referenceClass(sourceGraph, context, {
      importLines, captureLines, factories, multiFactories, factoryHelpers, resolveCases, stateFields, eagerField, rootFields,
      assertRootMethod, runtimeHelpersText, initializeMethod, createScopeMethod, overrideMethods, destroyMethod, resolveAllMethod,
      resolveMethod, ctorArg, aliases,
    });
  }

  /** The class of the reference emitter: its fields, its factories and its members, in the order they are written. */
  private referenceClass(sourceGraph: DependencyGraph, context: EmitContext, parts: ReferenceParts): Fragment {
    const { graph: emitted, hasAsync, parents, reconfigurable } = context;
    const observation = this.observation;
    const borrowNotify = '';
    const {
      importLines, captureLines, factories, multiFactories, factoryHelpers, resolveCases, stateFields, eagerField, rootFields,
      assertRootMethod, runtimeHelpersText, initializeMethod, createScopeMethod, overrideMethods, destroyMethod, resolveAllMethod,
      resolveMethod, ctorArg, aliases,
    } = parts;
    return fragment`${generatedContainerHeader()}${openModeMark(sourceGraph.optimizationMode)}
${importLines.join('\n')}
${concat(captureLines, '\n')}

${emitManyAliases(this.manyNames)}
${emitted.runtimeProfile !== 'minimal' ? `${emitOverrideAliases(this.manyNames)}\n` : ''}
${parents ? `${legacyParentInterface(this.legacyParentName)}\n\n` : ''}class ${this.notFoundErrorClassName} extends ${realm('Error')} {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

${this.shared === undefined ? `${asyncDisposalBase(this.asyncDisposalBaseName())}\n\n` : ''}// -- Container --
class ${this.containerClassName} {
  ${installedCacheField(this.containerClassName)}
  private instances = new ${realm('Map')}<unknown, unknown>();
  private overrides = new ${realm('Map')}<unknown, () => unknown>();
  private resolveListeners = new ${realm('Set')}<(token: unknown, instance: unknown) => void>();
  ${stateFields}${eagerField}${rootFields}

  // -- Factories --
  ${concat([...factories, ...multiFactories], '\n  ')}${factoryHelpers.length > 0 ? fragment`\n\n  ${concat(factoryHelpers, '\n\n  ')}` : ''}

  ${hasScopeInputs(emitted)
    ? inputConstructor(this.legacyParentName, 'NeoContainer', parents)
    : parents
      ? `constructor(
    private legacy?: ${this.legacyParentName}[],
    private name: string = 'NeoContainer'
  ) {}`
      : `constructor(
    private name: string = 'NeoContainer'
  ) {}`}

  ${runtimeHelpersText}${assertRootMethod}${hasScopeInputs(emitted) ? `\n\n  ${inputMembers(emitted, this.containerClassName, this.helperRefs.formatToken)}` : ''}

  ${initializeMethod}

  ${createScopeMethod}

  ${overrideMethods}

  /**
   * Subscribes to container events — currently only 'resolve', fired with the
   * token and the resolved instance every time resolve() succeeds (whether
   * served from cache, freshly created, an override, or a parent/legacy
   * container). Returns an unsubscribe function. A listener that throws is
   * caught and ignored — a bug in an observability hook must never break the
   * actual resolution it's observing.
   */
  ${resolveListenerOverload()}
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    ${borrowNotify}for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  ${ctorArg}${resolveMethod}

  ${this.shared === undefined ? `${this.formatTokenMember()}\n\n  ` : ''}${destroyMethod}

  ${resolveAllMethod}

  ${emitResolveMany(`${boundGuard(emitted, 'resolveMany()')}${manyEntryGuard(hasAsync, false, reconfigurable, parents)}`, this.manyNames)}

  private resolveLocal(token: unknown): unknown {
    ${resolveCases.join('\n    ')}
    return undefined;
  }
${aliases ? `\n  ${aliases.members}\n` : ''}
  ${this.emitDebugGetter(emitted)}
}
${asyncDisposalTypes(this.containerClassName)}${signalTypes(this.containerClassName, needsSignal(emitted, hasAsync), hasAsync, hasFactory(emitted) ? this.manyNames : undefined)}${observation ? observationTypes(this.containerClassName, reconfigurable) : ''}
${this.useDirectSymbolNames ? '' : this.generateContainerVariable()}`;
  }

  /**
   * The function every class of the module extends (`asyncDisposalBase`): one of the module when the plugin session shares
   * its helpers, one per container otherwise. Both names come from the pool of the file, so neither can take a name the
   * source declares.
   */
  private asyncDisposalBaseName(): string {
    return this.shared?.asyncDisposalBaseName()
      ?? this.names.forKey(`async-disposal-base:${this.artifactKey}`, `${this.containerClassName}InstallAsyncDispose`);
  }

  /**
   * Formats a token for error messages: a class token becomes its declared
   * name (not its entire stringified source), and a string token has its
   * trailing content-hash suffix stripped (not the raw hashed id).
   */
  private formatTokenMember(): string {
    return `/**
   * Formats a token for error messages: a class token becomes its declared
   * name (not its entire stringified source), and a string token has its
   * trailing content-hash suffix stripped (not the raw hashed id).
   */
  ${formatTokenText('private static formatToken')}`;
  }

  /**
   * Generates only the instantiation expression: new NeoContainer(...)
   * This is used to replace defineBuilderConfig(...) in the source.
   * The comment lets a bundler drop a container that nothing reads.
   * initialize(), destroy() and provider construction stay unmarked.
   */
  public generateInstantiation(): string {
    const nameArg = this.graph.containerName ? JSON.stringify(this.graph.containerName) : 'undefined';
    const parents = this.emittedParents ?? containerHasParent(this.graph);
    const args = parents
      ? `${this.graph.legacyContainers ? `[${this.graph.legacyContainers.join(', ')}]` : 'undefined'}, ${nameArg}`
      : nameArg;
    return pureInstalledNew(this.asyncDisposalBaseName(), this.containerClassName, args);
  }

  /**
   * Generates the container variable declaration with the user's export modifier.
   * If no modifier is specified (undefined), defaults to 'export' for backward compatibility.
   */
  private generateContainerVariable(): string {
    const variableName = this.graph.exportedVariableName;
    const instantiation = this.generateInstantiation();
    const exportModifier = this.graph.variableExportModifier;

    if (exportModifier === 'export default') {
      if (variableName) {
        return `
// -- Container Instance --
const ${variableName} = ${instantiation};
export default ${variableName};
`;
      } else {
        return `
// -- Container Instance --
export default ${instantiation};
`;
      }
    } else if (exportModifier === 'none') {
      return `
// -- Container Instance --
const ${variableName || 'container'} = ${instantiation};
`;
    } else {
      // 'export' or undefined — default to 'export' for backward compatibility
      return `
// -- Container Instance --
export const ${variableName || 'container'} = ${instantiation};
`;
    }
  }

  /**
   * Emits the `_graph` debug getter into the generated container class.
   *
   * Token IDs are always embedded as a literal in the generated source.
   * In production (`NODE_ENV === 'production'`), the runtime branch returns `[]`
   * so resolved values are not exposed at runtime, but the literals remain in
   * the bundle. Bundlers with static dead-code elimination (e.g., esbuild with
   * NODE_ENV inlined) will strip the literal entirely.
   */
  private emitDebugGetter(graph: DependencyGraph): string {
    if (!this.emitDebugHelpers) {
      // Build-time strip: the data is never written into the output at all —
      // nothing for a bundler's DCE to depend on, and nothing shipped for the
      // no-bundler tsc/ts-patch path either. The getters still exist so
      // `container._graph`/`_dependencyGraph` stay defined (never `undefined`).
      return `// Debug data stripped at build time (see the plugin's \`debug\` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }`;
    }

    const edges: Array<{ token: string; dependencies: string[]; multi?: true }> = [];
    for (const [tokenId, node] of graph.nodes) {
      edges.push({ token: tokenId, dependencies: node.dependencies });
    }
    if (graph.multiNodes) {
      for (const [tokenId, nodes] of graph.multiNodes) {
        for (const node of nodes) {
          edges.push({ token: tokenId, dependencies: node.dependencies, multi: true });
        }
      }
    }

    return `// For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ${JSON.stringify(Array.from(graph.nodes.keys()))};
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production') return [];
    return ${JSON.stringify(edges)};
  }`;
  }
}

/** An object or a function can be marked borrowed. A primitive has no disposer. */
const BORROWED_OBJECT = "typeof __neoHeld === 'object' && __neoHeld !== null";
const BORROWED_HELD = `(${BORROWED_OBJECT}) || typeof __neoHeld === 'function'`;

/** Scope and lifecycle fields shared by both emitters. */
function containerState(context: EmitContext, eagerLines: string[], hoistLife = false): { stateFields: string; eagerField: string } {
  const { graph, hasAsync, className, reconfigurable } = context;
  const seeds = borrowedSeeds(graph);
  // No seed: the key exists and holds `undefined`, the set is created by the first `_neoBorrow`. A seed creates it here.
  const initial = seeds.length === 0
    ? 'undefined'
    : `new ${realm('WeakSet')}<object>(((__neoSeeds: readonly unknown[]) => __neoSeeds.filter((__neoHeld): __neoHeld is object => ${BORROWED_HELD}))([${seeds.join(', ')}]))`;
  const borrowed = `private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = ${initial};
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (${BORROWED_OBJECT})) {
      if (this._borrowed === undefined) this._borrowed = new ${realm('WeakSet')}<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }`;
  const scopeFields = `private _closed = false;
  ${borrowed}
  private _destroyWork?: Promise<void> | undefined;`;
  const eagerField = !hasAsync && eagerLines.length > 0 ? '\n  private _eagerOnce = false;' : '';
  // The life base declares these six and has no constructor: the container initialises them as class fields, so its constructor assigns only `name`.
  const lifeFields = `protected _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  protected _initWork: Promise<void> | undefined = undefined;
  protected _failure: unknown = undefined;
  protected _initRunning = false;
  protected _closed = false;
  protected _destroyWork: Promise<void> | undefined = undefined;`;
  if (hoistLife) return { stateFields: `${lifeFields}\n  private _initJournal: unknown[] = [];\n  ${borrowed}`, eagerField: '' };
  const stateFields = hasAsync
    ? `private _state: 'created' | 'initializing' | 'cancelling' ${reconfigurable ? "| 'reconfiguring' " : ''}| 'ready' | 'failed' | 'destroying' | 'destroyed' = 'created';
  private _initWork?: Promise<void> | undefined;
  declare private _initObserved?: Promise<void> | undefined;
  declare private _ic?: { controller?: ${controllerTypeName(className)} | undefined; signal?: ${signalTypeName(className)} | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
  private _failure: unknown;
  private _neoFailedAt: unknown;
  private _initRunning = false;
  private _initJournal: unknown[] = [];
  ${scopeFields}
  declare private _syncInit: number;`
    : `${reconfigurable ? 'private _reconfiguring = false;\n  ' : ''}private _failure?: unknown;
  ${scopeFields}`;
  return { stateFields, eagerField };
}

/** Leading text of every generated container. Empty: the container imports nothing from Node. */
function generatedContainerHeader(): string {
  return '';
}

/**
 * True when `initialize()` runs its steps as jobs: the container has async steps of its own and a bounded concurrency
 * above 1 meets at least two of them. Only then is `__neoRunJobs` a member. `minimal` is the profile `initialize()` is
 * emitted for: it changes the text of a step, never how many there are.
 */
function runsJobs(context: EmitContext): boolean {
  return context.hasAsync && initializationJobs(context) !== undefined;
}

function runtimeHelpers(context: EmitContext, disposer: boolean, jobs: boolean, signalClass?: string, hoistLife = false): string {
  const { hasAsync, shared, parents } = context;
  const observation: ObservationInput | undefined = context.observation
    ? { className: context.className, containerId: context.containerId, hasAsync, minimal: context.minimal, reconfigurable: context.reconfigurable }
    : undefined;
  if (hoistLife) {
    const parts: string[] = [];
    if (jobs) parts.push(initSchedulerMember());
    if (signalClass !== undefined && shared !== undefined) parts.push(idleSignalMember(signalClass, shared.refs().controller));
    if (parents) parts.push(assertParentsMethod());
    return parts.join('\n\n  ');
  }
  const parentMethod = parents ? `\n\n  ${assertParentsMethod()}` : '';
  return `${touchClosedMethod(observation !== undefined)}${parentMethod}
  ${hasAsync ? '' : syncNeoFailMethod()}${disposer ? `\n\n  ${disposerMember()}` : ''}${jobs ? `\n\n  ${initSchedulerMember()}` : ''}${signalClass === undefined ? '' : `\n\n  ${signalMembers(signalClass, hasAsync, shared)}`}${observation === undefined ? '' : `\n\n  ${observationMembers(observation)}`}`;
}

/**
 * Exported root sets and their guard. Closed mode only. ADR006 lines 29-33.
 *
 * The two sets are the same for every container of the class, so the class builds them once (`__neoReadRootSets`, on the first
 * container, not when the class is defined: a root is an expression of the user's file, and one that is declared further down
 * or comes from an import cycle may not be bound yet) and a container keeps a reference. A container that was made with a root
 * that still read `undefined` does not store them: the next one builds them again. Before, each container built its own two
 * sets, and a closed `create` kept them alive with it (contributing/benchmarks/stage-f-compile-overhead.md, "Runtime cost").
 *
 * The sets are shared by every container of the class, so their type is `ReadonlySet`: the generated code only reads them, and
 * a later change that adds or deletes a token fails the strict typecheck of the emitted program.
 * The two fields read the pair one after the other, so a construction made while a root reads `undefined` builds the pair twice
 * (four sets, nothing kept). This is left as it is: a single read would need a third field and would change the names the
 * guard and its tests read, for a case that lasts only until the root is bound.
 */
function rootMembers(
  graph: DependencyGraph,
  closed: boolean,
  getImport: GetImport,
  className: string,
): { rootFields: string; assertRootMethod: string } {
  const exported = closed ? exportedRootIds(graph) : undefined;
  const rootFields = exported
    ? `\n  private readonly _singleRoots: ReadonlySet<unknown> = ${className}.__neoReadRootSets()[0];\n  private readonly _multiRoots: ReadonlySet<unknown> = ${className}.__neoReadRootSets()[1];`
    : '';
  const fill = exported ? rootSetFill(className, exported, graph, getImport) : { calls: '', members: '' };
  const assertRootMethod = exported ? `

  private static __neoRootSets?: readonly [ReadonlySet<unknown>, ReadonlySet<unknown>];

  private static __neoReadRootSets(): readonly [ReadonlySet<unknown>, ReadonlySet<unknown>] {
    let __neoSets = ${className}.__neoRootSets;
    if (__neoSets === undefined) {
      const __neoSingle = new ${realm('Set')}<unknown>();
      const __neoMulti = new ${realm('Set')}<unknown>();
      ${fill.calls}
      __neoSets = [__neoSingle, __neoMulti];
      if (!__neoSingle.has(undefined) && !__neoMulti.has(undefined)) ${className}.__neoRootSets = __neoSets;
    }
    return __neoSets;
  }
${fill.members}
  private _assertRoot(token: unknown, all: boolean): void {
    if ((all ? this._multiRoots : this._singleRoots).has(token)) return;
    const error = new ${realm('Error')}('NEO_ROOT_NOT_EXPORTED: [' + this.name + '] token is not an exported root') as Error & { code: string };
    error.code = 'NEO_ROOT_NOT_EXPORTED';
    throw error;
  }` : '';
  return { rootFields, assertRootMethod };
}

function visitServices(graph: DependencyGraph, visit: (node: DependencyNode) => void): void {
  for (const node of graph.nodes.values()) visit(node);
  if (!graph.multiNodes) return;
  for (const nodes of graph.multiNodes.values()) nodes.forEach(visit);
}

/**
 * The graph with the reads of a copied factory bound. A factory written in another file (a partial reached
 * through `extends`) is copied into the container's file, where the names its text reads mean nothing: each
 * read of a name its own file binds becomes a member of a namespace import of the module that exports it
 * (`new Remote()` is `new __neo_Import_0.Remote()`). A rewrite the plugin already made keeps its range:
 * the two never edit the same text. An import is registered only for a read that is kept.
 *
 * - A name the container's own file exports is read by the name that file gives it (`Tag`): the file never
 *   imports itself.
 * - A name read only in type positions is imported with `import type`: the copy adds no runtime dependency.
 */
function withBindingRewrites(
  graph: DependencyGraph,
  containerFile: string | undefined,
  namespaceOf: (filePath: string) => string,
  typeAliasOf: (file: string, exportName: string | undefined, preferred: string) => string,
): DependencyGraph {
  let changed = false;
  const bound = (node: DependencyNode): DependencyNode => {
    const { factoryBindings, factoryOrigin, factoryRewrites } = node.service;
    if (!factoryBindings || !factoryOrigin || normalizeFile(factoryOrigin.file) === containerFile) return node;
    const plugin = factoryRewrites ?? [];
    const free: SourceRewrite[] = [];
    for (const binding of factoryBindings) {
      const kept = binding.ranges.filter((range) =>
        range.start >= factoryOrigin.start
        && range.end <= factoryOrigin.start + factoryOrigin.length
        && !plugin.some((other) => range.start < other.end && other.start < range.end));
      if (kept.length === 0) continue;
      // What stands where the name was read.
      const own = containerFile !== undefined && normalizeFile(binding.file) === containerFile ? binding.localName : undefined;
      let member: string;
      if (own !== undefined) {
        member = own;
      } else if (kept.every((range) => range.type === true)) {
        member = typeAliasOf(binding.file, binding.exportName, binding.exportName ?? 'Module');
      } else {
        const reads = namespaceOf(binding.file);
        member = binding.exportName === undefined ? reads : `${reads}.${binding.exportName}`;
      }
      for (const range of kept) {
        // `{ Remote }` is `{ Remote: ns.Remote }`: a member access cannot stand where a shorthand name stands.
        const text = range.shorthand === undefined ? member : `${range.shorthand}: ${member}`;
        free.push({ start: range.start, end: range.end, text });
      }
    }
    if (free.length === 0) return node;
    changed = true;
    const rewrites = [...plugin, ...free].sort((left, right) => left.start - right.start || left.end - right.end);
    return { ...node, service: { ...node.service, factoryRewrites: rewrites } };
  };
  const nodes = new Map<TokenId, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) nodes.set(tokenId, bound(node));
  let multiNodes = graph.multiNodes;
  if (graph.multiNodes) {
    multiNodes = new Map();
    for (const [tokenId, list] of graph.multiNodes) multiNodes.set(tokenId, list.map(bound));
  }
  return changed ? { ...graph, nodes, multiNodes } : graph;
}

/**
 * Direct useValue consts. Partial captures are property reads and stay at `new`. A const the registration's
 * declared type is known for is annotated with it, so the expression keeps the contextual type it had in the
 * user's file (`{ kind: 'a' }` stays assignable to `{ kind: 'a' | 'b' }`).
 */
function captureHoists(graph: DependencyGraph, copy: UserCopy, types: ReadonlyMap<string, string>): Fragment[] {
  const lines: Fragment[] = [];
  visitServices(graph, (node) => {
    const name = node.service.valueCapture;
    const expr = node.service.valueSource;
    if (!name || !expr || node.service.valueCaptureRead) return;
    const type = types.get(name);
    const annotation = type === undefined ? '' : `: ${type}`;
    lines.push(fragment`const ${name}${annotation} = ${concat(copy(expr, node.service.valueOrigin, node.service.valueRewrites))};`);
  });
  return lines;
}

function borrowedSeeds(graph: DependencyGraph): string[] {
  const seeds: string[] = [];
  visitServices(graph, (node) => {
    if (node.service.type !== 'value' || !isBorrowedInstance(node.service)) return;
    if (node.service.valueCapture) seeds.push(node.service.valueCapture);
  });
  return seeds;
}

/** Absent and explicit open emit the same text. ADR006 line 9. */
function openModeMark(mode: 'open' | 'closed' | undefined): string {
  return mode === 'closed' ? '' : '';
}

function dropUnreachable(graph: DependencyGraph): DependencyGraph {
  const retention = graph.retention;
  if (!retention) return graph;
  for (const reason of retention.values()) {
    if (reason.kind === 'unreachable') return pruneClosed(graph);
  }
  return graph;
}

function pruneClosed(graph: DependencyGraph): DependencyGraph {
  const nodes = new Map<TokenId, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) {
    if (!keepRegistration(graph, node.service.registrationId ?? tokenId)) continue;
    nodes.set(tokenId, node);
  }
  let multiNodes = graph.multiNodes;
  if (graph.multiNodes) {
    multiNodes = new Map();
    for (const [tokenId, list] of graph.multiNodes) {
      const kept = list.filter((node) => keepRegistration(graph, node.service.registrationId ?? tokenId));
      if (kept.length > 0) multiNodes.set(tokenId, kept);
    }
  }
  return { ...graph, nodes, multiNodes };
}

function keepRegistration(graph: DependencyGraph, id: string): boolean {
  return graph.retention?.get(id)?.kind !== 'unreachable';
}

function residualValueReads(graph: DependencyGraph): string[] {
  const lines: string[] = [];
  visitServices(graph, (node) => {
    if (!isUnreachable(graph, node)) return;
    const capture = node.service.valueCapture;
    if (!capture || !node.service.valueCaptureRead) return;
    lines.push(`void ${capture};`);
  });
  return lines;
}

function isUnreachable(graph: DependencyGraph, node: DependencyNode): boolean {
  const id = node.service.registrationId ?? node.service.tokenId;
  return graph.retention?.get(id)?.kind === 'unreachable';
}

function eagerSyncLines(graph: DependencyGraph, getImport: GetImport, hasAsync: boolean, members: MemberNames = READABLE_NAMES): string[] {
  if (graph.optimizationMode !== 'closed') return [];
  const lines: string[] = [];
  const pushNode = (node: DependencyNode, factoryId: string) => {
    // An alias builds nothing (the analyzer refuses it as an eager root): its target is what an eager list names.
    if (node.service.isAsync || node.service.type === 'alias') return;
    const tokenKey = resolveTokenKey(node.service, getImport);
    if (node.service.lifecycle === 'transient') {
      lines.push(`{ this.${factoryId}(); }`);
      return;
    }
    const stored = afterStore('__neoEager', tokenKey, hasAsync, isBorrowedInstance(node.service));
    lines.push(`{ if (!this.instances.has(${tokenKey})) { const __neoEager = this.${factoryId}(); ${stored} } }`);
  };
  for (const id of graph.eagerRoots ?? []) {
    const node = graph.nodes.get(id);
    if (node) pushNode(node, members.factory(id));
    graph.multiNodes?.get(id)?.forEach((item, index) => {
      pushNode(item, members.factory(id, index));
    });
  }
  return lines;
}

/**
 * The statements that fill the two root sets. Up to `FILL_CHUNK_MAX` roots in all they are written in `__neoReadRootSets`; more
 * roots are added by private static members `__neoRootSetsFillSingle<n>` / `__neoRootSetsFillMulti<n>` of at most that many `add`
 * each, called in root order, so no body holds one statement per root.
 */
function rootSetFill(
  className: string,
  exported: { single: readonly TokenId[]; multi: readonly TokenId[] },
  graph: DependencyGraph,
  getImport: GetImport,
): { calls: string; members: string } {
  const adds = (set: string, ids: readonly TokenId[]): string[] => rootKeyAdds(set, ids, graph, getImport);
  if (exported.single.length + exported.multi.length <= FILL_CHUNK_MAX) {
    return { calls: [...adds('__neoSingle', exported.single), ...adds('__neoMulti', exported.multi)].join('\n      '), members: '' };
  }
  const calls: string[] = [];
  const members: string[] = [];
  for (const [kind, set, ids] of [['Single', '__neoSingle', exported.single], ['Multi', '__neoMulti', exported.multi]] as const) {
    const lines = adds(set, ids);
    for (let from = 0, index = 0; from < lines.length; from += FILL_CHUNK_MAX, index += 1) {
      const name = `__neoRootSetsFill${kind}${index}`;
      calls.push(`${className}.${name}(${set});`);
      members.push(`  private static ${name}(${set}: Set<unknown>): void {
    ${lines.slice(from, from + FILL_CHUNK_MAX).join('\n    ')}
  }`);
    }
  }
  return { calls: calls.join('\n      '), members: members.length === 0 ? '' : `\n${members.join('\n\n')}\n` };
}

/** One `set.add(key);` statement per root: a literal with one element per root stops `tspc` with TS2590 at about 3000 roots. */
function rootKeyAdds(set: string, ids: readonly TokenId[], graph: DependencyGraph, getImport: GetImport): string[] {
  return ids.map((id) => {
    const node = graph.nodes.get(id) ?? graph.multiNodes?.get(id)?.[0];
    return `${set}.add(${node ? resolveTokenKey(node.service, getImport) : JSON.stringify(id)});`;
  });
}

function loadEffectFiles(graph: DependencyGraph): string[] {
  const files: string[] = [];
  const seen = new Set<string>();
  visitServices(graph, (node) => {
    if (!isUnreachable(graph, node)) return;
    const reference = node.service.implementationClass ?? node.service.tokenClass;
    // The analysis records the effect of the declaring file: a declaration file is not executed, so it has none.
    if (reference?.loadEffect !== true || reference.path === undefined) return;
    const name = reference.path.replace(/\\/g, '/');
    if (seen.has(name)) return;
    const host = graph.sourceFileName?.replace(/\\/g, '/');
    if (host && name === host) return;
    seen.add(name);
    files.push(reference.path);
  });
  return files;
}
