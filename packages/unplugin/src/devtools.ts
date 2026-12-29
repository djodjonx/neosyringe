import { existsSync, readdirSync, statSync, watch, type FSWatcher } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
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
  /** Whether one watch holds a whole tree: the platform's answer when absent. A test sets it to run the other path. */
  neoSyringeWatchesTrees?: boolean;
}

const FILE_EVENTS: readonly FileEvent[] = ['add', 'change', 'unlink'];
/** A file whose save can change the graphs: a module, a configuration or a lock. */
const SOURCE = /\.(?:[cm]?[tj]sx?|jsonc?|lock)$/;
/** Saves that come together are read once. */
const SETTLE_MS = 50;
/** How long the watcher takes to read a folder it is given: a save made before is read after it. */
const WATCH_MS = 250;
/** macOS and Windows watch a tree with one handle. Elsewhere Node would watch each file of it, `node_modules` too. */
const WATCHES_TREES = process.platform === 'darwin' || process.platform === 'win32';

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

const isSkipped = (name: string): boolean => name === 'node_modules' || name.startsWith('.');

/** Whether the deep folder `tree` takes `file`: under it, in no `node_modules` or dot folder, and not excluded. */
function takes({ path, excluded }: SourceFolder, file: string): boolean {
  const from = relative(path, file);
  if (from === '' || from === '..' || from.startsWith(`..${sep}`) || isAbsolute(from)) return false;
  return !from.split(sep).some(isSkipped) && excluded?.(file) !== true;
}

/** Each folder of a deep one, one by one: where a tree takes one watch per folder. */
function foldersOf(root: string, tree: SourceFolder, found: Set<string>): void {
  let entries;
  try {
    entries = readdirSync(tree.path, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const folder = join(tree.path, entry.name);
    if (!entry.isDirectory() || !takes(tree, folder) || isInside(root, folder)) continue;
    found.add(folder);
    foldersOf(root, { ...tree, path: folder }, found);
  }
}

/** What to watch for `folders`: each folder, true when with all it holds, and whether a file there counts. */
interface Watched {
  folders: Map<string, boolean>;
  counts: (file: string) => boolean;
}

/**
 * The watcher of the root sees the root: the folders outside it are left. A folder that is not there yet is the nearest one
 * above it, where it appears.
 */
function unwatched(root: string, folders: readonly SourceFolder[], wholeTrees: boolean): Watched {
  const alone = new Set<string>();
  const trees: SourceFolder[] = [];
  for (const folder of folders) {
    // The compiler names a folder with `/` on Windows too: it is compared with the ones `join` gives for an event.
    const named = resolve(folder.path);
    let path = named;
    while (!existsSync(path) && dirname(path) !== path) path = dirname(path);
    if (isInside(root, path)) continue;
    alone.add(path);
    if (folder.deep && path === named) trees.push({ ...folder, path });
  }
  if (!wholeTrees) for (const tree of trees) foldersOf(root, tree, alone);
  const whole = wholeTrees ? trees : [];
  // The watch of a tree follows no link: a folder reached through one is watched alone.
  const covered = (path: string): boolean => whole.some((tree) =>
    takes(tree, path) && resolve(canonicalPath(path)) === join(canonicalPath(tree.path), relative(tree.path, path)));
  const wanted = new Map<string, boolean>();
  for (const path of alone) if (!covered(path)) wanted.set(path, whole.some((tree) => tree.path === path));
  return {
    folders: wanted,
    counts: (file) => (alone.has(dirname(file)) || whole.some((tree) => takes(tree, file))) && !isInside(root, dirname(file)),
  };
}

/**
 * The folders outside the root. The watcher of Vite reads a folder with all it holds, one watch each, so it cannot take one
 * that holds the root.
 */
function folderWatch(root: string, saved: (file: string) => void, wholeTrees: boolean) {
  const open = new Map<string, { watcher: FSWatcher; inode: number; whole: boolean }>();
  let counts: Watched['counts'] = () => false;
  const drop = (folder: string): void => {
    open.get(folder)?.watcher.close();
    open.delete(folder);
  };
  return {
    /** Watches the folders of `folders` and no other. True when one was not watched yet. */
    follow(folders: readonly SourceFolder[]): boolean {
      const wanted = unwatched(root, folders, wholeTrees);
      counts = wanted.counts;
      for (const folder of open.keys()) if (!wanted.folders.has(folder)) drop(folder);
      let opened = false;
      for (const [folder, whole] of wanted.folders) {
        try {
          const inode = statSync(folder).ino;
          const held = open.get(folder);
          // A folder deleted and made again is another one.
          if (held?.inode === inode && held.whole === whole) continue;
          drop(folder);
          const watcher = watch(folder, { recursive: whole }, (_, name) => {
            const file = join(folder, name ?? '');
            // A folder that comes or goes is a change too.
            if (counts(file) && (SOURCE.test(file) || !statSync(file, { throwIfNoEntry: false })?.isFile())) saved(file);
          });
          watcher.on('error', () => watcher.close());
          open.set(folder, { watcher, inode, whole });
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
function liveStream(read: () => ProjectReading, { config: { root }, watcher, neoSyringeWatchesTrees = WATCHES_TREES }: DevtoolsServer) {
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
  const outside = folderWatch(root, () => later(SETTLE_MS), neoSyringeWatchesTrees);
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
  const live = liveStream(read, server);
  server.middlewares.use(createDevtoolsMiddleware(() => read().graphs, root, (res) => live.connect(res)));
  return live;
}
