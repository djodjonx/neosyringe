import type { BorrowedRegistration, ClassReference, ConfigGraph, LocatedGraph, DependencyNode, ServiceDefinition, TokenId } from '../types';
import type { DeclaredEntry } from '../shared/plainFacts';
import type { SymbolRef } from '../../compiler';
import { exportedRootIds } from '../parsers/ConfigParser';
import type { CompilerTableWriter } from '../compilerTable';

/**
 * Resolves parent container tokens and manages container hierarchy.
 *
 * This service handles the extraction of tokens from parent containers,
 * supporting both:
 * - NeoSyringe containers (defineBuilderConfig/definePartialConfig)
 * - Legacy containers (declareContainerTokens)
 *
 * It also handles transitive parent token inheritance (parent's parent tokens).
 *
 * @example
 * ```typescript
 * const resolver = new ParentContainerResolver((parent) => buildParentGraph(parent));
 *
 * const graph: LocatedGraph = { ... };
 * resolver.extractFromConfig(parentConfig, graph);
 *
 * // graph.parentProvidedTokens now contains all tokens from the parent
 * ```
 */
export class ParentContainerResolver {
  constructor(
    /** Builds the unresolved graph of a parent config from the snapshot. The same parent may be asked for many times. */
    private parentGraphOf: (parent: ConfigGraph) => LocatedGraph,
    private readonly table: CompilerTableWriter,
    /** The plain reference of a class of a declared entry. */
    private readonly referenceOf: (symbol: SymbolRef) => ClassReference,
    /** The class of a registration of a parent, as another file imports it. */
    private readonly importedClassOf: (service: ServiceDefinition, symbol: SymbolRef) => ClassReference,
    private resolveParentGraph?: (graph: LocatedGraph) => void,
  ) {}

  /** Unresolved parent graph. Constructor edges are filled the first time a capture walk needs them. */
  private readonly parentGraphs = new WeakMap<LocatedGraph, LocatedGraph>();
  private readonly resolvedParents = new WeakSet<LocatedGraph>();

  /** Parent registrations, with constructor edges resolved on this call only. */
  ancestorNodes(child: LocatedGraph): DependencyNode[] {
    const nodes: DependencyNode[] = [];
    const seen = new Set<LocatedGraph>();
    let host: LocatedGraph | undefined = child;
    while (host && !seen.has(host)) {
      seen.add(host);
      const parent = this.parentGraphs.get(host);
      if (!parent) break;
      if (!this.resolvedParents.has(parent)) {
        this.resolvedParents.add(parent);
        this.resolveParentGraph?.(parent);
      }
      for (const node of parent.nodes.values()) nodes.push(node);
      if (parent.multiNodes) {
        for (const list of parent.multiNodes.values()) nodes.push(...list);
      }
      host = parent;
    }
    return nodes;
  }

  /**
   * Records a parent class token: its symbol, and beside it the plain reference of that class (same key).
   * The token is the class of the token, else the class of the implementation.
   */
  private recordClassToken(graph: LocatedGraph, tokenId: TokenId, service: ServiceDefinition | undefined): void {
    const symbol = service ? this.table.tokenSymbol(service) ?? this.table.implementationSymbol(service) : undefined;
    if (!service || !symbol) return;
    this.table.recordParentClassToken(graph, tokenId, symbol);
    graph.parentClassTokens ??= new Map();
    graph.parentClassTokens.set(tokenId, this.importedClassOf(service, symbol));
  }

  private linkParent(child: LocatedGraph, parent: LocatedGraph): void {
    this.parentGraphs.set(child, parent);
  }

  /**
   * Takes the tokens of a NeoSyringe parent (defineBuilderConfig/definePartialConfig), found by
   * configuration identity, then those of its own parent (transitive inheritance).
   *
   * @param parent - The collected config named by `useContainer`
   * @param graph - The dependency graph to populate with parent tokens
   */
  extractFromConfig(parent: ConfigGraph, graph: LocatedGraph): void {
    // Ensure parentProvidedTokens is initialized before any sub-call populates it
    if (!graph.parentProvidedTokens) {
      graph.parentProvidedTokens = new Set();
    }

    // Constructor edges stay unresolved until a capture walk needs them.
    const parentGraph = this.parentGraphOf(parent);

    graph.parentProvidedTokens ??= new Set();
    graph.parentResolvableTokens ??= new Set();

    // A closed parent exposes its roots only. ADR006 lines 45-46.
    if (parentGraph.optimizationMode === 'closed') {
      this.copyClosedParent(parentGraph, graph);
      return;
    }

    // Add all parent tokens to parentProvidedTokens. Interface tokens and value
    // tokens (useProperty) also go in parentResolvableTokens: their runtime key
    // is the JSON id (resolveTokenKey), so a child can delegate with
    // this.resolve(tokenId). Bare class tokens match by identity instead; the
    // symbol needed to reference that class from the child's own generated code
    // is captured separately in parentClassTokens (see field doc).
    for (const [tokenId, node] of parentGraph.nodes) {
      // A scope input is the value of one scope, never a service a child can read from its parent.
      if (node.service.inputSlot !== undefined) continue;
      graph.parentProvidedTokens.add(tokenId);
      if (node.service.isInterfaceToken || node.service.isValueToken) {
        graph.parentResolvableTokens.add(tokenId);
      } else {
        this.recordClassToken(graph, tokenId, node.service);
      }
    }

    // Multi registrations are not in nodes. { all: token } keeps that token id.
    if (parentGraph.multiNodes) {
      for (const [tokenId, nodes] of parentGraph.multiNodes) {
        const node = nodes[0];
        graph.parentProvidedTokens.add(tokenId);
        if (node?.service.isInterfaceToken || node?.service.isValueToken) {
          graph.parentResolvableTokens.add(tokenId);
        } else {
          this.recordClassToken(graph, tokenId, node?.service);
        }
      }
    }

    // Also inherit parent's parent tokens (transitive inheritance)
    if (parentGraph.parentProvidedTokens) {
      for (const tokenId of parentGraph.parentProvidedTokens) {
        graph.parentProvidedTokens.add(tokenId);
      }
    }
    if (parentGraph.parentResolvableTokens) {
      for (const tokenId of parentGraph.parentResolvableTokens) {
        graph.parentResolvableTokens.add(tokenId);
      }
    }
    this.table.copyParentClassTokens(parentGraph, graph);
    if (parentGraph.parentClassTokens) {
      graph.parentClassTokens ??= new Map();
      for (const [tokenId, reference] of parentGraph.parentClassTokens) graph.parentClassTokens.set(tokenId, reference);
    }

    // Propagate "needs initialize()" up the chain: a child with no async
    // factories of its own still needs to cascade into a parent that has them
    // (directly, or transitively through the parent's own parent).
    if (this.hasAsyncFactories(parentGraph) || parentGraph.parentHasAsyncInitialize) {
      graph.parentHasAsyncInitialize = true;
    }

    this.recordBorrowed(parentGraph, graph);
    this.linkParent(graph, parentGraph);
  }

  /**
   * Copies only the parent's exported roots. Private registrations stay on the parent.
   * ADR006 lines 45-46.
   */
  private copyClosedParent(parentGraph: LocatedGraph, graph: LocatedGraph): void {
    const exposed = exportedRootIds(parentGraph);
    const allow = new Set<TokenId>([...exposed.single, ...exposed.multi]);
    const take = (tokenId: TokenId, node: DependencyNode | undefined) => {
      if (!allow.has(tokenId)) return;
      graph.parentProvidedTokens?.add(tokenId);
      if (node?.service.isInterfaceToken || node?.service.isValueToken) {
        graph.parentResolvableTokens?.add(tokenId);
        return;
      }
      this.recordClassToken(graph, tokenId, node?.service);
    };
    for (const [tokenId, node] of parentGraph.nodes) take(tokenId, node);
    if (parentGraph.multiNodes) {
      for (const [tokenId, nodes] of parentGraph.multiNodes) take(tokenId, nodes[0]);
    }
    if (this.exposedAsync(parentGraph, allow)) graph.parentHasAsyncInitialize = true;
    this.recordBorrowed(parentGraph, graph, allow);
    this.linkParent(graph, parentGraph);
  }

  /** Async work that a child must cascade into. Pruned providers do not count. */
  private exposedAsync(parentGraph: LocatedGraph, allow: Set<TokenId>): boolean {
    for (const [tokenId, node] of parentGraph.nodes) {
      if (allow.has(tokenId) && node.service.isAsync) return true;
    }
    if (!parentGraph.multiNodes) return false;
    for (const [tokenId, nodes] of parentGraph.multiNodes) {
      if (allow.has(tokenId) && nodes.some((node) => node.service.isAsync)) return true;
    }
    return false;
  }

  /** Records parent registrations borrowed by the child. The container id is the parent key. */
  private recordBorrowed(parentGraph: LocatedGraph, graph: LocatedGraph, allow?: Set<TokenId>): void {
    const containerId = parentGraph.containerKey;
    if (!containerId) return;
    const borrowed: BorrowedRegistration[] = [];
    const push = (node: DependencyNode) => {
      if (allow && !allow.has(node.service.tokenId)) return;
      const registrationId = node.service.registrationId;
      if (!registrationId) return;
      borrowed.push({ registrationId, tokenId: node.service.tokenId, containerId });
    };
    for (const node of parentGraph.nodes.values()) push(node);
    if (parentGraph.multiNodes) {
      for (const nodes of parentGraph.multiNodes.values()) {
        for (const node of nodes) push(node);
      }
    }
    if (borrowed.length === 0) return;
    graph.borrowedRegistrations = [...(graph.borrowedRegistrations ?? []), ...borrowed];
  }

  /** Minimal local check — avoids a reverse dependency on the generator package. */
  private hasAsyncFactories(graph: LocatedGraph): boolean {
    for (const node of graph.nodes.values()) {
      if (node.service.isAsync) return true;
    }
    if (graph.multiNodes) {
      for (const nodes of graph.multiNodes.values()) {
        if (nodes.some((node) => node.service.isAsync)) return true;
      }
    }
    return false;
  }

  /**
   * Takes the tokens of a legacy container declared with declareContainerTokens<{ Token: Type }>().
   *
   * The old container gets a declared class itself. It has no key for any other entry: such a token is only provided,
   * so a `resolve()` of it still reaches the old container, and the analyzer refuses a consumer of it.
   *
   * @param entries - The entries read from the declared type by the collector
   * @param graph - The graph to populate with declared tokens
   */
  extractFromDeclaredTokens(entries: ReadonlyMap<TokenId, DeclaredEntry> | undefined, graph: LocatedGraph): void {
    if (!entries) return;

    graph.parentProvidedTokens ??= new Set();

    for (const [tokenId, entry] of entries) {
      graph.parentProvidedTokens.add(tokenId);
      if (!entry.symbol) continue;
      this.table.recordParentClassToken(graph, tokenId, entry.symbol);
      graph.parentClassTokens ??= new Map();
      graph.parentClassTokens.set(tokenId, this.importedReference(entry.symbol, entry.importedBy));
    }
  }

  /** The reference of the class table, unless another file imports the class by another name or specifier. */
  private importedReference(symbol: SymbolRef, importedBy: DeclaredEntry['importedBy']): ClassReference {
    const reference = this.referenceOf(symbol);
    const own = !importedBy
      || (importedBy.specifier === undefined && importedBy.path === undefined && importedBy.exportedAs === reference.name);
    return own ? reference : { ...reference, unimportable: undefined, ...importedBy };
  }

}
