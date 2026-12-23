import type { DependencyGraph, DependencyNode, TokenId } from '../model/graph';

/** Reads of the graph: the visit of every registration, the pruning of the unreachable ones and what they leave behind. */

export function visitServices(graph: DependencyGraph, visit: (node: DependencyNode) => void): void {
  for (const node of graph.nodes.values()) visit(node);
  if (!graph.multiNodes) return;
  for (const nodes of graph.multiNodes.values()) nodes.forEach(visit);
}

export function dropUnreachable(graph: DependencyGraph): DependencyGraph {
  const retention = graph.retention;
  if (!retention) return graph;
  for (const reason of retention.values()) {
    if (reason.kind === 'unreachable') return pruneClosed(graph);
  }
  return graph;
}

function pruneClosed(graph: DependencyGraph): DependencyGraph {
  const nodes = new Map<TokenId, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) {
    if (!keepRegistration(graph, node.service.registrationId ?? tokenId)) continue;
    nodes.set(tokenId, node);
  }
  let multiNodes = graph.multiNodes;
  if (graph.multiNodes) {
    multiNodes = new Map();
    for (const [tokenId, list] of graph.multiNodes) {
      const kept = list.filter((node) => keepRegistration(graph, node.service.registrationId ?? tokenId));
      if (kept.length > 0) multiNodes.set(tokenId, kept);
    }
  }
  return { ...graph, nodes, multiNodes };
}

function keepRegistration(graph: DependencyGraph, id: string): boolean {
  return graph.retention?.get(id)?.kind !== 'unreachable';
}

export function isUnreachable(graph: DependencyGraph, node: DependencyNode): boolean {
  const id = node.service.registrationId ?? node.service.tokenId;
  return graph.retention?.get(id)?.kind === 'unreachable';
}

export function loadEffectFiles(graph: DependencyGraph): string[] {
  const files: string[] = [];
  const seen = new Set<string>();
  visitServices(graph, (node) => {
    if (!isUnreachable(graph, node)) return;
    const reference = node.service.implementationClass ?? node.service.tokenClass;
    // The analysis records the effect of the declaring file: a declaration file is not executed, so it has none.
    if (reference?.loadEffect !== true || reference.path === undefined) return;
    const name = reference.path.replace(/\\/g, '/');
    if (seen.has(name)) return;
    const host = graph.sourceFileName?.replace(/\\/g, '/');
    if (host && name === host) return;
    seen.add(name);
    files.push(reference.path);
  });
  return files;
}
