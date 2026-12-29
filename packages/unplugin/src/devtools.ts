import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, isAbsolute, relative, sep } from 'node:path';
import { buildStandaloneHtml } from '@djodjonx/neosyringe-ui';
import type { SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import { canonicalPath } from './analysisCache';
import { readProject, type ProjectReading } from './devtoolsGraphs';
import type { PluginHost } from './hostState';

type Next = () => void;
type Middleware = (req: IncomingMessage, res: ServerResponse, next: Next) => void;
type FileEvent = 'add' | 'change' | 'unlink';

/** What the devtools read of the watcher of a Vite dev server. */
interface Watcher {
  on(event: FileEvent, listener: (file: string) => void): unknown;
  off(event: FileEvent, listener: (file: string) => void): unknown;
  add(paths: string[]): unknown;
}

/** What the devtools read of a Vite dev server. */
export interface DevtoolsServer {
  config: { root: string };
  middlewares: { use(middleware: Middleware): unknown };
  watcher?: Watcher;
}

const FILE_EVENTS: readonly FileEvent[] = ['add', 'change', 'unlink'];
/** A file whose save can change the graphs: a TypeScript module, a configuration or a lock. */
const SOURCE = /\.(?:[cm]?tsx?|jsonc?|lock)$/;
/** Saves that come together are read once. */
const SETTLE_MS = 50;
/** How long the watcher takes to read a folder it is given: a save made before is read after it. */
const WATCH_MS = 250;

function slash(root: string, filePath: string): string {
  return relative(canonicalPath(root), canonicalPath(filePath)).replace(/\\/g, '/');
}

/** A message names files too. The longer name of the root goes first: it may hold the shorter one. */
function withoutRoot(root: string, message: string): string {
  return [canonicalPath(root), root.replace(/\\/g, '/')]
    .sort((left, right) => right.length - left.length)
    .reduce((text, base) => text.split(`${base}/`).join('').split(base).join('.'), message);
}

/** Paths in the response are relative to the Vite root. Stored graphs stay absolute. */
function relativeGraphs(graphs: SerializableGraph[], root: string): SerializableGraph[] {
  return graphs.map((graph) => ({
    ...graph,
    ...(graph.sourceFileName === undefined ? {} : { sourceFileName: slash(root, graph.sourceFileName) }),
    ...(graph.diagnostics === undefined ? {} : {
      diagnostics: graph.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        message: withoutRoot(root, diagnostic.message),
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
 *   GET /__neosyringe/events    → the stream an open page follows, when `events` is given
 */
export function createDevtoolsMiddleware(
  getGraphs: () => SerializableGraph[],
  root: string,
  events?: (res: ServerResponse) => void,
): Middleware {
  return (req, res, next) => {
    const url = (req.url ?? '').split('?')[0];
    // Only the devtools routes read the graphs. Every other request leaves them untouched.
    const readGraphs = () => relativeGraphs(getGraphs(), root);

    if (url === '/__neosyringe/' || url === '/__neosyringe') {
      const graphs = readGraphs();
      const html = buildStandaloneHtml(graphs, { live: true });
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

    if (url === '/__neosyringe/events' && events) {
      events(res);
      return;
    }

    next();
  };
}

/** What an open page is sent: the data of the page it would load now, as one line of JSON. */
function pageState(graphs: SerializableGraph[]): string {
  const page = buildStandaloneHtml(graphs, { live: true });
  // Neither holds a `<`: the text of a data tag ends at the first one.
  const data = (id: string): string => new RegExp(`id="${id}">([^<]*)</script>`).exec(page)?.[1] ?? '[]';
  return `{"projects":${data('neosyringe-data')},"errors":${data('neosyringe-errors')}}`;
}

/** What the watcher is given so that it reports the saves of `file`. Nothing for a file of the root: it is watched. */
function watchedFor(root: string, file: string): string[] {
  const inside = relative(canonicalPath(root), canonicalPath(file));
  if (inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside)) return [];
  // The file itself: a read may take it before the watcher of its folder knows it, and its deletion would not be reported.
  // Its folder, so that a file added beside it is reported. A folder that holds the root would be watched whole.
  const folder = dirname(file);
  const holdsRoot = canonicalPath(root).startsWith(`${canonicalPath(folder)}/`);
  return holdsRoot || /\.(?:jsonc?|lock)$/.test(file) ? [file] : [folder, file];
}

/**
 * The stream the open pages follow. The watcher is listened to while a page is open, and the project is read again after a
 * save: with no page open nothing is analysed and no timer runs.
 */
function liveStream(read: () => ProjectReading, root: string, watcher: Watcher | undefined) {
  const pages = new Set<ServerResponse>();
  const followed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent = '';
  let closed = false;

  const later = (delay: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => publish(current()), delay);
  };
  const follow = (files: readonly string[]): void => {
    const added = [...new Set(files.flatMap((file) => watchedFor(root, file)))].filter((entry) => !followed.has(entry));
    if (added.length === 0 || !watcher) return;
    for (const entry of added) followed.add(entry);
    watcher.add(added);
    later(WATCH_MS);
  };
  const current = (): string => {
    const reading = read();
    follow(reading.files);
    return pageState(relativeGraphs(reading.graphs, root));
  };
  /** Sends what changed to every page, and the whole of it to a page that just came. */
  const publish = (state: string, newcomer?: ServerResponse): void => {
    for (const page of pages) if (state !== sent || page === newcomer) page.write(`data: ${state}\n\n`);
    sent = state;
  };
  const saved = (file: string): void => {
    if (SOURCE.test(file)) later(SETTLE_MS);
  };
  const idle = (): void => {
    clearTimeout(timer);
    sent = '';
    for (const event of FILE_EVENTS) watcher?.off(event, saved);
  };

  return {
    connect(res: ServerResponse): void {
      // 204 tells a page to stop asking: the server is closed.
      if (closed) {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (pages.size === 0) for (const event of FILE_EVENTS) watcher?.on(event, saved);
      pages.add(res);
      res.on('close', () => {
        pages.delete(res);
        if (pages.size === 0) idle();
      });
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      publish(current(), res);
    },
    close(): void {
      closed = true;
      for (const page of pages) page.end();
      pages.clear();
      idle();
    },
  };
}

/** Installs the devtools of one dev server. `close` ends its streams: in middleware mode Vite closes no socket. */
export function openDevtools(host: PluginHost, server: DevtoolsServer): { close(): void } {
  const { root } = server.config;
  const read = () => readProject(host, root);
  const live = liveStream(read, root, server.watcher);
  server.middlewares.use(createDevtoolsMiddleware(() => read().graphs, root, (res) => live.connect(res)));
  return live;
}
