import type { DependencyGraph, TokenId } from './graph';

/** Tokens a closed container exports. Eager ids are not included. ADR006 lines 29-31. */
export function exportedRootIds(graph: DependencyGraph<unknown>): { single: TokenId[]; multi: TokenId[] } {
  const single = graph.publicRoots ?? [];
  const multi = graph.publicMultiRoots ?? [];
  return { single: [...single], multi: [...multi] };
}
