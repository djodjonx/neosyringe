import type { Node, ObjectLiteralExpression, SourceFile } from 'typescript';
import { DependencyGraph, DependencyNode, DiagnosticReason, TokenId } from '../analyzer/types';
import { getSimpleName } from '../analyzer/utils/TokenUtils';
import {
  MULTI_ONLY_CODE,
  MULTI_ONLY_REASON,
  consumerNameOf,
  multiOnlyParameterMessage,
  requiredClassEdges,
} from '../analyzer/shared/multiOnlyParameter';
import { TSContext } from '../TSContext';
import { cycleEdges, cycleGroups, type CycleMember } from './cycleSearch';

/**
 * Represents a validation error found in the dependency graph.
 */
export interface GraphValidationError {
  /** Type of validation error */
  type: 'missing' | 'duplicate' | 'cycle' | 'unsupported';
  /** Stable code for missing providers, cycles and a multi-only constructor parameter. */
  code?: 'NEO_MISSING_PROVIDER' | 'NEO_CYCLE' | 'NEO_MULTI_REQUIRES_RESOLVE_ALL';
  /** Which cause of the code this is, for the fix hint. */
  reason?: DiagnosticReason;
  /** The tokens from the consumer to the cause (`NEO_MULTI_REQUIRES_RESOLVE_ALL`). */
  chain?: string[];
  /** Human-readable error message */
  message: string;
  /** The AST node where the error occurred (for positioning in IDE) */
  node: Node;
  /** The source file containing the error */
  sourceFile: SourceFile;
  /** The token/service that has the error */
  tokenId: TokenId;
  /** The missing dependency (for 'missing' type) */
  dependencyId?: TokenId;
}

/**
 * Result of graph validation.
 */
export interface GraphValidationResult {
  /** Whether the graph is valid (no errors) */
  valid: boolean;
  /** List of all validation errors found */
  errors: GraphValidationError[];
}

/**
 * Validates the dependency graph for correctness.
 * Detects circular dependencies, missing bindings, and duplicates.
 */
export class GraphValidator {
  /**
   * Validates the graph structure and returns all errors found.
   * Does not throw - collects all errors for display.
   *
   * @param graph - The dependency graph to validate.
   * @returns Validation result with all errors.
   */
  public validateAll(graph: DependencyGraph): GraphValidationResult {
    const errors: GraphValidationError[] = [];

    // Get tokens provided by parent container (if any)
    const parentTokens = graph.parentProvidedTokens ?? new Set<TokenId>();

    // 1. Check for Duplicate Registrations (local token already in parent)
    for (const [nodeId, node] of this.registrationNodes(graph)) {
      if (parentTokens.has(nodeId)) {
        // Allow if scoped: true (intentional override)
        if (node.service.isScoped) {
          continue;
        }
        errors.push({
          type: 'duplicate',
          message: `Duplicate registration: '${getSimpleName(nodeId)}' is already registered in the parent container. Use 'scoped: true' to override.`,
          node: node.service.registrationNode,
          sourceFile: node.service.registrationNode.getSourceFile(),
          tokenId: nodeId,
        });
      }
    }

    // 2. Check for Missing Dependencies
    for (const [nodeId, node] of this.registrationNodes(graph)) {
      for (const depId of node.dependencies) {
        // Check if dependency is provided locally OR by parent
        const isProvidedLocally = graph.nodes.has(depId) || (graph.multiNodes?.has(depId) ?? false);
        const isProvidedByParent = parentTokens.has(depId);
        const isOptional = node.optionalDependencies?.has(depId) ?? false;

        if (!isProvidedLocally && !isProvidedByParent && !isOptional) {
          errors.push({
            type: 'missing',
            code: 'NEO_MISSING_PROVIDER',
            message: `Missing injection: '${getSimpleName(depId)}' required by '${getSimpleName(nodeId)}' is not registered.`,
            node: node.service.registrationNode,
            sourceFile: node.service.registrationNode.getSourceFile(),
            tokenId: nodeId,
            dependencyId: depId,
          });
        }
      }
    }

    // Also check multi-nodes for missing dependencies
    if (graph.multiNodes) {
      for (const [tokenId, nodes] of graph.multiNodes) {
        for (const node of nodes) {
          for (const depId of node.dependencies) {
            const isProvidedLocally = graph.nodes.has(depId) || (graph.multiNodes?.has(depId) ?? false);
            const isProvidedByParent = parentTokens.has(depId);
            const isOptional = node.optionalDependencies?.has(depId) ?? false;
            if (!isProvidedLocally && !isProvidedByParent && !isOptional) {
              errors.push({
                type: 'missing',
                code: 'NEO_MISSING_PROVIDER',
                message: `Missing injection: '${getSimpleName(depId)}' required by multi-registration '${getSimpleName(tokenId)}' is not registered.`,
                node: node.service.registrationNode,
                sourceFile: node.service.registrationNode.getSourceFile(),
                tokenId,
                dependencyId: depId,
              });
            }
          }
        }
      }
    }

    this.collectMultiOnlyParameters(graph, errors);
    this.collectCycles(graph, errors);

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * A required constructor parameter of a token that only has `multi` registrations here would be written `undefined`.
   * The error sits on the `token` property of the consumer, else on its registration. A token the parent also provides
   * and a token with a single registration are not multi-only.
   */
  private collectMultiOnlyParameters(graph: DependencyGraph, errors: GraphValidationError[]): void {
    const multiNodes = graph.multiNodes;
    if (!multiNodes || multiNodes.size === 0) return;
    const parentTokens = graph.parentProvidedTokens ?? new Set<TokenId>();
    const consumers: Array<[TokenId, DependencyNode]> = [...this.registrationNodes(graph)];
    for (const [tokenId, nodes] of multiNodes) {
      for (const node of nodes) consumers.push([tokenId, node]);
    }
    for (const [nodeId, node] of consumers) {
      for (const edge of requiredClassEdges(node.service)) {
        const multiOnly = multiNodes.has(edge.tokenId) && !graph.nodes.has(edge.tokenId) && !parentTokens.has(edge.tokenId);
        if (!multiOnly) continue;
        const consumer = consumerNameOf(node.service);
        const registration = node.service.registrationNode;
        errors.push({
          type: 'unsupported',
          code: MULTI_ONLY_CODE,
          reason: MULTI_ONLY_REASON,
          message: multiOnlyParameterMessage(consumer, edge.paramName, edge.tokenId),
          node: tokenPropertyOf(registration) ?? registration,
          sourceFile: registration.getSourceFile(),
          tokenId: nodeId,
          dependencyId: edge.tokenId,
          chain: [consumer, getSimpleName(edge.tokenId)],
        });
      }
    }
  }

  /** Every registration. Pruning must not hide a cycle or a missing provider. ADR006 line 21. */
  private registrationNodes(graph: DependencyGraph): Map<TokenId, DependencyNode> {
    return graph.nodes;
  }

  /**
   * Validates the graph and throws on the first error found.
   * Useful in test assertions and simple CLI contexts.
   * For collecting all errors, use validateAll().
   */
  public validate(graph: DependencyGraph): void {
    const result = this.validateAll(graph);
    if (!result.valid && result.errors.length > 0) {
      throw new Error(result.errors[0].message);
    }
  }

  private collectCycles(graph: DependencyGraph, errors: GraphValidationError[]): void {
    const located = new Map<string, { tokenId: string; name: string; node: Node; sourceFile: SourceFile }>();
    const members: CycleMember[] = [];
    const multiTokens = new Set<string>();
    const add = (tokenId: string, node: DependencyNode, multiIndex?: number): void => {
      const stamped = node.service.registrationId;
      const id = stamped && stamped.length > 0
        ? stamped
        : multiIndex === undefined ? tokenId : `multi:${tokenId}:${multiIndex}`;
      members.push({ id, tokenId, dependencies: node.dependencies });
      located.set(id, {
        tokenId,
        name: getSimpleName(tokenId),
        node: node.service.registrationNode,
        sourceFile: node.service.registrationNode.getSourceFile(),
      });
      if (multiIndex !== undefined) multiTokens.add(tokenId);
    };
    for (const [tokenId, node] of graph.nodes) add(tokenId, node);
    if (graph.multiNodes) {
      for (const [tokenId, nodes] of graph.multiNodes) {
        nodes.forEach((node, index) => add(tokenId, node, index));
      }
    }
    const edges = cycleEdges(members);
    const { reports } = cycleGroups(edges, (id) => located.get(id)?.tokenId ?? id, multiTokens);
    for (const report of reports) {
      // The anchor is the back-edge source: the last id before the repeated start.
      const anchorId = report.ids[report.ids.length - 2];
      const anchor = anchorId === undefined ? undefined : located.get(anchorId);
      if (!anchor) throw new Error(`NeoSyringe internal error: cycle anchor '${String(anchorId)}' is not a registration`);
      const names = report.ids.map((id) => located.get(id)?.name ?? getSimpleName(id));
      errors.push({
        type: 'cycle',
        code: 'NEO_CYCLE',
        message: `Circular dependency detected: ${names.join(' -> ')}`,
        node: anchor.node,
        sourceFile: anchor.sourceFile,
        tokenId: anchor.tokenId,
      });
    }
  }

}

/** The `token` property of a registration written as an object literal. */
function tokenPropertyOf(registration: Node): Node | undefined {
  const ts = TSContext.ts;
  if (!ts.isObjectLiteralExpression(registration)) return undefined;
  let found: Node | undefined;
  for (const property of (registration as ObjectLiteralExpression).properties) {
    if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === 'token') found = property;
  }
  return found;
}
