import type * as ts from 'typescript';
import type { Syntax } from '../../compiler';
import type {
  ConstructorDiagnostic,
  ConstructorSignature,
  DependencyEdge,
  TokenId,
  ServiceDefinition,
} from '../types';
import {
  declaredFactoryEdges,
  providerClassOf,
  providerExpressionOf,
  resolveConstructorSignature,
  unreadableProviderDiagnostic,
} from '../shared/registrationGraph';
import { TokenResolverService } from '../shared/TokenResolverService';

/**
 * Analyzes class constructors and factory functions to extract required dependencies.
 */
export class DependencyAnalyzer {
  constructor(
    private readonly syntax: Syntax,
    private readonly checker: ts.TypeChecker,
    private readonly tokenResolverService: TokenResolverService
  ) {}

  /**
   * Extracts all dependencies required by a service definition.
   * @param definition - Service definition to analyze
   * @param knownTokenIds - Optional set of registered token IDs. When provided,
   *   constructor params whose PropertyToken (PropertyToken:ClassName.paramName)
   *   is present in this set are resolved to that property token ID instead of
   *   the bare TypeScript type. This prevents false-positive "missing dependency"
   *   errors for primitive params covered by useProperty registrations.
   */
  getRequiredDependencies(
    definition: ServiceDefinition,
    knownTokenIds?: Set<TokenId>
  ): TokenId[] {
    if (definition.type === 'factory') {
      return declaredFactoryEdges(definition);
    }

    // An alias has one required dependency: its target. Missing providers, cycles, retention and ordering follow.
    if (definition.type === 'alias') return this.readSignature(definition, knownTokenIds).edges.map((edge) => edge.tokenId);

    // No implementation symbol means no dependencies to analyze
    if (!definition.implementationSymbol) {
      return [];
    }

    return this.readSignature(definition, knownTokenIds).edges.map((edge) => edge.tokenId);
  }

  /** Constructor edges, including inherited parameters and kept positions. */
  edgesFor(definition: ServiceDefinition, knownTokenIds?: Set<TokenId>): DependencyEdge[] {
    return this.readSignature(definition, knownTokenIds).edges;
  }

  /**
   * Returns the subset of a service's required dependencies that are optional —
   * the constructor parameter is marked `?`, typed `T | undefined`, or has an
   * initializer. These are exempt from "missing dependency" diagnostics.
   */
  getOptionalDependencyIds(definition: ServiceDefinition, knownTokenIds?: Set<TokenId>): Set<TokenId> {
    const optional = new Set<TokenId>();
    for (const edge of this.readSignature(definition, knownTokenIds).edges) {
      if (edge.optional) optional.add(edge.tokenId);
    }
    return optional;
  }

  /** Constructor shapes this registration cannot treat as zero dependencies. */
  constructorDiagnostics(definition: ServiceDefinition, knownTokenIds?: Set<TokenId>): ConstructorDiagnostic[] {
    return this.readSignature(definition, knownTokenIds).diagnostics;
  }

  private readSignature(
    definition: ServiceDefinition,
    knownTokenIds?: Set<TokenId>,
  ): ConstructorSignature {
    if (definition.type === 'alias') {
      const target = definition.aliasTarget;
      const edges: DependencyEdge[] = target === undefined
        ? []
        : [{ tokenId: target.tokenId, paramIndex: 0, optional: false, multi: false, origin: 'declared' }];
      return { edges, diagnostics: [] };
    }
    if (definition.type === 'factory' || definition.type === 'value' || !definition.implementationSymbol) {
      return { edges: [], diagnostics: [] };
    }
    const reading = providerClassOf(this.syntax, this.checker, definition.implementationSymbol);
    if (reading.kind === 'unreadable') {
      const provider = definition.type === 'explicit' ? providerExpressionOf(this.syntax, definition.registrationNode) : undefined;
      return { edges: [], diagnostics: provider ? [unreadableProviderDiagnostic(this.syntax, provider)] : [] };
    }
    if (reading.kind === 'none') return { edges: [], diagnostics: [] };
    const classDecl = reading.node;
    return resolveConstructorSignature(this.syntax, this.checker, this.tokenResolverService, classDecl, knownTokenIds);
  }
}
