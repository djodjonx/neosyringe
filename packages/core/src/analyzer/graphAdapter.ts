import type { ts } from './shared/plainFacts';
import { basename } from 'node:path';
import type { NodeRef, Syntax, SourceFileRef } from '../compiler';
import type { CompilerTableWriter } from './compilerTable';
import type {
  LocatedError,
  ConfigCollection,
  ConfigGraph,
  LocatedGraph,
  AnyGraph,
  ClassReference,
  DependencyNode,
  InjectionInfo,
  PartialRead,
  RejectedBuilder,
  ServiceDefinition,
  TokenId,
  ValidationMode,
} from './types';
import { DependencyResolver } from './resolvers/DependencyResolver';
import { ParentContainerResolver } from './resolvers/ParentContainerResolver';
import {
  assignRetention,
  closedModeDiagnostics,
  opaqueFactoryNames,
  sealOpenParent,
} from './parsers/ConfigParser';
import { DisposableTransientCaptureValidator, rememberCaptureSites } from './validators';
import { HashUtils } from './shared/HashUtils';
import { getSimpleName } from './utils/TokenUtils';
import { TokenResolverService } from './shared/TokenResolverService';
import { declaredFactoryEdges, stampRegistration, valueCaptureFor } from './shared/registrationGraph';
import { aliasMismatchMessage, abstractTokenMismatch, aliasTypeMismatch } from './shared/aliasLinks';
import { providerRefusal } from './shared/genericProvider';
import { ClassImports } from './shared/classImports';
import { createClassReferences, originOf, type ClassReferences } from './shared/plainFacts';
import { isRegistrationKeyNode } from './shared/registrationKeys';
import { child, children, parent as parentOf, textOfName } from './shared/syntaxReads';
import { isIn, isKind } from './shared/nodeKinds';
import { SHARED_STATEMENT_MESSAGE, UNSUPPORTED_SHAPE_MESSAGE, UnsupportedContainerShapeError } from './errors/registrationErrors';
import type { Semantics, SymbolRef, TypeRef } from '../compiler';

/** What the adapter needs from the analyzer: the semantics, the shared token service, the validation mode and the root. */
export interface AdapterEnv {
  semantics: Semantics;
  tokens: TokenResolverService;
  validation: ValidationMode;
  /** The root registration ids are measured from. */
  root: string;
  /** Where the compiler nodes and symbols of the registrations are kept: the graphs hold none. */
  table: CompilerTableWriter;
}

function isRejected(entry: ConfigGraph | RejectedBuilder): entry is RejectedBuilder {
  return 'reason' in entry;
}

function emptyGraph(): LocatedGraph {
  return { containerId: 'DefaultContainer', nodes: new Map(), roots: [], errors: [] };
}

function shapeError(
  syntax: Syntax,
  node: ts.CallExpression,
  message = UNSUPPORTED_SHAPE_MESSAGE,
): UnsupportedContainerShapeError {
  return new UnsupportedContainerShapeError(message, node, syntax.sourceFileOf(node), syntax);
}

/**
 * Reads the VariableStatement wrapping a defineBuilderConfig call and
 * populates the graph's position fields and export modifier.
 * Returns false if the positions could not be determined.
 */
export function positionsOfCall(syntax: Syntax, node: ts.CallExpression, graph: AnyGraph): boolean {
  const owner = parentOf<ts.Node>(syntax, node);

  // Case 1: const varName = defineBuilderConfig(...)
  if (owner !== undefined && syntax.is(owner, 'VariableDeclaration') && isKind(syntax, child(syntax, owner, 'name'), 'Identifier')) {
    graph.exportedVariableName = textOfName(syntax, child(syntax, owner, 'name'));

    let current: ts.Node | undefined = owner;
    while (current && !syntax.is(current, 'VariableStatement')) {
      current = parentOf<ts.Node>(syntax, current);
    }
    if (!current) return false;

    graph.variableStatementStart = syntax.spanOf(current).start;

    const hasExport = syntax.hasModifier(current, 'export');
    const hasDefault = syntax.hasModifier(current, 'default');
    graph.variableExportModifier = hasExport && hasDefault ? 'export default' : hasExport ? 'export' : 'none';
    return true;
  }

  // Case 2: export default defineBuilderConfig(...)
  // NOTE: for `export default expr`, TypeScript's `isExportEquals` is `undefined`,
  // not `false` — only `export = expr` (CommonJS-style) sets it to `true`. A strict
  // `=== false` check here silently never matches real `export default` syntax.
  if (owner !== undefined && syntax.is(owner, 'ExportAssignment') && !syntax.hasFact(owner, 'isExportEquals')) {
    graph.variableExportModifier = 'export default';
    graph.variableStatementStart = syntax.spanOf(owner).start;
    return true;
  }

  return false;
}

/** Where the graph of a builder says it is written, for a config whose graph is not built. */
export function placeOfContainer(syntax: Syntax, config: ConfigGraph): LocatedGraph {
  const graph = emptyGraph();
  positionsOfCall(syntax, config.node, graph);
  graph.sourceFileName = syntax.fileNameOf(config.sourceFile).replace(/\\/g, '/');
  return graph;
}

function propertyAssignment(
  syntax: Syntax,
  obj: ts.ObjectLiteralExpression,
  name: string,
): ts.PropertyAssignment | undefined {
  let found: ts.PropertyAssignment | undefined;
  for (const prop of children<ts.ObjectLiteralElementLike>(syntax, obj, 'properties')) {
    if (!isKind(syntax, prop, 'PropertyAssignment')) continue;
    const key = child(syntax, prop, 'name');
    if (isKind(syntax, key, 'Identifier') && textOfName(syntax, key) === name) found = prop;
  }
  return found;
}

function configObject(syntax: Syntax, config: ConfigGraph): ts.ObjectLiteralExpression | undefined {
  const arg = children<ts.Expression>(syntax, config.node, 'arguments')[0];
  return arg && isKind(syntax, arg, 'ObjectLiteralExpression') ? arg : undefined;
}

/** Every parsed injection of one config, found by the object literal that holds it. */
function infosByNode(config: ConfigGraph): Map<NodeRef, InjectionInfo> {
  const byNode = new Map<NodeRef, InjectionInfo>();
  for (const info of config.localInjections.values()) byNode.set(info.node, info);
  if (config.multiInjections) {
    for (const infos of config.multiInjections.values()) {
      for (const info of infos) byNode.set(info.node, info);
    }
  }
  for (const info of config.duplicates) byNode.set(info.node, info);
  for (const info of config.conflicts ?? []) byNode.set(info.node, info);
  return byNode;
}

function injectionElements(syntax: Syntax, config: ConfigGraph): readonly ts.Expression[] {
  const arg = configObject(syntax, config);
  const prop = arg ? propertyAssignment(syntax, arg, 'injections') : undefined;
  const initializer = prop ? child<ts.Expression>(syntax, prop, 'initializer') : undefined;
  return isKind(syntax, initializer, 'ArrayLiteralExpression')
    ? children<ts.Expression>(syntax, initializer, 'elements')
    : [];
}

/**
 * Builds the dependency graphs of the legacy shape from what ConfigCollector collected.
 * A graph is the host builder with the partials it extends merged in extends order, then its own
 * injections, in source order. Nothing here walks the AST for builders or partials again.
 */
/** The number of CRLF line endings before `end`: each one counts as one character in an identity offset. */
function crlfBefore(text: string, end: number): number {
  let count = 0;
  for (let at = text.indexOf('\r\n'); at !== -1 && at + 1 < end; at = text.indexOf('\r\n', at + 2)) count += 1;
  return count;
}

/** Where a registration sits in the list it is replayed from: the host binding, its index and whether the graph is merged. */
interface ReplaySite {
  binding: string | undefined;
  index: number;
  merge: boolean;
}

/** Where the registration is read at run time when it comes from a partial. */
function partialReadOf({ binding, index }: ReplaySite): PartialRead | undefined {
  return binding === undefined ? undefined : { binding, index };
}

/** A partial folded into its host: the expression that names the partial in the file of the host, and that file. */
interface Fold {
  binding: string;
  host: SourceFileRef;
}

export class GraphAdapter {
  private readonly dependencyResolver: DependencyResolver;
  private readonly parentResolver: ParentContainerResolver;
  private readonly parentGraphs = new Map<string, LocatedGraph>();
  private readonly classes: ClassReferences;
  private readonly classImports: ClassImports;

  constructor(
    private readonly syntax: Syntax,
    private readonly env: AdapterEnv,
    private readonly collection: ConfigCollection,
  ) {
    this.classes = createClassReferences(syntax, env.semantics, env.root);
    this.classImports = new ClassImports(syntax, env.semantics, this.classes, (symbol) => env.tokens.resolveSymbol(symbol));
    this.dependencyResolver = new DependencyResolver(syntax, env.semantics, env.tokens, env.table);
    this.parentResolver = new ParentContainerResolver(
      (parent) => this.parentGraphOf(parent),
      env.table,
      (symbol) => this.classes.of(symbol),
      (service, symbol) => this.classImports.ofParent(symbol, this.syntax.sourceFileOf(this.registrationOf(service))),
      (graph) => this.resolve(graph, false),
    );
  }

  /** One graph per defineBuilderConfig call, parents included, in discovery order. */
  graphs(): LocatedGraph[] {
    const graphs: LocatedGraph[] = [];
    const statements = new Set<string>();
    for (const entry of this.collection.discovery) {
      if (isRejected(entry)) {
        throw entry.reason === 'failed' ? entry.error : shapeError(this.syntax, entry.node);
      }
      if (entry.type !== 'builder') continue;
      const graph = emptyGraph();
      if (!positionsOfCall(this.syntax, entry.node, graph)) throw shapeError(this.syntax, entry.node);
      this.stampCall(graph, entry.node);
      const statementKey = `${graph.sourceFileName}\n${graph.variableStatementStart}`;
      if (statements.has(statementKey)) throw shapeError(this.syntax, entry.node, SHARED_STATEMENT_MESSAGE);
      statements.add(statementKey);
      this.build(graph, entry);
      this.resolve(graph, true);
      graphs.push(graph);
    }
    return graphs;
  }

  /**
   * One merged graph for the whole program. A builder used as a parent, and a partial
   * extended by a config, are not graphs of their own: they are skipped by identity.
   */
  merged(): LocatedGraph {
    const graph = emptyGraph();
    const parentKeys = new Set<string>();
    const extendedKeys = new Set<string>();
    for (const config of this.collection.configs.values()) {
      if (config.useContainerKey !== undefined) parentKeys.add(config.useContainerKey);
      for (const link of config.extendsLinks ?? []) extendedKeys.add(link.key);
    }
    for (const entry of this.collection.discovery) {
      if (isRejected(entry)) {
        throw entry.reason === 'failed' ? entry.error : shapeError(this.syntax, entry.node);
      }
      const key = entry.containerKey ?? '';
      if (entry.type === 'builder') {
        if (parentKeys.has(key)) continue;
        if (!positionsOfCall(this.syntax, entry.node, graph)) throw shapeError(this.syntax, entry.node);
        this.stampCall(graph, entry.node, false);
        this.build(graph, entry);
        continue;
      }
      const owner = parentOf<ts.Node>(this.syntax, entry.node);
      if (owner === undefined || !this.syntax.is(owner, 'VariableDeclaration') || extendedKeys.has(key)) continue;
      const partialGraph: LocatedGraph = { containerId: entry.name, nodes: new Map(), roots: [], errors: [] };
      this.build(partialGraph, entry);
      if (partialGraph.errors && partialGraph.errors.length > 0) {
        if (!graph.errors) graph.errors = [];
        graph.errors.push(...partialGraph.errors);
      }
    }
    this.resolve(graph, true);
    return graph;
  }

  /** Where the call sits. The merged graph spans several files, so it names none. */
  private stampCall(graph: LocatedGraph, node: ts.CallExpression, withFile = true): void {
    const { start, end } = this.syntax.spanOf(node);
    graph.defineBuilderConfigStart = start;
    graph.defineBuilderConfigIdentityOffset = start - crlfBefore(this.syntax.fullTextOf(this.syntax.sourceFileOf(node)), start);
    graph.defineBuilderConfigEnd = end;
    if (withFile) graph.sourceFileName = this.syntax.fileNameOf(this.syntax.sourceFileOf(node)).replace(/\\/g, '/');
  }

  /** Parses one config into `graph`, takes its parent tokens and remembers its capture sites. */
  private build(graph: LocatedGraph, config: ConfigGraph): void {
    this.parseInto(graph, config, new Set([config.containerKey ?? '']));
    this.attachParent(graph, config);
    rememberCaptureSites(graph, this.env.table);
  }

  private parentGraphOf(parent: ConfigGraph): LocatedGraph {
    const key = parent.containerKey ?? '';
    const cached = this.parentGraphs.get(key);
    if (cached) return cached;
    const graph: LocatedGraph = { containerId: parent.containerName ?? parent.name, nodes: new Map(), roots: [] };
    // Set before the build: a parent chain that loops reuses the graph under construction.
    this.parentGraphs.set(key, graph);
    this.build(graph, parent);
    return graph;
  }

  private attachParent(graph: LocatedGraph, config: ConfigGraph): void {
    if (config.useContainerRef === null) return;
    if (config.useContainerKind === 'config' && config.useContainerKey !== undefined) {
      const parent = this.collection.configs.get(config.useContainerKey);
      if (parent) this.parentResolver.extractFromConfig(parent, graph);
      return;
    }
    if (config.useContainerKind === 'declared') {
      this.parentResolver.extractFromDeclaredTokens(config.legacyParentEntries, graph);
    }
  }

  /**
   * Replays one config the way the legacy parser built a graph: extended partials first, then the
   * config's own injections, then `useContainer`, then (for a host only) the optimization block.
   * `fold` is given for a partial folded into its host: the graph keeps the host's name, id and key.
   */
  private parseInto(graph: LocatedGraph, config: ConfigGraph, active: Set<string>, fold?: Fold): void {
    const merge = fold !== undefined;
    const configArg = configObject(this.syntax, config);
    if (!configArg) return;

    if (!merge) {
      graph.containerName = config.containerName;
      graph.containerId = config.containerName
        ?? HashUtils.generateContainerId(
          basename(this.syntax.fileNameOf(config.sourceFile), '.ts'),
          this.syntax.spanOf(config.node).start,
          this.syntax.textOf(config.node),
        );
      graph.containerKey = config.containerKey;
    }

    // The inputs of a host come first: a registration of its own or of a folded partial finds them, never the reverse.
    if (!merge) this.addScopeInputs(graph, config);

    for (const link of config.extendsLinks ?? []) {
      const partial = this.collection.configs.get(link.key);
      if (!partial || active.has(link.key)) continue;
      active.add(link.key);
      // The text of an `extends` list is in scope in its own file only: from another file, the list itself is read.
      const reach = fold !== undefined && config.sourceFile !== fold.host ? `${fold.binding}.extends[${link.index}]` : link.binding;
      this.parseInto(graph, partial, active, { binding: reach, host: fold?.host ?? config.sourceFile });
      active.delete(link.key);
    }

    this.replayInjections(graph, config, fold?.binding, merge);

    // What a folded partial expects from its host, in fold order (nested partials were folded above).
    if (merge && config.expectedExternalTokens && config.expectedExternalTokens.size > 0) {
      graph.expectedExternalTokens ??= new Set();
      for (const tokenId of config.expectedExternalTokens) graph.expectedExternalTokens.add(tokenId);
    }

    if (propertyAssignment(this.syntax, configArg, 'useContainer')) {
      if (!graph.legacyContainers) graph.legacyContainers = [];
      if (!graph.parentProvidedTokens) graph.parentProvidedTokens = new Set();
      if (config.useContainerRef !== null) graph.legacyContainers.push(config.useContainerRef);
    }

    // A merged partial keeps the host optimization. ADR006 lines 9-14.
    if (merge) return;
    graph.optimizationMode = config.optimizationMode;
    graph.publicRoots = config.publicRoots;
    graph.publicMultiRoots = config.publicMultiRoots;
    graph.eagerRoots = config.eagerRoots;
    graph.runtimeProfile = config.runtimeProfile;
    graph.initializationConcurrency = config.initializationConcurrency;
    if (config.optimizationErrors && config.optimizationErrors.length > 0) {
      if (!graph.errors) graph.errors = [];
      graph.errors.push(...config.optimizationErrors);
    }
    const closed = closedModeDiagnostics(
      graph.optimizationMode,
      this.env.validation,
      opaqueFactoryNames(graph),
      configArg,
      config.sourceFile,
    );
    if (closed.length > 0) {
      if (!graph.errors) graph.errors = [];
      graph.errors.push(...closed);
    }
  }

  /**
   * One node per scope input: a `value` singleton the scope reads from its values (`inputSlot`), borrowed (never
   * disposed), with no expression and no provider. A token a registration also provides never reaches here: the
   * collector refused that input.
   */
  private addScopeInputs(graph: LocatedGraph, config: ConfigGraph): void {
    if (!config.scopeInputs || config.scopeInputs.length === 0) return;
    const { table } = this.env;
    graph.scopeInputs = config.scopeInputs.map((input) => {
      const copy = { ...input };
      const node = table.scopeInputNode(input);
      if (node) table.recordScopeInput(copy, node);
      return copy;
    });
    for (const input of config.scopeInputs) {
      const definition: ServiceDefinition = {
        tokenId: input.tokenId,
        type: 'value',
        lifecycle: 'singleton',
        isInterfaceToken: true,
        ownership: 'borrowed',
        inputSlot: input.slot,
      };
      const inputNode = table.scopeInputNode(input);
      if (inputNode) table.record(definition, { registrationNode: inputNode });
      this.addToGraph(false, input.tokenId, { service: definition, dependencies: [] }, graph);
    }
  }

  private replayInjections(
    graph: LocatedGraph,
    config: ConfigGraph,
    binding: string | undefined,
    merge: boolean,
  ): void {
    const elements = injectionElements(this.syntax, config);
    const byNode = infosByNode(config);
    const rejected = config.rejectedInjections ?? [];
    elements.forEach((element, index) => {
      const range = this.syntax.spanOf(element);
      const inside = rejected.filter((candidate) => {
        const { start } = this.syntax.spanOf(candidate.node);
        return start >= range.start && start < range.end;
      });
      const first = inside[0];
      if (first) {
        // A spread in a partial is only an error once the partial is folded into a host.
        if (this.syntax.is(first.node, 'SpreadElement') && binding === undefined) return;
        if (!graph.errors) graph.errors = [];
        graph.errors.push(...inside);
        // An unknown key refuses the build but not the registration: it is replayed, so its dependents are not reported missing.
        if (inside.some((candidate) => !isRegistrationKeyNode(this.syntax, candidate.node, element))) return;
      }
      if (!isKind(this.syntax, element, 'ObjectLiteralExpression')) return;
      const info = byNode.get(element);
      if (info) this.replay(info, element, graph, { binding, index, merge });
    });
  }

  private sourceFileOf(node: ts.Node): SourceFileRef {
    return this.syntax.sourceFileOf(node);
  }

  private initializerOf(property: ts.PropertyAssignment): ts.Expression {
    return child<ts.Expression>(this.syntax, property, 'initializer') as ts.Expression;
  }

  private pushError(graph: LocatedGraph, error: LocatedError): void {
    if (!graph.errors) graph.errors = [];
    graph.errors.push(error);
  }

  /** The registration, built the way the legacy parser built it for this type and host. */
  private replay(info: InjectionInfo, obj: ts.ObjectLiteralExpression, graph: LocatedGraph, site: ReplaySite): void {
    const { binding, index, merge } = site;
    const partialRead = partialReadOf(site);
    const collected = info.definition;
    const { tokenId } = collected;
    const { isMulti, isScoped, tokenText } = info;

    if (collected.type === 'alias') {
      this.replayAlias(info, obj, graph, site);
      return;
    }

    if (collected.type === 'value') {
      if (this.emitMixedMultiError(isMulti, tokenId, tokenText, obj, graph)) return;
      const definition: ServiceDefinition = {
        tokenId,
        type: 'value',
        lifecycle: 'singleton',
        isInterfaceToken: collected.isInterfaceToken === true,
        isValueToken: collected.isValueToken,
        valueSource: collected.valueSource,
        valueOrigin: collected.valueOrigin,
        tokenType: collected.tokenType,
        // A direct useValue is hoisted once. A partial reads the property from the expression written in `extends`.
        valueCapture: !binding && merge ? undefined : valueCaptureFor(graph.containerKey, index, binding),
        valueCaptureRead: binding ? true : undefined,
        partialRead,
        ownership: collected.ownership,
        isScoped,
      };
      this.remember(definition, obj, collected, 'none');
      this.addToGraph(isMulti, tokenId, { service: definition, dependencies: [] }, graph);
      return;
    }

    if (collected.type === 'factory') {
      if (this.emitMixedMultiError(isMulti, tokenId, tokenText, obj, graph)) return;
      if (this.emitDuplicate(graph, info, obj)) return;
      const definition: ServiceDefinition = {
        tokenId,
        tokenLocalName: collected.tokenLocalName,
        tokenBinding: collected.tokenBinding,
        tokenType: collected.tokenType,
        type: 'factory',
        lifecycle: collected.lifecycle,
        isInterfaceToken: collected.isInterfaceToken === true,
        isValueToken: collected.isValueToken === true,
        factorySource: collected.factorySource,
        factoryOrigin: collected.factoryOrigin,
        factoryBindings: collected.factoryBindings,
        factoryUnbound: collected.factoryUnbound,
        partialRead,
        isScoped,
        isAsync: collected.isAsync,
        isDisposable: collected.isDisposable,
        isAsyncDisposable: collected.isAsyncDisposable,
        symbolDisposer: collected.symbolDisposer,
        factoryDependencies: collected.factoryDependencies,
        factoryParameterless: collected.factoryParameterless,
        opaque: collected.opaque,
        ownership: collected.ownership,
      };
      this.remember(definition, obj, collected, 'token');
      for (const warning of info.warnings ?? []) this.pushError(graph, warning);
      this.addToGraph(isMulti, tokenId, { service: definition, dependencies: declaredFactoryEdges(definition) }, graph);
      return;
    }

    // explicit / autowire
    if (!this.env.table.implementationSymbol(collected)) return;
    if (this.emitMixedMultiError(isMulti, tokenId, tokenText, obj, graph)) return;
    if (this.emitDuplicate(graph, info, obj)) return;

    const tokenProperty = propertyAssignment(this.syntax, obj, 'token');
    const providerProperty = propertyAssignment(this.syntax, obj, 'provider');
    if (collected.type === 'explicit' && tokenProperty && providerProperty) {
      const token = this.initializerOf(tokenProperty);
      const provider = this.initializerOf(providerProperty);
      if (collected.isInterfaceToken) this.validateTypeCompatibility(token, provider, obj, graph);
      else this.validateAbstractShape(token, provider, obj, graph);
    }

    const definition: ServiceDefinition = {
      tokenId,
      type: collected.type,
      partialRead,
      lifecycle: collected.lifecycle,
      isInterfaceToken: collected.isInterfaceToken === true,
      isScoped,
      isDisposable: collected.isDisposable,
      isAsyncDisposable: collected.isAsyncDisposable,
      symbolDisposer: collected.symbolDisposer,
      implementationLocalName: collected.implementationLocalName,
      tokenLocalName: collected.tokenLocalName,
      implementationBinding: collected.implementationBinding,
      tokenBinding: collected.tokenBinding,
    };
    this.remember(definition, obj, collected, 'both');
    this.addToGraph(isMulti, tokenId, { service: definition, dependencies: [] }, graph);
  }

  /**
   * An alias is a node of its own, with no provider and no state: it reads its target. The value of the target must be
   * the value of the token (the same refusal as the diagnostics, with the same text). Its only dependency is added once
   * every registration is known, when the dependencies are resolved.
   */
  private replayAlias(info: InjectionInfo, obj: ts.ObjectLiteralExpression, graph: LocatedGraph, site: ReplaySite): void {
    const collected = info.definition;
    const { tokenText, isScoped } = info;
    const partialRead = partialReadOf(site);
    const { tokenId } = collected;
    if (this.emitMixedMultiError(false, tokenId, tokenText, obj, graph)) return;
    if (this.emitDuplicate(graph, info, obj)) return;
    const tokenProperty = propertyAssignment(this.syntax, obj, 'token');
    const targetProperty = propertyAssignment(this.syntax, obj, 'useExisting');
    if (tokenProperty && targetProperty) {
      const mismatch = aliasTypeMismatch(this.syntax, this.env.semantics, this.env.tokens, this.initializerOf(tokenProperty), this.initializerOf(targetProperty));
      if (mismatch) {
        this.pushError(graph, {
          type: 'type-mismatch',
          message: aliasMismatchMessage(mismatch),
          node: obj,
          sourceFile: this.sourceFileOf(obj),
          context: { reason: 'provider-type' },
        });
      }
    }
    const definition: ServiceDefinition = {
      tokenId,
      tokenLocalName: collected.tokenLocalName,
      tokenBinding: collected.tokenBinding,
      tokenType: collected.tokenType,
      type: 'alias',
      // A filler nobody reads: an alias is a singleton of nothing.
      lifecycle: 'singleton',
      isInterfaceToken: collected.isInterfaceToken === true,
      aliasTarget: collected.aliasTarget,
      partialRead,
      isScoped,
    };
    this.remember(definition, obj, collected, 'token');
    this.addToGraph(false, tokenId, { service: definition, dependencies: [] }, graph);
  }

  /** An alias of a multi token is refused: a multi token is read with resolveAll, and an alias answers one object. */
  private refuseMultiAliases(graph: LocatedGraph): void {
    if (!graph.multiNodes) return;
    for (const node of graph.nodes.values()) {
      const target = node.service.aliasTarget;
      if (node.service.type !== 'alias' || !target || !graph.multiNodes.has(target.tokenId)) continue;
      const registration = this.registrationOf(node.service);
      const anchor = isKind(this.syntax, registration, 'ObjectLiteralExpression')
        ? propertyAssignment(this.syntax, registration, 'token')
        : undefined;
      this.pushError(graph, {
        type: 'unsupported',
        code: 'NEO_MULTI_REQUIRES_RESOLVE_ALL',
        message: `NEO_MULTI_REQUIRES_RESOLVE_ALL: alias '${getSimpleName(node.service.tokenId)}' targets the multi token '${getSimpleName(target.tokenId)}'; an alias answers one object, use resolveAll on the target.`,
        node: anchor ?? registration,
        sourceFile: this.sourceFileOf(registration),
      });
    }
  }

  private emitDuplicate(graph: LocatedGraph, info: InjectionInfo, obj: ts.ObjectLiteralExpression): boolean {
    if (!graph.nodes.has(info.definition.tokenId) || info.isScoped) return false;
    this.pushError(graph, {
      type: 'duplicate',
      message: `Duplicate registration: '${info.tokenText}' is already registered.`,
      node: obj,
      sourceFile: this.sourceFileOf(obj),
    });
    return true;
  }

  /** Keeps the node of a registration beside the definition built from `collected`, with the symbols that definition names. */
  private remember(
    definition: ServiceDefinition,
    registration: ts.Node,
    collected: ServiceDefinition,
    symbols: 'none' | 'token' | 'both',
  ): void {
    const { table } = this.env;
    if (collected.typeLabel !== undefined) definition.typeLabel = collected.typeLabel;
    if (collected.unionTypeLabel) definition.unionTypeLabel = true;
    table.record(definition, {
      registrationNode: registration,
      ...(symbols === 'both' ? { implementationSymbol: table.implementationSymbol(collected) } : {}),
      ...(symbols === 'none' ? {} : { tokenSymbol: table.tokenSymbol(collected) }),
    });
  }

  /** The node of a registration the adapter built: always recorded before the service reaches the graph. */
  private registrationOf(service: ServiceDefinition): ts.Node {
    const node = this.env.table.registrationNode(service);
    if (!node) throw new Error(`no registration node is known for '${service.tokenId}'`);
    return node;
  }

  /** The plain facts of a registration: its classes and where it sits. The generator reads them, not the compiler objects. */
  private stampPlainFacts(service: ServiceDefinition): void {
    const { table } = this.env;
    const implementationSymbol = table.implementationSymbol(service);
    const tokenSymbol = table.tokenSymbol(service);
    const registrationNode = this.registrationOf(service);
    const written = isKind(this.syntax, registrationNode, 'ObjectLiteralExpression') ? registrationNode : undefined;
    const property = written && propertyAssignment(this.syntax, written, 'token');
    const provider = (written && propertyAssignment(this.syntax, written, 'provider')) ?? property;
    if (implementationSymbol) {
      service.implementationClass = this.classOf(implementationSymbol, service, service.implementationBinding);
      service.implementationBinding ??= this.memberTextOf(service, service.implementationClass, provider);
    }
    if (tokenSymbol) {
      service.tokenClass = this.classOf(tokenSymbol, service, service.tokenBinding);
      service.tokenBinding ??= this.memberTextOf(service, service.tokenClass, property);
    }
    service.registrationOrigin = originOf(this.syntax, registrationNode);
    if (property) service.tokenPropertyOrigin = originOf(this.syntax, property);
  }

  /** `db.Pool`, for a class no import gives: the file of the container binds `db`, so the member is read as it is written. */
  private memberTextOf(service: ServiceDefinition, reference: ClassReference, property: ts.PropertyAssignment | undefined): string | undefined {
    if (service.partialRead !== undefined || !reference.unimportable || property === undefined) return undefined;
    const written = this.initializerOf(property);
    let root: ts.Node | undefined = written;
    while (root && this.syntax.is(root, 'PropertyAccessExpression')) root = child<ts.Node>(this.syntax, root, 'expression');
    return root !== undefined && root !== written && this.syntax.is(root, 'Identifier') ? this.syntax.textOf(written) : undefined;
  }

  /** The class of a registration. The file of the container reads a class it binds by that name: how to import it is not asked. */
  private classOf(symbol: SymbolRef, service: ServiceDefinition, binding: string | undefined): ClassReference {
    return service.partialRead === undefined && binding !== undefined ? this.classes.of(symbol) : this.classImports.of(symbol);
  }

  private addToGraph(isMulti: boolean, tokenId: TokenId, node: DependencyNode, graph: LocatedGraph): void {
    this.stampPlainFacts(node.service);
    stampRegistration(this.syntax, node.service, this.registrationOf(node.service), graph.containerKey, this.env.root);
    if (isMulti) {
      if (!graph.multiNodes) graph.multiNodes = new Map();
      const existing = graph.multiNodes.get(tokenId) ?? [];
      existing.push(node);
      graph.multiNodes.set(tokenId, existing);
    } else {
      graph.nodes.set(tokenId, node);
    }
  }

  /**
   * Emits an error if a token is registered both with and without `multi: true`,
   * counting what the extended partials registered before.
   *
   * @returns true if an error was emitted (caller should return early), false otherwise.
   */
  private emitMixedMultiError(
    isMulti: boolean,
    tokenId: TokenId,
    tokenText: string,
    obj: ts.ObjectLiteralExpression,
    graph: LocatedGraph,
  ): boolean {
    const message = `Token '${tokenText}' is registered both with and without 'multi: true'. All registrations for a token must consistently use multi: true or not at all.`;
    const mixed = isMulti ? graph.nodes.has(tokenId) : graph.multiNodes?.has(tokenId) === true;
    if (!mixed) return false;
    const alias = isMulti
      ? graph.nodes.get(tokenId)?.service.type === 'alias'
      : propertyAssignment(this.syntax, obj, 'useExisting') !== undefined;
    const context = { tokenText: tokenId, reason: alias ? 'mixed-multi-alias' as const : 'mixed-multi' as const };
    this.pushError(graph, { type: 'duplicate', message, node: obj, sourceFile: this.sourceFileOf(obj), context });
    return true;
  }

  /** Type compatibility between an interface token and its explicit provider. */
  private validateAbstractShape(
    tokenNode: ts.Expression,
    providerNode: ts.Expression,
    registrationNode: ts.Node,
    graph: LocatedGraph,
  ): void {
    const mismatch = abstractTokenMismatch(this.syntax, this.env.semantics, tokenNode, providerNode);
    if (!mismatch) return;
    this.pushError(graph, {
      type: 'type-mismatch',
      message: aliasMismatchMessage(mismatch),
      node: registrationNode,
      sourceFile: this.sourceFileOf(registrationNode),
      context: { reason: 'provider-type' },
    });
  }

  private validateTypeCompatibility(
    tokenNode: ts.Node,
    providerNode: ts.Node,
    registrationNode: ts.Node,
    graph: LocatedGraph,
  ): void {
    const { semantics, tokens } = this.env;
    let tokenType: TypeRef | undefined;

    // Resolve tokenNode to the actual call expression
    let resolvedTokenNode = tokenNode;
    if (isIn(this.syntax, tokenNode, 'Expression')) {
      const resolved = tokens.resolveToInitializer(tokenNode);
      if (resolved) resolvedTokenNode = resolved;
    }

    if (isIn(this.syntax, resolvedTokenNode, 'Expression') && tokens.isUseInterfaceCall(resolvedTokenNode)) {
      const typeArgs = children<ts.TypeNode>(this.syntax, resolvedTokenNode, 'typeArguments');
      if (typeArgs.length > 0) tokenType = semantics.typeFromTypeNode(typeArgs[0]);
    } else if (isIn(this.syntax, tokenNode, 'Expression')) {
      tokenType = TokenResolverService.publishedInterfaceToken(tokens, tokenNode)?.type;
    }
    if (!tokenType) return;

    const providerType = semantics.typeAt(providerNode);
    const constructSignatures = semantics.signaturesOf(providerType, 'construct');
    const providerInstanceType = constructSignatures[0] !== undefined ? semantics.returnTypeOf(constructSignatures[0]) : providerType;
    if (!providerInstanceType) return;

    const refusal = providerRefusal(this.syntax, semantics, providerInstanceType, tokenType);
    if (!refusal) return;
    this.pushError(graph, {
      type: 'type-mismatch',
      message: aliasMismatchMessage({
        ...refusal,
        expected: semantics.typeText(tokenType),
        actual: semantics.typeText(providerInstanceType),
      }),
      node: registrationNode,
      sourceFile: this.sourceFileOf(registrationNode),
      context: { reason: 'provider-type' },
    });
  }

  /**
   * Resolves dependencies for all nodes in the graph. Factory and constructor edges exist.
   * ADR006 lines 21-24. Do not drop nodes here.
   */
  private resolve(graph: LocatedGraph, capture: boolean): void {
    this.dependencyResolver.resolveAll(graph);
    if (graph.multiNodes) {
      for (const nodes of graph.multiNodes.values()) {
        for (const node of nodes) this.dependencyResolver.resolve(node, graph);
      }
    }
    this.refuseMultiAliases(graph);
    assignRetention(graph);
    sealOpenParent(graph);
    if (!capture) return;
    const validator = new DisposableTransientCaptureValidator(this.syntax, this.env.validation, this.env.table);
    const captured = validator.validateGraph(graph, () => this.parentResolver.ancestorNodes(graph));
    if (captured.length === 0) return;
    if (!graph.errors) graph.errors = [];
    graph.errors.push(...captured);
  }
}

/** One graph per builder of the collection, parents included. */
export function graphsFromSnapshot(syntax: Syntax, env: AdapterEnv, collection: ConfigCollection): LocatedGraph[] {
  return new GraphAdapter(syntax, env, collection).graphs();
}

/** The single merged graph `Analyzer.extract()` returns. */
export function mergedGraphFromSnapshot(syntax: Syntax, env: AdapterEnv, collection: ConfigCollection): LocatedGraph {
  return new GraphAdapter(syntax, env, collection).merged();
}
