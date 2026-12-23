import type { DependencyGraph, DependencyNode, SourceRewrite, TokenId } from '../model/graph';
import { normalizeFile } from './origins';

/** The reads of a factory copied from another file, bound in the container's file. */

/**
 * The graph with the reads of a copied factory bound. A factory written in another file (a partial reached
 * through `extends`) is copied into the container's file, where the names its text reads mean nothing: each
 * read of a name its own file binds becomes a member of a namespace import of the module that exports it
 * (`new Remote()` is `new __neo_Import_0.Remote()`). A rewrite the plugin already made keeps its range:
 * the two never edit the same text. An import is registered only for a read that is kept.
 *
 * - A name the container's own file exports is read by the name that file gives it (`Tag`): the file never
 *   imports itself.
 * - A name read only in type positions is imported with `import type`: the copy adds no runtime dependency.
 */
export function withBindingRewrites(
  graph: DependencyGraph,
  containerFile: string | undefined,
  namespaceOf: (filePath: string) => string,
  typeAliasOf: (file: string, exportName: string | undefined, preferred: string) => string,
): DependencyGraph {
  let changed = false;
  const bound = (node: DependencyNode): DependencyNode => {
    const { factoryBindings, factoryOrigin, factoryRewrites } = node.service;
    if (!factoryBindings || !factoryOrigin || normalizeFile(factoryOrigin.file) === containerFile) return node;
    const plugin = factoryRewrites ?? [];
    const free: SourceRewrite[] = [];
    for (const binding of factoryBindings) {
      const kept = binding.ranges.filter((range) =>
        range.start >= factoryOrigin.start
        && range.end <= factoryOrigin.start + factoryOrigin.length
        && !plugin.some((other) => range.start < other.end && other.start < range.end));
      if (kept.length === 0) continue;
      // What stands where the name was read.
      const own = containerFile !== undefined && normalizeFile(binding.file) === containerFile ? binding.localName : undefined;
      let member: string;
      if (own !== undefined) {
        member = own;
      } else if (kept.every((range) => range.type === true)) {
        member = typeAliasOf(binding.file, binding.exportName, binding.exportName ?? 'Module');
      } else {
        const reads = namespaceOf(binding.file);
        member = binding.exportName === undefined ? reads : `${reads}.${binding.exportName}`;
      }
      for (const range of kept) {
        // `{ Remote }` is `{ Remote: ns.Remote }`: a member access cannot stand where a shorthand name stands.
        const text = range.shorthand === undefined ? member : `${range.shorthand}: ${member}`;
        free.push({ start: range.start, end: range.end, text });
      }
    }
    if (free.length === 0) return node;
    changed = true;
    const rewrites = [...plugin, ...free].sort((left, right) => left.start - right.start || left.end - right.end);
    return { ...node, service: { ...node.service, factoryRewrites: rewrites } };
  };
  const nodes = new Map<TokenId, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) nodes.set(tokenId, bound(node));
  let multiNodes = graph.multiNodes;
  if (graph.multiNodes) {
    multiNodes = new Map();
    for (const [tokenId, list] of graph.multiNodes) multiNodes.set(tokenId, list.map(bound));
  }
  return changed ? { ...graph, nodes, multiNodes } : graph;
}
