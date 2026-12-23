import type { ts } from '../shared/plainFacts';
import type { Syntax } from '../../compiler';
import type { DependencyEdge, LocatedGraph, DependencyNode, TokenId } from '../types';
import {
  declaredFactoryEdges,
  providerClassOf,
  providerExpressionOf,
  resolveConstructorSignature,
  unreadableProviderDiagnostic,
} from '../shared/registrationGraph';
import { TokenResolverService } from '../shared/TokenResolverService';
import type { CompilerTable } from '../compilerTable';
import type { Semantics } from '../../compiler';

/** The token ids a constructor parameter of this graph may name: its own registrations and the ones a parent provides. */
function knownTokenIdsOf(graph: LocatedGraph): Set<TokenId> {
  const known = new Set<TokenId>(graph.nodes.keys());
  for (const tokenId of graph.parentProvidedTokens ?? []) known.add(tokenId);
  return known;
}

/**
 * Service for resolving dependencies of services by analyzing constructors.
 *
 * This service extracts constructor parameters and maps them to their corresponding
 * token IDs in the dependency graph. It handles:
 * - Property tokens (primitives bound to specific constructor parameters)
 * - Interface tokens (from useInterface calls)
 * - Class tokens (direct class references)
 *
 * @example
 * ```typescript
 * const resolver = new DependencyResolver(syntax, semantics, tokenResolverService, table);
 *
 * // Resolve all dependencies in a graph
 * resolver.resolveAll(graph);
 *
 * // Resolve dependencies for a single node
 * resolver.resolve(node, graph);
 * ```
 */
export class DependencyResolver {
  constructor(
    private readonly syntax: Syntax,
    private semantics: Semantics,
    private tokenResolverService: TokenResolverService,
    private readonly table: CompilerTable,
  ) {}

  /**
   * Resolves dependencies for all nodes in the dependency graph.
   *
   * Iterates through all service nodes and analyzes their constructors
   * to determine what dependencies they require.
   *
   * @param graph - The dependency graph to process
   *
   * @example
   * ```typescript
   * const graph: LocatedGraph = {
   *   nodes: new Map([
   *     ['UserService', { service: userServiceDef, dependencies: [] }],
   *     ['ILogger', { service: loggerDef, dependencies: [] }]
   *   ]),
   *   // ...
   * };
   *
   * resolver.resolveAll(graph);
   * // Now: graph.nodes.get('UserService').dependencies = ['ILogger']
   * ```
   */
  resolveAll(graph: LocatedGraph): void {
    // Read once for the graph: a set per node is quadratic on a large container.
    const knownTokenIds = knownTokenIdsOf(graph);
    for (const node of graph.nodes.values()) {
      this.resolve(node, graph, knownTokenIds);
    }
    if (!graph.multiNodes) return;
    for (const nodes of graph.multiNodes.values()) {
      for (const node of nodes) {
        if (node.service.type === 'factory') this.applyFactoryEdges(node);
      }
    }
  }

  /**
   * Resolves dependencies for a single service node.
   *
   * Analyzes the constructor of the service's implementation class and:
   * 1. Checks for property tokens (e.g., useProperty<string>(MyClass, 'configPath'))
   * 2. Falls back to type-based resolution for class/interface dependencies
   * 3. Skips factory providers (they handle their own dependencies)
   *
   * @param node - The dependency node to analyze
   * @param graph - The complete dependency graph (for property token lookup)
   *
   * @example
   * ```typescript
   * // Given this service:
   * class UserService {
   *   constructor(
   *     private logger: ILogger,           // Resolves to 'ILogger_abc123'
   *     private apiUrl: string             // Resolves to property token if registered
   *   ) {}
   * }
   *
   * resolver.resolve(userServiceNode, graph);
   * // userServiceNode.dependencies = ['ILogger_abc123', 'PropertyToken:UserService.apiUrl']
   * ```
   */
  resolve(node: DependencyNode, graph: LocatedGraph, knownTokenIds?: Set<TokenId>): void {
    // Factories handle their own dependencies via container.resolve()
    // We don't need to analyze them statically
    // Values are constants with no constructor to analyze
    if (node.service.type === 'factory') {
      this.applyFactoryEdges(node);
      return;
    }
    if (node.service.type === 'value') {
      return;
    }
    // An alias depends on its target alone, whether a registration here or a token a parent provides.
    if (node.service.type === 'alias') {
      const target = node.service.aliasTarget;
      if (!target) return;
      const edge: DependencyEdge = {
        tokenId: target.tokenId,
        paramIndex: 0,
        optional: false,
        multi: graph.multiNodes?.has(target.tokenId) === true,
        origin: 'declared',
      };
      node.service.dependencyEdges = [edge];
      node.dependencies = [target.tokenId];
      return;
    }

    const symbol = this.table.implementationSymbol(node.service);
    if (!symbol) return;

    const reading = providerClassOf(this.syntax, this.semantics, symbol);
    if (reading.kind === 'unreadable') {
      this.refuseUnreadable(node, graph);
      return;
    }
    if (reading.kind === 'none') return;
    const classDecl = reading.node;

    const signature = resolveConstructorSignature(
      this.syntax,
      this.semantics,
      this.tokenResolverService,
      classDecl,
      knownTokenIds ?? knownTokenIdsOf(graph),
    );
    const multiIds = new Set(graph.multiNodes?.keys() ?? []);
    for (const edge of signature.edges) {
      edge.multi = multiIds.has(edge.tokenId);
    }
    node.service.dependencyEdges = signature.edges;
    for (const edge of signature.edges) {
      node.dependencies.push(edge.tokenId);
      if (edge.optional) {
        node.optionalDependencies ??= new Set();
        node.optionalDependencies.add(edge.tokenId);
      }
    }
    if (signature.diagnostics.length === 0) return;
    if (!graph.errors) graph.errors = [];
    const sourceFile = this.syntax.sourceFileOf(classDecl) as ts.SourceFile;
    for (const diagnostic of signature.diagnostics) {
      graph.errors.push({
        type: 'unsupported',
        code: diagnostic.code,
        message: diagnostic.message,
        node: classDecl,
        sourceFile,
      });
    }
  }

  /** A provider whose constructor cannot be read is refused at the `provider`, never built blind. */
  private refuseUnreadable(node: DependencyNode, graph: LocatedGraph): void {
    if (node.service.type !== 'explicit') return;
    const registration = this.table.registrationNode(node.service);
    const provider = registration ? providerExpressionOf(this.syntax, registration) : undefined;
    if (!provider) return;
    const diagnostic = unreadableProviderDiagnostic(this.syntax, provider);
    if (!graph.errors) graph.errors = [];
    graph.errors.push({
      type: 'unsupported',
      code: diagnostic.code,
      message: diagnostic.message,
      node: provider,
      sourceFile: this.syntax.sourceFileOf(provider) as ts.SourceFile,
    });
  }

  private applyFactoryEdges(node: DependencyNode): void {
    node.dependencies = declaredFactoryEdges(node.service);
  }
}
