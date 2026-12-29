import { existsSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { buildStandaloneHtml } from '@djodjonx/neosyringe-ui';
import type { SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import { canonicalPath } from './analysisCache';
import { readProject, type ProjectReading, type SourceFolder } from './devtoolsGraphs';
import type { PluginHost } from './hostState';

type Next = () => void;
type Middleware = (req: IncomingMessage, res: ServerResponse, next: Next) => void;
type FileEvent = 'add' | 'change' | 'unlink';

/** What the devtools read of the watcher of a Vite dev server. */
interface Watcher {
  on(event: FileEvent, listener: (file: string) => void): unknown;
  off(event: FileEvent, listener: (file: string) => void): unknown;
}

/** What the devtools read of a Vite dev server. */
export interface DevtoolsServer {
  config: { root: string };
  middlewares: { use(middleware: Middleware): unknown };
  watcher?: Watcher;
}

const FILE_EVENTS: readonly FileEvent[] = ['add', 'change', 'unlink'];
/** A file whose save can change the graphs: a module, a configuration or a lock. */
const SOURCE = /\.(?:[cm]?[tj]sx?|jsonc?|lock)$/;
/** Saves that come together are read once. */
const SETTLE_MS = 50;
/** How long the watcher takes to read a folder it is given: a save made before is read after it. */
const WATCH_MS = 250;

function slash(root: string, filePath: string): string {
  return relative(canonicalPath(root), canonicalPath(filePath)).replace(/\\/g, '/');
}

/** `base` and every folder above it but the root of the disk. */
function upTo(base: string): string[] {
  const parent = dirname(base);
  return parent === base ? [] : [base, ...upTo(parent)];
}

/**
 * A message names files too: each path becomes the path from the root. A folder is replaced whole: `app` is not the start
 * of `app-shared`.
 */
function withoutRoot(root: string, message: string): string {
  const folders = [...new Set([canonicalPath(root), root.replace(/\\/g, '/')].flatMap(upTo))]
    // The longer name goes first: it may hold the shorter one.
    .sort((left, right) => right.length - left.length);
  const named = folders.reduce((text, folder) => {
    const from = slash(root, folder);
    const whole = new RegExp(`(?<![\\w.\\-/])${folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(/|(?=$|[\\s'"():;,]|\\.(?:\\s|$)))`, 'gm');
    return text.replace(whole, (_, inside: string) => (from === '' ? (inside === '' ? '.' : '') : `${from}${inside}`));
  }, message);
  // What is left shares no folder with the root.
  return named.replace(/(?<![\w.\-/:])(?:[A-Za-z]:)?(?:\/[^\s'"():;,/]+){2,}/g, (file) => slash(root, file));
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

function isInside(root: string, folder: string): boolean {
  const from = relative(canonicalPath(root), canonicalPath(folder));
  return from !== '..' && !from.startsWith(`..${sep}`) && !isAbsolute(from);
}

/**
 * The folders to watch for `folders`: those the watcher of the root does not see. A folder that is not there yet is the
 * nearest one above it, where it appears.
 */
function unwatched(root: string, folders: readonly SourceFolder[]): Set<string> {
  const wanted = new Set<string>();
  const walked = new Set<string>();
  const add = (folder: string, deep: boolean): void => {
    if (!existsSync(folder)) {
      if (dirname(folder) !== folder) add(dirname(folder), false);
      return;
    }
    if (isInside(root, folder)) return;
    wanted.add(folder);
    if (!deep || walked.has(folder)) return;
    walked.add(folder);
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) add(join(folder, entry.name), true);
    }
  };
  for (const folder of folders) add(folder.path, folder.deep);
  return wanted;
}

/**
 * The folders outside the root, each watched alone: the watcher of Vite reads a folder with all it holds, so it cannot take
 * one that holds the root.
 */
function folderWatch(root: string, saved: (file: string) => void) {
  const open = new Map<string, { watcher: FSWatcher; inode: number }>();
  const drop = (folder: string): void => {
    open.get(folder)?.watcher.close();
    open.delete(folder);
  };
  return {
    /** Watches the folders of `folders` and no other. True when one was not watched yet. */
    follow(folders: readonly SourceFolder[]): boolean {
      const wanted = unwatched(root, folders);
      for (const folder of open.keys()) if (!wanted.has(folder)) drop(folder);
      let opened = false;
      for (const folder of wanted) {
        try {
          const inode = statSync(folder).ino;
          // A folder deleted and made again is another one.
          if (open.get(folder)?.inode === inode) continue;
          drop(folder);
          const watcher = watch(folder, (_, name) => {
            const file = join(folder, name ?? '');
            // A folder that comes or goes is a change too.
            if (SOURCE.test(file) || !statSync(file, { throwIfNoEntry: false })?.isFile()) saved(file);
          });
          watcher.on('error', () => watcher.close());
          open.set(folder, { watcher, inode });
          opened = true;
        } catch {
          // A folder that cannot be watched: the next save that is seen reads it.
        }
      }
      return opened;
    },
    close(): void {
      for (const folder of open.keys()) drop(folder);
    },
  };
}

/**
 * The stream the open pages follow. The watcher is listened to while a page is open, and the project is read again after a
 * save: with no page open nothing is analysed and no timer runs.
 */
function liveStream(read: () => ProjectReading, root: string, watcher: Watcher | undefined) {
  const pages = new Set<ServerResponse>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sent = '';
  let closed = false;

  const later = (delay: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => publish(current()), delay);
  };
  const current = (): string => {
    const reading = read();
    // A save made while a folder was not watched yet is read after it.
    if (outside.follow(reading.folders)) later(WATCH_MS);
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
  const outside = folderWatch(root, () => later(SETTLE_MS));
  const idle = (): void => {
    clearTimeout(timer);
    outside.close();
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
