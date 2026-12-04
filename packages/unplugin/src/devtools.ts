import type { IncomingMessage, ServerResponse } from 'node:http';
import { relative } from 'node:path';
import { buildStandaloneHtml } from '@djodjonx/neosyringe-ui';
import type { SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';

type Next = () => void;
type Middleware = (req: IncomingMessage, res: ServerResponse, next: Next) => void;

function slash(root: string, filePath: string): string {
  return relative(root, filePath).replace(/\\/g, '/');
}

/** Paths in the response are relative to the Vite root. Stored graphs stay absolute. */
function relativeGraphs(graphs: SerializableGraph[], root: string): SerializableGraph[] {
  return graphs.map((graph) => ({
    ...graph,
    ...(graph.sourceFileName === undefined ? {} : { sourceFileName: slash(root, graph.sourceFileName) }),
    ...(graph.diagnostics === undefined ? {} : {
      diagnostics: graph.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        file: slash(root, diagnostic.file),
        ...(diagnostic.containerFile === undefined ? {} : { containerFile: slash(root, diagnostic.containerFile) }),
      })),
    }),
  }));
}

/**
 * Creates an HTTP middleware that serves NeoSyringe devtools at /__neosyringe/.
 *
 * Routes:
 *   GET /__neosyringe/          → HTML visualization page
 *   GET /__neosyringe/data.json → raw SerializableGraph[] JSON
 */
export function createDevtoolsMiddleware(getGraphs: () => SerializableGraph[], root: string): Middleware {
  return (req, res, next) => {
    const url = (req.url ?? '').split('?')[0];
    // Only the two devtools routes read the graphs. Every other request leaves them untouched.
    const readGraphs = () => relativeGraphs(getGraphs(), root);

    if (url === '/__neosyringe/' || url === '/__neosyringe') {
      const graphs = readGraphs();
      const html = buildStandaloneHtml(graphs);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html);
      return;
    }

    if (url === '/__neosyringe/data.json') {
      const graphs = readGraphs();
      const json = JSON.stringify(graphs, null, 2);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(json);
      return;
    }

    next();
  };
}
