import type { DependencyGraph, DependencyNode } from '../analyzer/types';

function cloneNode(node: DependencyNode): DependencyNode {
  return {
    ...node,
    service: { ...node.service },
    dependencies: [...(node.dependencies ?? [])],
    optionalDependencies: node.optionalDependencies ? new Set(node.optionalDependencies) : undefined,
  };
}

/** A copy of a graph that a caller may write into: the graphs of an analysis snapshot are shared and never written. */
export function cloneGraph(graph: DependencyGraph): DependencyGraph {
  const nodes = new Map<string, DependencyNode>();
  for (const [id, node] of graph.nodes) nodes.set(id, cloneNode(node));
  let multiNodes: Map<string, DependencyNode[]> | undefined;
  if (graph.multiNodes) {
    multiNodes = new Map();
    for (const [id, list] of graph.multiNodes) multiNodes.set(id, list.map(cloneNode));
  }
  return {
    ...graph,
    nodes,
    multiNodes,
    roots: [...(graph.roots ?? [])],
    publicRoots: graph.publicRoots ? [...graph.publicRoots] : undefined,
    publicMultiRoots: graph.publicMultiRoots ? [...graph.publicMultiRoots] : undefined,
    eagerRoots: graph.eagerRoots ? [...graph.eagerRoots] : undefined,
    expectedExternalTokens: graph.expectedExternalTokens ? new Set(graph.expectedExternalTokens) : undefined,
    parentProvidedTokens: graph.parentProvidedTokens ? new Set(graph.parentProvidedTokens) : undefined,
    parentResolvableTokens: graph.parentResolvableTokens ? new Set(graph.parentResolvableTokens) : undefined,
    borrowedRegistrations: graph.borrowedRegistrations?.map((item) => ({ ...item })),
  };
}
