import { forwardingLines, otherSpelledTokens } from './tokenKeys';
import { dirname } from 'node:path';
import { moduleSpecifier, withEmittedExtension } from './moduleSpecifier';
import { urlOfCacheName } from '../model/mappedFiles';
import { ClassReference, DependencyGraph, DependencyNode, TokenId, TypeReference } from '../model/graph';
import { DuplicateRegistrationError, TypeMismatchError } from '../model/registrationErrors';
import { topologicalSort } from './TopologicalSorter';
import { generateFactories, generateMultiFactories, readsParentConstructorArg } from './FactoryEmitter';
import type { EmitContext, GetImport } from './emitContext';
import { generateAliasMembers, generateResolveCases, transientTokenTest, generateResolveAllMethod, generateMultiResolveGuard, buildAsyncResolveGuard, containerHasParent, ctorArgReadMethod, legacyParentInterface, manyEntryGuard, parentOpenCheck, resolveListenerOverload, singleOverload } from './ResolveEmitter';
import { emitManyAliases, emitOverrideAliases, emitResolveMany, type ManyNames } from './manyEmitter';
import { hasAsyncFactories, generateInitializeMethod, generateSyncInitializeMethod, generateEagerSyncInitialize, generateScopeMethod, asyncDisposalTypes, asyncDisposalBase, pureInstalledNew, installedCacheField } from './LifecycleEmitter';
import { followStatement, generateDestroyMethod, generateOverrideMethods, needsDisposer } from './disposalEmitter';
import { emitOptimizedContainer } from './DirectEmitter';
import { DISPATCH_LINEAR_MAX } from './dispatchEmitter';
import { boundGuard, boundInitializeGuard, hasScopeInputs, inputConstructor, inputMembers } from './inputEmitter';
import { linkedFactoryLeaseHelpers } from './factoryLeaseEmitter';
import { formatTokenText, isFactoryHelper, type ModuleHelpers } from './moduleHelpers';
import { inlineRefs, type HelperRefs } from './helperRefs';
import { hasFactory, needsSignal, signalTypes } from './signalEmitter';
import { observationTypes } from './observationEmitter';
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
} from '../model/artifactIdentity';
import { bindingsOf, indexDefaultExports, nameOf } from './classBindings';
import { withBindingRewrites } from './bindingRewrites';
import { containerState, eagerSyncLines, generatedContainerHeader, openModeMark, runsJobs, runtimeHelpers } from './containerMembers';
import { emitDebugGetter } from './debugGetter';
import type { GeneratorOptions, IdentityOptions } from './generatorOptions';
import { dropUnreachable, loadEffectFiles } from './graphReading';
import { NO_ORIGIN, normalizeFile } from './origins';
import { rootMembers } from './rootMembers';
import { partialClasses, withPartialReads } from './partialReads';
import { captureHoists, hoistedTypes, residualValueReads } from './valueCaptures';

export type { GeneratorOptions, IdentityOptions } from './generatorOptions';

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
 * - {@link generateInitializeMethod} (LifecycleEmitter)
 * - {@link generateDestroyMethod} (disposalEmitter)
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
  /** Read through a holder: a name of the file that a generated local would capture (issue #277), a class only its partial names. */
  private readonly keyRefs = new Map<string, string>();
  /** The imports of the build named by a module specifier of the user, not by a file: written as they are. */
  private readonly specifiers = new Set<string>();

  private readonly useDirectSymbolNames: boolean;
  private readonly outputDir: string | undefined;
  private readonly typed: boolean;
  private readonly importExtension: GeneratorOptions['importExtension'];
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
    this.typed = options.typed === true;
    this.importExtension = options.importExtension;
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
      if (this.specifiers.has(filePath)) return filePath;
      // A file of jsr.io is imported by its URL, extension included: it gives the same module as the `jsr:` import.
      const url = urlOfCacheName(filePath);
      if (url !== undefined) return url;
      const importPath = moduleSpecifier(base, filePath);
      // Inline, './login.ts' beside the './login' of the user can be two modules for a toolchain, and
      // `token === Import_N.default` is then false: the import is written the way the file writes its own.
      return this.useDirectSymbolNames ? withEmittedExtension(importPath, this.importExtension) : importPath;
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
   * and a minimal container with no parent, writes none of that text. Reference: no container is minimal, and `override()` is written
   * for every profile when test overrides are on, so the guards follow that flag.
   */
  private emitContext(parts: Pick<EmitContext, 'graph' | 'sorted' | 'getImport' | 'getForeignImport' | 'hasAsync' | 'closed' | 'minimal' | 'parents' | 'members' | 'providerTypes' | 'copy'>): EmitContext {
    return {
      ...parts,
      reconfigurable: this.testOverrides && (!parts.minimal || parts.parents),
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
    this.specifiers.clear();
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
    return this.held(binding, binding);
  }

  /** The member of the holder that answers `text`. The name is one `typeof` can read, which a member of a partial is not. */
  private held(preferred: string, text: string): string {
    let name = preferred;
    for (let suffix = 1; this.keyRefs.has(name) && this.keyRefs.get(name) !== text; suffix++) name = `${preferred}_${suffix}`;
    this.keyRefs.set(name, text);
    return `${this.keyRefsName()}.${name}`;
  }

  private keyRefsName(): string {
    return this.names.forKey(`key-refs:${this.artifactKey}`, `__NeoRefs${this.useDirectSymbolNames ? `_${this.artifactKey}` : ''}`);
  }

  private keyRefsDeclaration(): string {
    const getters = [...this.keyRefs].map(([name, text]) => `get ${name}() { return ${text}; }`).join(', ');
    return `const ${this.keyRefsName()} = { ${getters} };`;
  }

  private buildBody(copy: UserCopy): Fragment {
    // The container's own file: the generated code is written into it.
    const containerFile = normalizeFile(this.graph.sourceFileName);
    const sourceGraph = this.withPooledCaptures(this.useDirectSymbolNames ? withPartialReads(this.graph, containerFile, this.typed) : this.graph);
    const retained = dropUnreachable(sourceGraph);
    const sorted = topologicalSort(retained.nodes);
    const imports = new Map<string, string>(); // filePath -> importAliasPrefix
    const defaultExports = indexDefaultExports(retained);
    this.registerDefaultImports(defaultExports, imports);
    const names = bindingsOf(retained, containerFile);
    const partialTexts = this.useDirectSymbolNames ? partialClasses(retained, containerFile, names.bindingById, this.typed) : new Map<string, string>();
    const { getImport, getForeignImport, namespaceOf } = this.importResolvers(imports, defaultExports, { ...names, partialTexts }, containerFile);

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
    // A class read from its partial is a value of the output, not a name a type can be written with.
    const nameClass = (reference: ClassReference): string | undefined => (partialTexts.has(reference.id) ? undefined : getImport(reference));
    const providerTypes: GetProviderTypes = (node) => providerTypesOf(node.service, nameClass, nameType);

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
    // built without testOverrides, and a minimal container with no parent, writes none of that text.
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
    //
    // No import gives an unimportable class (a default export of a package): its own binding is read, or its partial.
    if (this.useDirectSymbolNames) {
      for (const reference of defaultExports.values()) {
        const filePath = reference.path;
        if (filePath !== undefined && !reference.unimportable && !imports.has(filePath)) {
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
    bindings: { bindingById: ReadonlyMap<string, string>; unboundIds: ReadonlySet<string>; partialTexts: ReadonlyMap<string, string> },
    containerFile: string | undefined,
  ): { getImport: GetImport; getForeignImport: GetImport; namespaceOf: (filePath: string) => string } {
    const { bindingById, unboundIds, partialTexts } = bindings;
    const getImport: GetImport = (reference: ClassReference): string => this.referTo(importOf(reference));
    const importOf = (reference: ClassReference): string => {
      if (this.useDirectSymbolNames) {
        // Default exports: use Import_N.default (explicit namespace import, bundler-safe).
        if (defaultExports.has(reference.id) && !reference.unimportable) {
          const alias = reference.path === undefined ? undefined : imports.get(reference.path);
          if (alias) return `${alias}.default`;
        }
        // Named exports: the local binding of the registration is stable — bundlers correctly rename all references.
        const bound = bindingById.get(reference.id);
        if (bound !== undefined) return bound;
        const declared = normalizeFile(reference.path);
        const partialText = partialTexts.get(reference.id);
        if (partialText !== undefined) return this.held(nameOf(reference), partialText);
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
      if (reference.global) return nameOf(reference);
      if (reference.unimportable && this.useDirectSymbolNames && containerFile !== undefined) {
        throw new Error(`[Generator] Cannot import class '${nameOf(reference)}': ${filePath} does not export it as a value.`);
      }
      // A class of a declaration file is imported by the specifier the user wrote, which is written as it is.
      if (reference.specifier !== undefined) this.specifiers.add(reference.specifier);
      return `${namespaceOf(reference.specifier ?? filePath)}.${reference.exportedAs ?? reference.name}`;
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
      ...rootMembers(emitted, closed, getImport, context.getForeignImport, this.containerClassName),
      runtimeHelpers: runtimeHelpers(context, needsDisposer(emitted, hasAsync), runsJobs(context), needsSignal(emitted, hasAsync) ? this.containerClassName : undefined, lifeBase !== undefined),
      debugGetters: emitDebugGetter(emitted, this.emitDebugHelpers, this.typed),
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
    }${forwardingLines(otherSpelledTokens(emitted, getImport, context.getForeignImport), hasAsync || closed ? '_resolveInternal' : 'resolve', this.containerClassName)}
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
    const { rootFields, assertRootMethod } = rootMembers(emitted, closed, getImport, context.getForeignImport, this.containerClassName);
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
    ? inputConstructor(this.legacyParentName, 'NeoContainer', parents, followStatement(context))
    : parents
      ? `constructor(
    private legacy?: ${this.legacyParentName}[],
    private name: string = 'NeoContainer'
  ) {${followStatement(context)}}`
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
  ${emitDebugGetter(emitted, this.emitDebugHelpers, this.typed)}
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
}
