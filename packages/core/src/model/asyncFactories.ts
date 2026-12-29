import type { DependencyGraph } from './graph';

/** Returns true if any registration of the graph, single or multi, has an async factory. */
export function hasAsyncFactories<E>(graph: DependencyGraph<E>): boolean {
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
