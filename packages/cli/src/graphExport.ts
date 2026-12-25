import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { attributeErrors, type AnalysisError, type DependencyGraph } from '@djodjonx/neosyringe-core/analyzer';
import { serializeGraph, serializeGraphWithErrors, graphToMermaid, buildStandaloneHtml, type SerializableGraph } from '@djodjonx/neosyringe-ui';

const DEFAULT_HTML_FILENAME = 'neosyringe-graph.html';

function slash(cwd: string, filePath: string): string {
  return relative(cwd, filePath).replace(/\\/g, '/');
}

/** Paths in the written page are relative to `cwd`. The caller's graphs stay unchanged. */
function relativeGraphs(graphs: SerializableGraph[], cwd: string): SerializableGraph[] {
  return graphs.map((graph) => ({
    ...graph,
    ...(graph.sourceFileName === undefined ? {} : { sourceFileName: slash(cwd, graph.sourceFileName) }),
    ...(graph.diagnostics === undefined ? {} : {
      diagnostics: graph.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        file: slash(cwd, diagnostic.file),
        ...(diagnostic.containerFile === undefined ? {} : { containerFile: slash(cwd, diagnostic.containerFile) }),
      })),
    }),
  }));
}

/**
 * Serializes every graph for the devtools. With `errors`, each graph carries the
 * diagnostics attributed to it (see `attributeErrors` in core); without, its config-level errors.
 */
export function serializeGraphs(graphs: DependencyGraph[], errors?: AnalysisError[]): SerializableGraph[] {
  if (errors === undefined) return graphs.map(graph => serializeGraph(graph));
  const owned = attributeErrors(graphs, errors);
  return graphs.map(graph => serializeGraphWithErrors(graph, owned.get(graph)));
}

/**
 * Writes a standalone HTML graph file.
 * `errors` are the analyzer errors (`extractAllErrors()`); each graph shows the ones attributed to it.
 * @returns Absolute path of the written file
 */
export function exportGraphHtml(
  graphs: DependencyGraph[],
  outputPath: string | true,
  cwd: string,
  errors?: AnalysisError[],
): string {
  const html = buildStandaloneHtml(relativeGraphs(serializeGraphs(graphs, errors), cwd));
  const filePath = resolve(cwd, outputPath === true ? DEFAULT_HTML_FILENAME : outputPath);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, html, 'utf-8');
  return filePath;
}

/**
 * Returns Markdown: per container, its name as a title and its diagram in a `mermaid` block.
 * A Mermaid text holds one diagram only, so several containers need a document around them.
 */
export function exportMermaid(graphs: DependencyGraph[]): string {
  return graphs
    .map(g => {
      const name = g.containerName ?? g.exportedVariableName ?? g.containerId;
      return `## ${name}\n\n\`\`\`mermaid\n${graphToMermaid(serializeGraph(g))}\n\`\`\``;
    })
    .join('\n\n---\n\n');
}
