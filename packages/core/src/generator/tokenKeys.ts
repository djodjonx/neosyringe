import type { DependencyGraph, DependencyNode, TokenId } from '../model/graph';
import type { GetImport } from './emitContext';
import { getSimpleName } from '../model/tokenName';
import { realm } from './fragments';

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

/** The one primary key of a token id, from either spelling: its own registration, else the one of a parent. */
export function primaryTokenKey(graph: DependencyGraph, tokenId: TokenId, getImport: GetImport, getForeignImport: GetImport): string {
  const node = graph.nodes.get(tokenId) ?? graph.multiNodes?.get(tokenId)?.[0];
  return node ? resolveTokenKey(node.service, getImport) : parentTokenKey(graph, tokenId, getForeignImport);
}

/**
 * A token the container answers in both spellings (`graph.otherSpellings`): `primary` is the key the container holds it
 * under, `other` the key it must answer too. The rows of a container stay keyed by `primary`: a read by `other` misses them
 * and is read again by `primary`, so a hit costs what it did.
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

// The second keys of a graph are asked by every emitter, and once per factory: one walk per graph and per module.
const spelledOf = new WeakMap<GetImport, WeakMap<DependencyGraph, OtherSpelledToken[]>>();

export function otherSpelledTokens(graph: DependencyGraph, getImport: GetImport, getForeignImport: GetImport): OtherSpelledToken[] {
  let byGraph = spelledOf.get(getImport);
  if (!byGraph) spelledOf.set(getImport, byGraph = new WeakMap());
  let found = byGraph.get(graph);
  if (found) return found;
  found = [];
  for (const [id, { classToken, late }] of graph.otherSpellings ?? []) {
    // A pruned registration has no key to answer.
    if (!graph.nodes.has(id) && !graph.multiNodes?.has(id) && !graph.parentResolvableTokens?.has(id) && !graph.parentClassTokens?.has(id)) continue;
    const primary = primaryTokenKey(graph, id, getImport, getForeignImport);
    const other = classToken ? getForeignImport(classToken) : JSON.stringify(id);
    if (primary !== other) found.push({ id, primary, other, ...(late ? { late } : {}) });
  }
  byGraph.set(graph, found);
  return found;
}

/** Pairs of one statement: a literal or a call of thousands of elements stops `tspc` with TS2590. */
const PAIRS_PER_STATEMENT = 128;

function keyList(tokens: readonly OtherSpelledToken[]): string {
  const pairs = tokens.map((token) => `${token.other}, ${token.primary}`);
  if (pairs.length <= PAIRS_PER_STATEMENT) return `const __neoList: unknown[] = [${pairs.join(', ')}];`;
  const pushes: string[] = [];
  for (let from = 0; from < pairs.length; from += PAIRS_PER_STATEMENT) {
    pushes.push(`__neoList.push(${pairs.slice(from, from + PAIRS_PER_STATEMENT).join(', ')});`);
  }
  return ['const __neoList: unknown[] = [];', ...pushes].join('\n      ');
}

/**
 * The one list of second keys of a container class, read on a miss only, and built by the first miss: a key is an expression
 * of the user's file. A list that holds `undefined` (an import cycle) is not kept. A late class is not in it. `protected`,
 * not `private`: a closed container may have no read that asks it.
 */
export function secondKeyMember(tokens: readonly OtherSpelledToken[], className: string): string {
  const listed = tokens.filter((token) => !token.late);
  if (listed.length === 0) return '';
  return `

  protected static __neoKeys?: ${realm('Map')}<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = ${className}.__neoKeys;
    if (__neoKeys === undefined) {
      ${keyList(listed)}
      __neoKeys = new ${realm('Map')}<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) ${className}.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }`;
}

/**
 * The statements that read `token` again by its primary key, each on a line of its own. Empty without a token. A late class
 * comes last: a token the list answers does not reach it.
 */
export function forwardingLines(tokens: readonly OtherSpelledToken[], method: string, className: string): string {
  const listed = tokens.some((token) => !token.late)
    ? `\n    const __neoPrimary = ${className}.__neoKey(token);\n    if (__neoPrimary !== undefined) return this.${method}(__neoPrimary);`
    : '';
  return listed + tokens.filter((token) => token.late).map((token) => `\n    if (${isOtherKey(token)}) return this.${method}(${token.primary});`).join('');
}

/** The static member `override()` and `overrideMany` read every token with. */
export const OVERRIDE_KEY = '__neoOverrideKey';

/**
 * The primary key of a token in either spelling, a token of no second key as it is: an override is stored under the key
 * the services read. It asks the list of {@link secondKeyMember}, then the late classes. Empty without a second key.
 */
export function overrideKeyMember(tokens: readonly OtherSpelledToken[], className: string): string {
  if (tokens.length === 0) return '';
  const listed = tokens.some((token) => !token.late)
    ? `\n    const __neoPrimary = ${className}.__neoKey(token);\n    if (__neoPrimary !== undefined) return __neoPrimary;`
    : '';
  const late = tokens.filter((token) => token.late).map((token) => `\n    if (${isOtherKey(token)}) return ${token.primary};`).join('');
  return `private static ${OVERRIDE_KEY}(token: unknown): unknown {${listed}${late}
    return token;
  }`;
}
