import type { DependencyGraph, DependencyNode, TokenId } from '../model/graph';
import type { GetImport } from './emitContext';
import { getSimpleName } from '../model/tokenName';

/** The runtime key of a token a parent provides, the way a dependency on it is written (see `constructorArguments`). */
export function parentTokenKey(graph: DependencyGraph, tokenId: TokenId, getForeignImport: GetImport): string {
  if (graph.parentResolvableTokens?.has(tokenId)) return JSON.stringify(tokenId);
  const reference = graph.parentClassTokens?.get(tokenId);
  if (reference) return getForeignImport(reference);
  throw new Error(
    `[Generator] Cannot read '${getSimpleName(tokenId)}' from a parent/legacy container for an alias or a factory dependency: ` +
    `no registration provides it, and no symbol could be captured to reference it. Register it in this container or in the parent.`,
  );
}

/**
 * Resolves a service's runtime token key expression for use in generated code.
 * This is the value used as both the Map key (for instance caching) and the
 * token argument to `resolve()`.
 */
export function resolveTokenKey(service: DependencyNode['service'], getImport: GetImport): string {
  if (service.isInterfaceToken) return JSON.stringify(service.tokenId);
  if (service.tokenClass) return getImport(service.tokenClass);
  if (service.implementationClass) return getImport(service.implementationClass);
  return JSON.stringify(service.tokenId);
}

/**
 * A token the program also writes in the other spelling (`graph.otherSpellings`): `primary` is the key the container holds it
 * under, `other` the key it must answer too. The rows of a container stay keyed by `primary`: a read by `other` misses them
 * and is read again by `primary`, so a hit costs what it did, and a graph without such a token is written as before.
 */
export interface OtherSpelledToken {
  id: TokenId;
  primary: string;
  other: string;
  /** `other` is a class that is not initialized yet when the container is built. */
  late?: true;
}

/**
 * The test of `token` against the other key. A late class is read only for a token that is a function, and may still not be
 * declared then (a class of a parent, an unknown one): that read answers `undefined`, which no function is.
 */
export function isOtherKey({ other, late }: OtherSpelledToken): string {
  return late
    ? `typeof token === 'function' && token === (() => { try { return ${other}; } catch { return undefined; } })()`
    : `token === ${other}`;
}

export function otherSpelledTokens(graph: DependencyGraph, getImport: GetImport, getForeignImport: GetImport): OtherSpelledToken[] {
  const found: OtherSpelledToken[] = [];
  for (const [id, { classToken, late }] of graph.otherSpellings ?? []) {
    const node = graph.nodes.get(id) ?? graph.multiNodes?.get(id)?.[0];
    // A pruned registration has no key to answer.
    if (!node && !graph.parentResolvableTokens?.has(id) && !graph.parentClassTokens?.has(id)) continue;
    const primary = node ? resolveTokenKey(node.service, getImport) : parentTokenKey(graph, id, getForeignImport);
    const other = classToken ? getForeignImport(classToken) : JSON.stringify(id);
    if (primary !== other) found.push({ id, primary, other, ...(late ? { late } : {}) });
  }
  return found;
}

/**
 * The statements that read `token` again by its primary key, each on a line of its own. Empty without a token. A late class
 * comes last: a token another line answers does not reach it.
 */
export function forwardingLines(tokens: readonly OtherSpelledToken[], method: string): string {
  return [...tokens].sort((left, right) => Number(left.late ?? false) - Number(right.late ?? false)).map((token) => `\n    if (${isOtherKey(token)}) return this.${method}(${token.primary});`).join('');
}
