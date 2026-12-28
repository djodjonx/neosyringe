import type { DependencyGraph } from '../model/graph';

/** The `_graph` and `_dependencyGraph` debug getters of the generated class. */

/**
 * Emits the `_graph` debug getter into the generated container class.
 *
 * Token IDs are always embedded as a literal in the generated source.
 * In production (`NODE_ENV === 'production'`), the runtime branch returns `[]`
 * so resolved values are not exposed at runtime, but the literals remain in
 * the bundle. Bundlers with static dead-code elimination (e.g., esbuild with
 * NODE_ENV inlined) will strip the literal entirely.
 *
 * `typed` (ts-patch Program): `tsc` checks the output, in a project that may have
 * no Node types, so the variable is read through `globalThis` with a cast. The
 * other path keeps its text: bundlers remove the branch by it.
 */
export function emitDebugGetter(graph: DependencyGraph, emitDebugHelpers: boolean, typed: boolean): string {
  if (!emitDebugHelpers) {
    // Build-time strip: the data is never written into the output at all —
    // nothing for a bundler's DCE to depend on, and nothing shipped for the
    // no-bundler tsc/ts-patch path either. The getters still exist so
    // `container._graph`/`_dependencyGraph` stay defined (never `undefined`).
    return `// Debug data stripped at build time (see the plugin's \`debug\` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }`;
  }

  const edges: Array<{ token: string; dependencies: string[]; multi?: true }> = [];
  for (const [tokenId, node] of graph.nodes) {
    edges.push({ token: tokenId, dependencies: node.dependencies });
  }
  if (graph.multiNodes) {
    for (const [tokenId, nodes] of graph.multiNodes) {
      for (const node of nodes) {
        edges.push({ token: tokenId, dependencies: node.dependencies, multi: true });
      }
    }
  }

  const inProduction = typed
    ? "(globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env?.NODE_ENV === 'production'"
    : "typeof process !== 'undefined' && process.env?.['NODE_ENV'] === 'production'";

  return `// For debugging/inspection — token IDs are stripped by DCE in production
  public get _graph() {
    if (${inProduction}) return [];
    return ${JSON.stringify(Array.from(graph.nodes.keys()))};
  }

  // Same token list as _graph, but with each token's own dependency edges —
  // enough to render an actual dependency graph (e.g. as DOT or mermaid)
  // instead of just a flat list. Stripped by DCE in production, same as _graph.
  public get _dependencyGraph() {
    if (${inProduction}) return [];
    return ${JSON.stringify(edges)};
  }`;
}
