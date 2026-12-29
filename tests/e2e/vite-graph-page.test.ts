import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #591: the graph page of the Vite dev server follows the source. A real dev server with the built plugin (needs
 * `pnpm build`), real files and its real watcher. The script of the page runs on a small document: no browser.
 */

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pluginRequire = createRequire(path.join(repo, 'packages/unplugin/package.json'));
const SLOW = 90_000;
const WAIT = { timeout: 30_000, interval: 50 };
const EVENTS = ['add', 'change', 'unlink'] as const;

interface Watcher {
  listenerCount: (event: string) => number;
  once: (event: 'change', listener: () => void) => void;
}

interface ViteServer {
  middlewares: (req: http.IncomingMessage, res: http.ServerResponse) => void;
  watcher: Watcher;
  transformRequest: (url: string) => Promise<unknown>;
  close: () => Promise<void>;
}

const closers: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

// ---------------------------------------------------------------------------
// The project
// ---------------------------------------------------------------------------

const IMPORT = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";

/** A container `name` that registers the class `service`. */
const container = (name: string, service: string): string =>
  `${IMPORT}export class ${service} {}\nexport const ${name} = defineBuilderConfig({ injections: [{ token: ${service} }] });\n`;

/** A container whose service takes a class nobody registers. */
const REFUSED = `${IMPORT}export class Absent {}
export class Needs { constructor(readonly absent: Absent) {} }
export const refused = defineBuilderConfig({ injections: [{ token: Needs }] });
`;

/** A call no variable holds: the analysis builds no graph for it. */
const NO_GRAPH = `${IMPORT}export class Held {}
export function build() { return defineBuilderConfig({ injections: [{ token: Held }] }); }
`;

const tsconfig = (include: readonly string[]): string => JSON.stringify({
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    lib: ['ES2022'],
    paths: { '@djodjonx/neosyringe': [path.join(repo, 'packages/neosyringe/src/index.ts')] },
  },
  include,
});

interface Project {
  /** The folder above the Vite root: what is outside the root lives here. */
  readonly base: string;
  readonly root: string;
  /** Writes a file, its name relative to the Vite root. */
  readonly write: (name: string, text: string) => void;
  readonly remove: (name: string) => void;
}

function project(files: Readonly<Record<string, string>>, include: readonly string[] = ['*.ts']): Project {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-graph-page-')));
  const root = path.join(base, 'app');
  mkdirSync(root);
  closers.push(() => rmSync(base, { recursive: true, force: true }));
  const write = (name: string, text: string): void => {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  for (const [name, text] of Object.entries({ 'tsconfig.json': tsconfig(include), ...files })) write(name, text);
  return { base, root, write, remove: (name) => rmSync(path.join(root, name)) };
}

// ---------------------------------------------------------------------------
// The dev server
// ---------------------------------------------------------------------------

interface Server {
  readonly origin: string;
  readonly vite: ViteServer;
  /** The answers of the stream of events that are still open. */
  readonly streams: () => number;
  /** Listeners of the watcher, over the three file events. */
  readonly listeners: () => number;
  readonly state: () => { analysesBuilt?: number; openSessions?: number };
  /** Closes the dev server only: the HTTP server is the application's. */
  readonly closeVite: () => Promise<void>;
}

/** macOS and Windows can hold a tree with one handle or a folder at a time, as Linux does: there both ways are run. */
const PATHS: [string, boolean][] = process.platform === 'linux'
  ? [['a folder at a time', false]]
  : [['a tree at a time', true], ['a folder at a time', false]];

/** The way the next dev server watches a tree; the platform's own when a test does not say. */
let wholeTrees: boolean | undefined;

/** Says it to the devtools: the dev server is what they read it from. It comes before the plugin. */
const watching = (whole: boolean) => ({
  name: 'test:watching',
  enforce: 'pre' as const,
  configureServer: (server: object) => {
    Object.assign(server, { neoSyringeWatchesTrees: whole });
  },
});

/** A dev server in middleware mode behind an HTTP server of the test: Vite then owns no socket. */
async function serve(at: Project): Promise<Server> {
  assertBuilt();
  const vite = pluginRequire('vite') as { createServer: (config: object) => Promise<ViteServer> };
  const { neoSyringePlugin } = pluginRequire('./dist/index.cjs') as { neoSyringePlugin: { vite: (options: object) => object } };
  const plugin = neoSyringePlugin.vite({ devtools: true });
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  let server: ViteServer;
  try {
    server = await vite.createServer({
      configFile: false,
      root: at.root,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, ws: false },
      optimizeDeps: { noDiscovery: true },
      plugins: [...(wholeTrees === undefined ? [] : [watching(wholeTrees)]), plugin],
    });
  } finally {
    log.mockRestore();
  }
  let open = 0;
  const host = http.createServer((req, res) => {
    if (req.url === '/__neosyringe/events') {
      open += 1;
      res.once('close', () => {
        open -= 1;
      });
    }
    server.middlewares(req, res);
  });
  await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', () => resolve()));
  const address = host.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  let closed = false;
  const closeVite = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await server.close();
  };
  closers.push(async () => {
    await closeVite();
    host.closeAllConnections();
    await new Promise<void>((resolve) => host.close(() => resolve()));
  });
  // No test writes before the watcher reports.
  await reported({ vite: server }, () => at.write('probe.txt', String(Date.now())));
  const key = Object.getOwnPropertySymbols(plugin).find((symbol) => symbol.description === 'neoSyringe.sessionState');
  if (key === undefined) throw new Error('missing session state key');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    vite: server,
    streams: () => open,
    listeners: () => EVENTS.reduce((sum, event) => sum + server.watcher.listenerCount(event), 0),
    state: () => Reflect.get(plugin, key) as { analysesBuilt?: number; openSessions?: number },
    closeVite,
  };
}

function assertBuilt(): void {
  if (!existsSync(path.join(repo, 'packages/unplugin/dist/index.cjs'))) throw new Error('run pnpm build');
}

/** Waits for the watcher of the dev server to report a change. `edit` is done again until it does: a new watcher reads its folders first. */
async function reported(server: Pick<Server, 'vite'>, edit: () => void): Promise<void> {
  let seen = false;
  server.vite.watcher.once('change', () => {
    seen = true;
  });
  edit();
  await vi.waitFor(() => {
    if (seen) return;
    edit();
    throw new Error('the watcher reports no change yet');
  }, { timeout: WAIT.timeout, interval: 250 });
}

interface Diagnostic {
  code?: string;
  severity: string;
  message: string;
  file: string;
  line: number;
  column?: number;
}

interface Graph {
  exportedVariableName?: string;
  sourceFileName?: string;
  nodes: unknown[];
  diagnostics?: Diagnostic[];
}

async function data(server: Server): Promise<{ status: number; text: string; graphs: Graph[] }> {
  const answer = await fetch(`${server.origin}/__neosyringe/data.json`);
  const text = await answer.text();
  return { status: answer.status, text, graphs: JSON.parse(text) as Graph[] };
}

/** The containers `data.json` draws, and every diagnostic it holds. */
function told(graphs: readonly Graph[]): { containers: string[]; errors: Diagnostic[] } {
  return {
    containers: graphs.filter((graph) => graph.nodes.length > 0).map((graph) => graph.exportedVariableName ?? '').sort(),
    errors: graphs.flatMap((graph) => graph.diagnostics ?? []).filter((diagnostic) => diagnostic.severity === 'error'),
  };
}

/**
 * A message of the terminal with the files of the root named from it, as the page names them. The terminal names a file in the
 * spelling the disk gives it, which the root handed to Vite may not have: a Windows 8.3 name of the temp folder.
 */
function fromRoot(message: string, root: string): string {
  const slashes = (file: string): string => file.replace(/\\/g, '/');
  return slashes(message).replaceAll(`${slashes(realpathSync.native(root))}/`, '').replaceAll(`${slashes(root)}/`, '');
}

/** What a transform throws: the errors of the analysis, or the place of the container it cannot read. */
interface Thrown {
  name?: string;
  analysisErrors?: { code: string; origin: { file: string }; line: number; character: number }[];
  fileName?: string;
  line?: number;
  character?: number;
}

/** The place of every error the terminal says of `files`, once each: `code file:line:column`. */
async function terminalPlaces(server: Server, at: Project, files: readonly string[]): Promise<string[]> {
  const said = new Set<string>();
  // Both sides in the spelling of the disk: see `fromRoot`.
  const root = realpathSync.native(at.root);
  const place = (code: string, file: string, line: number, character: number): string =>
    `${code} ${path.relative(root, realpathSync.native(path.resolve(at.root, file))).replace(/\\/g, '/')}:${line + 1}:${character + 1}`;
  for (const name of files) {
    const thrown = await server.vite.transformRequest(`/${name}`).then(() => undefined, (error: unknown) => error as Thrown);
    if (thrown === undefined) continue;
    for (const error of thrown.analysisErrors ?? []) said.add(place(error.code, error.origin.file, error.line, error.character));
    if (thrown.analysisErrors !== undefined) continue;
    // A container shape the build cannot read throws with its place and no code: the check names it `NEO_CONFIG_UNSUPPORTED`.
    const code = thrown.name === 'UnsupportedContainerShapeError' ? 'NEO_CONFIG_UNSUPPORTED' : String(thrown);
    said.add(place(code, thrown.fileName ?? name, thrown.line ?? 0, thrown.character ?? 0));
  }
  return [...said].sort();
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

interface Element {
  innerHTML: string;
  textContent: string;
  classList: { add: () => void; remove: () => void };
}

interface Drawn {
  data: { id: string; label?: string; isGroup?: boolean; source?: string; target?: string };
}

interface Page {
  readonly html: string;
  /** The URLs the script of the page opened a stream on. */
  readonly streamed: string[];
  readonly tabs: () => string[];
  /** The container whose graph is shown. */
  readonly selected: () => string | undefined;
  /** The labels of the boxes of the shown graph. */
  readonly boxes: () => string[];
  /** The text of the error panel, with no tag. */
  readonly errors: () => string;
  readonly text: (selector: string) => string;
  readonly select: (tab: number) => void;
  readonly close: () => void;
}

const unescaped = (html: string): string =>
  html.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** Opens the page as a browser does: its HTML, then its scripts, the graph library excepted. */
async function openPage(server: Server, url = '/__neosyringe/'): Promise<Page> {
  const html = await (await fetch(`${server.origin}${url}`)).text();
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map((match) => ({ attributes: match[1] ?? '', body: match[2] ?? '' }));
  const elements = new Map<string, Element>();
  const element = (name: string): Element => {
    const known = elements.get(name) ?? { innerHTML: '', textContent: '', classList: { add() {}, remove() {} } };
    elements.set(name, known);
    return known;
  };
  for (const script of scripts) {
    const id = /\bid="([^"]+)"/.exec(script.attributes)?.[1];
    if (id !== undefined) element(id).textContent = script.body;
  }
  const byId = (id: string): Element | null =>
    html.includes(`id="${id}"`) || [...elements.values()].some((known) => known.innerHTML.includes(`id="${id}"`)) ? element(id) : null;
  let clicked: ((event: unknown) => void) | undefined;
  let drawn: Drawn[] = [];
  const streamed: string[] = [];
  const aborts: AbortController[] = [];

  class Events {
    onmessage: ((event: { data: string }) => void) | null = null;

    constructor(target: string) {
      streamed.push(target);
      const abort = new AbortController();
      aborts.push(abort);
      void this.read(new URL(target, `${server.origin}${url}`), abort.signal).catch(() => {});
    }

    private async read(target: URL, signal: AbortSignal): Promise<void> {
      const answer = await fetch(target, { signal });
      const decoder = new TextDecoder();
      let pending = '';
      for await (const chunk of answer.body ?? []) {
        pending += decoder.decode(chunk as Uint8Array, { stream: true });
        const events = pending.split('\n\n');
        pending = events.pop() ?? '';
        for (const event of events) {
          if (event.startsWith('data: ')) this.onmessage?.({ data: event.slice('data: '.length) });
        }
      }
    }
  }

  const graph = { destroy() {}, one() {}, on() {}, fit() {}, edges: () => ({ style() {}, length: 0 }), elements: () => ({ removeClass() {} }) };
  const context = {
    document: {
      getElementById: byId,
      querySelector: (selector: string) => element(selector),
      addEventListener: (_type: string, listener: (event: unknown) => void) => {
        clicked = listener;
      },
    },
    window: { addEventListener() {} },
    cytoscape: (options: { elements: Drawn[] }) => {
      drawn = options.elements;
      return graph;
    },
    location: { reload() {} },
    EventSource: Events,
  };
  const code = scripts.slice(1).filter((script) => !script.attributes.includes('application/json')).map((script) => script.body);
  runInNewContext(code.join('\n;\n'), context);
  const close = (): void => {
    for (const abort of aborts) abort.abort();
  };
  closers.push(close);
  const shown = (name: string): string => elements.get(name)?.innerHTML ?? '';
  return {
    html,
    streamed,
    tabs: () => [...shown('tabs').matchAll(/data-tab="\d+">([^<]*)</g)].map((match) => match[1] ?? ''),
    selected: () => /class="varname">([^<]*)</.exec(shown('graph-area'))?.[1],
    boxes: () => drawn.filter((entry) => entry.data.source === undefined && !entry.data.isGroup).map((entry) => entry.data.label ?? '').sort(),
    errors: () => unescaped(shown('live-errors')),
    text: (selector) => elements.get(selector)?.textContent ?? '',
    select: (tab) => clicked?.({ target: { closest: () => ({ dataset: { tab: String(tab) } }) } }),
    close,
  };
}

/** Waits until `page` shows exactly these tabs. */
async function showsTabs(page: Page, names: readonly string[]): Promise<void> {
  await vi.waitFor(() => expect(page.tabs().sort()).toEqual([...names].sort()), WAIT);
}

/**
 * Waits for the page to be followed, then for the read the connection makes 250 ms later: a save made after this is one only
 * the watcher of its folder can report.
 */
async function followed(server: Server): Promise<void> {
  await vi.waitFor(() => expect(server.streams()).toBe(1), WAIT);
  await new Promise((resolve) => setTimeout(resolve, 1000));
}

/** A project whose `tsconfig.json` is in the folder above the Vite root. */
function above(include: readonly string[], files: Readonly<Record<string, string>>): Project {
  const at = project({ '../tsconfig.json': tsconfig(include), ...files });
  at.remove('tsconfig.json');
  return at;
}

/** The folders and files the process watches by itself. */
const watches = (): number => process.getActiveResourcesInfo().filter((resource) => resource === 'FSEventWrap').length;

// ---------------------------------------------------------------------------
// The tests
// ---------------------------------------------------------------------------

describe('the graph page of the Vite dev server', () => {
  it('every container, tsconfig', async () => {
    const at = project({ 'first.ts': container('first', 'One'), 'second.ts': container('second', 'Two') });
    const server = await serve(at);

    const page = await openPage(server);

    expect(page.tabs().sort()).toEqual(['first', 'second']);
    expect(told((await data(server)).graphs).containers).toEqual(['first', 'second']);
  }, SLOW);

  it('a generic interface is labelled with its type argument', async () => {
    const at = project({
      'first.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface Order {}
export interface Repo<T> { get(): T }
export class Orders implements Repo<Order> { get(): Order { return {}; } }
export const first = defineBuilderConfig({ injections: [{ token: useInterface<Repo<Order>>(), provider: Orders }] });
`,
    });
    const server = await serve(at);

    const page = await openPage(server);
    const { graphs } = await data(server);

    expect(page.boxes()).toEqual(['Repo<Order>']);
    expect(graphs.flatMap((graph) => Object.values((graph as { typeLabels?: Record<string, string> }).typeLabels ?? {}))).toEqual(['Repo<Order>']);
  }, SLOW);

  it('analyses only while asked', async () => {
    const at = project({ 'first.ts': container('first', 'One') });
    const server = await serve(at);
    const analyses = (): number => server.state().analysesBuilt ?? 0;
    await reported(server, () => at.write('first.ts', container('renamed', 'One')));
    expect(analyses(), 'no request yet').toBe(0);

    const page = await openPage(server);
    expect(analyses(), 'the page asked').toBeGreaterThan(0);
    await vi.waitFor(() => expect(server.streams()).toBe(1), WAIT);
    page.close();
    await vi.waitFor(() => expect(server.streams()).toBe(0), WAIT);

    const before = analyses();
    await reported(server, () => at.write('first.ts', container('later', 'One')));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(analyses(), 'no page is open').toBe(before);
    expect(told((await data(server)).graphs).containers).toEqual(['later']);
  }, SLOW);

  it('a save, selection kept', async () => {
    const at = project({ 'b.ts': container('beta', 'Two'), 'c.ts': container('gamma', 'Three') });
    const server = await serve(at);
    const page = await openPage(server);
    page.select(page.tabs().indexOf('gamma'));
    expect(page.selected()).toBe('gamma');

    at.write('a.ts', container('alpha', 'One'));

    await showsTabs(page, ['alpha', 'beta', 'gamma']);
    expect(page.selected()).toBe('gamma');
    expect(page.text('.topbar-meta')).toBe('1 package · 3 containers');

    at.write('c.ts', container('delta', 'Three'));

    await showsTabs(page, ['alpha', 'beta', 'delta']);
    expect(page.selected(), 'the selected one is gone').toBe(page.tabs()[0]);
  }, SLOW);

  it('a refused container', async () => {
    const at = project({ 'good.ts': container('good', 'One'), 'bad.ts': REFUSED });
    const server = await serve(at);
    const terminal = await server.vite.transformRequest('/bad.ts').then(() => '', (error: unknown) => String(error));
    const [, line, code] = /bad\.ts:(\d+):\d+ error (NEO_\w+)/.exec(terminal) ?? [];
    expect(code, terminal).toBeDefined();

    const page = await openPage(server);

    expect(page.tabs().sort()).toEqual(['good', 'refused']);
    const [error] = told((await data(server)).graphs).errors;
    expect({ code: error?.code, file: error?.file, line: error?.line }).toEqual({ code, file: 'bad.ts', line: Number(line) });
    expect(page.errors()).toContain(`bad.ts:${line}`);
    expect(page.errors()).toContain(code);
    expect(page.errors()).toContain(error?.message);

    at.write('bad.ts', container('refused', 'Needs'));

    await vi.waitFor(() => expect(page.errors().trim()).toBe(''), WAIT);
    expect(page.tabs().sort()).toEqual(['good', 'refused']);
  }, SLOW);

  it('a refusal with no graph', async () => {
    const at = project({ 'good.ts': container('good', 'One'), 'bad.ts': NO_GRAPH });
    const server = await serve(at);

    const page = await openPage(server);

    expect(page.tabs()).toEqual(['good']);
    expect(page.errors()).toContain('bad.ts:3');
    expect(page.errors()).toContain('must be assigned to a variable');
    const answer = await data(server);
    const entry = answer.graphs.find((graph) => graph.nodes.length === 0);
    expect(entry?.diagnostics?.map(({ code, file, line }) => ({ code, file, line }))).toEqual([{ code: 'NEO_CONFIG_UNSUPPORTED', file: 'bad.ts', line: 3 }]);

    at.write('bad.ts', container('fixed', 'Held'));

    await showsTabs(page, ['fixed', 'good']);
    expect(page.errors().trim()).toBe('');
  }, SLOW);

  it('an unreadable project', async () => {
    const at = project({ 'tsconfig.json': '{ "compilerOptions": ', 'good.ts': container('good', 'One') });
    const server = await serve(at);
    const messages = async (): Promise<{ status: number; messages: string }> => {
      const answer = await data(server);
      return { status: answer.status, messages: told(answer.graphs).errors.map((error) => error.message).join('\n') };
    };

    const page = await openPage(server);

    const unreadable = await messages();
    expect(unreadable.status).toBe(200);
    expect(unreadable.messages).toContain('tsconfig.json');
    expect(unreadable.messages).not.toContain(at.root);
    expect(page.errors()).toContain('tsconfig.json');

    at.write('tsconfig.json', tsconfig(['*.ts']));
    await showsTabs(page, ['good']);
    expect(page.errors().trim()).toBe('');

    at.write('tsconfig.json', tsconfig(['nothing/*.ts']));
    await vi.waitFor(() => expect(page.errors()).toContain('includes no file'), WAIT);
    expect(page.tabs()).toEqual([]);

    at.remove('tsconfig.json');
    const missing = await messages();
    expect(missing.status).toBe(200);
    expect(missing.messages).toContain('Could not find tsconfig.json');
  }, SLOW);

  it('the live policy', async () => {
    const at = project({ 'good.ts': container('good', 'One') });
    const server = await serve(at);
    const { buildStandaloneHtml } = pluginRequire('@djodjonx/neosyringe-ui') as { buildStandaloneHtml: (graphs: unknown[]) => string };
    const policy = (html: string): string[] =>
      (/http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? '')
        .replace(/'nonce-[^']+'/, "'nonce'").split(';').map((directive) => directive.trim()).filter(Boolean).sort();

    const page = await openPage(server, '/__neosyringe');

    expect(policy(page.html)).toEqual([...policy(buildStandaloneHtml([])), "connect-src 'self'"].sort());
    const nonce = /script-src 'nonce-([^']+)'/.exec(page.html)?.[1];
    for (const tag of page.html.match(/<script\b[^>]*>/g) ?? []) expect(tag).toContain(`nonce="${nonce}"`);
    expect(page.streamed).toEqual(['/__neosyringe/events']);
  }, SLOW);

  it('two pages', async () => {
    const at = project({ 'first.ts': container('first', 'One') });
    const server = await serve(at);
    const one = await openPage(server);
    const two = await openPage(server, '/__neosyringe');

    at.write('second.ts', container('second', 'Two'));

    await showsTabs(one, ['first', 'second']);
    await showsTabs(two, ['first', 'second']);
  }, SLOW);

  it('closing leaves nothing open', async () => {
    const at = project({ 'first.ts': container('first', 'One') });
    const server = await serve(at);
    const idle = server.listeners();
    const one = await openPage(server);
    const two = await openPage(server);
    await vi.waitFor(() => expect(server.streams()).toBe(2), WAIT);
    expect(server.listeners(), 'the open pages listen').toBeGreaterThan(idle);

    one.close();
    two.close();

    await vi.waitFor(() => expect({ streams: server.streams(), listeners: server.listeners() }).toEqual({ streams: 0, listeners: idle }), WAIT);

    await openPage(server);
    await vi.waitFor(() => expect(server.streams()).toBe(1), WAIT);
    // A save that waits for its read when the server closes.
    await reported(server, () => at.write('first.ts', container('renamed', 'One')));
    const before = server.state().analysesBuilt;

    await server.closeVite();

    await vi.waitFor(() => expect(server.streams()).toBe(0), WAIT);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(server.state().analysesBuilt, 'no timer is left').toBe(before);
    expect(server.state().openSessions ?? 0).toBe(0);
    const late = await fetch(`${server.origin}/__neosyringe/events`);
    expect(late.status, 'a page that asks again is told to stop').toBe(204);
  }, SLOW);

  it('a token call the terminal refuses', async () => {
    const call = "import { useInterface } from '@djodjonx/neosyringe';\nexport const token = useInterface<{ a: string }>();\n";
    const at = project({ 'bad.ts': `${call}${container('bad', 'One')}`, 'other.ts': call });
    const server = await serve(at);
    const refused: { file: string; line: number; code: string }[] = [];
    for (const file of ['bad.ts', 'other.ts']) {
      const terminal = await server.vite.transformRequest(`/${file}`).then(() => '', (error: unknown) => String(error));
      const [, line, code] = new RegExp(`${file.replace('.', '\\.')}:(\\d+):\\d+ error (NEO_\\w+)`).exec(terminal) ?? [];
      expect(code, terminal).toBe('NEO_TOKEN_UNSUPPORTED');
      refused.push({ file, line: Number(line), code: code ?? '' });
    }

    const page = await openPage(server);

    const { errors } = told((await data(server)).graphs);
    expect(errors.map((error) => ({ file: error.file, line: error.line, code: error.code }))).toEqual(refused);
    for (const { file, line, code } of refused) expect(page.errors()).toContain(`${file}:${line}`);
    expect(page.errors()).toContain('NEO_TOKEN_UNSUPPORTED');
    expect(page.tabs()).toEqual(['bad']);
  }, SLOW);

  it('a resolve call the terminal refuses', async () => {
    const at = project({
      'good.ts': container('good', 'One'),
      'use.ts': "import { good } from './good';\nexport class Absent {}\nexport const absent = good.resolve(Absent);\n",
    });
    const server = await serve(at);
    const terminal = await server.vite.transformRequest('/use.ts').then(() => '', (error: unknown) => String(error));

    const page = await openPage(server);

    const { containers, errors } = told((await data(server)).graphs);
    expect(containers).toEqual(['good']);
    expect(errors.map(({ code, file, line }) => ({ code, file, line }))).toEqual([{ code: 'NEO_MISSING_PROVIDER', file: 'use.ts', line: 3 }]);
    expect(fromRoot(terminal, at.root)).toContain(errors[0]?.message);
    expect(page.errors()).toContain('use.ts:3');
  }, SLOW);

  it('a script the terminal does not read', async () => {
    const at = project({ 'good.ts': container('good', 'One'), 'other.mts': container('other', 'Two') }, ['*.ts', '*.mts']);
    const server = await serve(at);
    const terminal = await server.vite.transformRequest('/other.mts').then(() => '', (error: unknown) => String(error));
    expect(terminal).toContain('.mts is not supported');

    const page = await openPage(server);

    const { errors } = told((await data(server)).graphs);
    expect(errors.map((error) => error.file)).toEqual(['other.mts']);
    expect(fromRoot(terminal, at.root)).toContain(errors[0]?.message);
    expect(page.errors()).toContain(errors[0]?.message);
  }, SLOW);

  it('a script of another package the terminal does not read', async () => {
    const whole = JSON.parse(tsconfig(['*.ts'])) as { compilerOptions: object };
    const at = project({
      'vendor/lib/package.json': JSON.stringify({ name: 'linked-lib' }),
      'vendor/lib/held.js': "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nexport class Held {}\nexport const held = defineBuilderConfig({ injections: [{ token: Held }] });\n",
      'tsconfig.json': JSON.stringify({ ...whole, compilerOptions: { ...whole.compilerOptions, allowJs: true } }),
      'app.ts': `${IMPORT}import { held } from './vendor/lib/held.js';\nexport const app = defineBuilderConfig({ useContainer: held, injections: [] });\n`,
    });
    const server = await serve(at);
    const terminal = await server.vite.transformRequest('/vendor/lib/held.js')
      .then(() => '', (error: unknown) => String(error));
    expect(terminal).toContain('It belongs to another package: compile the package with the transformer.');

    await openPage(server);

    const { errors } = told((await data(server)).graphs);
    const refused = errors.filter((error) => error.file === 'vendor/lib/held.js');
    expect(refused.map((error) => error.message)).toEqual(['[NeoSyringe] .js is not supported: vendor/lib/held.js. It belongs to another package: compile the package with the transformer.']);
  }, SLOW);

  it('a saved JavaScript dependency', async () => {
    const whole = JSON.parse(tsconfig(['*.ts'])) as { compilerOptions: object };
    const service = (parameter: string): string => `export class Dependency {}\nexport class Service {\n  ${parameter}\n}\n`;
    const at = project({
      'tsconfig.json': JSON.stringify({ ...whole, compilerOptions: { ...whole.compilerOptions, allowJs: true } }),
      's.js': service('constructor() {}'),
      'app.ts': `${IMPORT}import { Service } from './s.js';\nexport const app = defineBuilderConfig({ injections: [{ token: Service }] });\n`,
    });
    const server = await serve(at);
    const page = await openPage(server);
    expect(page.errors().trim()).toBe('');
    await followed(server);

    at.write('s.js', service('/** @param {Dependency} dependency */\n  constructor(dependency) {}'));

    await vi.waitFor(() => expect(page.errors()).toContain('NEO_'), WAIT);
  }, SLOW);

  it('messages name what is outside the root from the root', async () => {
    for (const extended of ['../app-shared/tsconfig.json', '../tsconfig.base.json']) {
      const at = project({ 'tsconfig.json': JSON.stringify({ extends: extended, include: ['*.ts'] }), 'good.ts': container('good', 'One') });
      const server = await serve(at);

      const answer = await data(server);

      const messages = told(answer.graphs).errors.map((error) => error.message).join('\n');
      expect(messages).toContain(`'${extended}'`);
      expect(answer.text).not.toContain(at.base);
    }
  }, SLOW);

  it('a container that imports one left out is given no error of its own', async () => {
    const HEAD = "import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';\n";
    const service = (name: string, needs?: string): string => `export class ${name} {${needs ? ` constructor(readonly needed: ${needs}) {}` : ''}}\n`;
    const inFunction = 'export function build() { return defineBuilderConfig({ injections: [] }); }\n';
    const at = project({
      'parent.ts': `${HEAD}${service('P')}export const root = defineBuilderConfig({ injections: [{ token: P }] });\n${inFunction}`,
      'child.ts': `${HEAD}import { root, P } from './parent';\n${service('N', 'P')}export const child = defineBuilderConfig({ useContainer: root, injections: [{ token: N }] });\n`,
      'grand.ts': `${HEAD}import { child } from './child';\nimport { P } from './parent';\n${service('G', 'P')}export const grand = defineBuilderConfig({ useContainer: child, injections: [{ token: G }] });\n`,
      'part.ts': `${HEAD}${service('Q')}export const part = definePartialConfig({ injections: [{ token: Q }] });\n${inFunction}`,
      'user.ts': `${HEAD}import { part, Q } from './part';\n${service('M', 'Q')}export const user = defineBuilderConfig({ extends: [part], injections: [{ token: M }] });\n`,
      'other.ts': container('other', 'Alone'),
    });
    const server = await serve(at);
    const terminal = new Map<string, string>();
    for (const file of ['parent.ts', 'child.ts', 'grand.ts', 'part.ts', 'user.ts']) {
      terminal.set(file, await server.vite.transformRequest(`/${file}`).then(() => '', (error: unknown) => String(error)));
      expect(terminal.get(file), file).not.toBe('');
    }

    const page = await openPage(server);

    const { errors } = told((await data(server)).graphs);
    expect(errors.map((error) => error.file).sort()).toEqual(['parent.ts', 'part.ts']);
    for (const error of errors) expect(terminal.get(error.file)).toContain(error.message);
    expect(page.errors()).not.toContain('NEO_MISSING_PROVIDER');
    expect(page.tabs()).toEqual(['other']);
  }, SLOW);

  /** A file of a container that cannot be read, with a readable one, one that misses a dependency, and a partial. */
  const UNREADABLE = "import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';\n"
    + 'export class K {}\nexport interface T { a: string }\nexport class P {}\nexport class Needy { constructor(readonly k: K) {} }\n'
    + 'export const root = defineBuilderConfig({ injections: [{ token: P }] });\n'
    + 'export const short = defineBuilderConfig({ injections: [{ token: Needy }] });\n'
    + 'export const part = definePartialConfig({ injections: [{ token: K }] });\n'
    + 'export function build() { return defineBuilderConfig({ injections: [] }); }\n';
  const own = (link: string): string => `export class Own {}\nexport const own = defineBuilderConfig({ ${link}, injections: [{ token: Own }] });\n`;
  const OF_ITS_OWN = ['NEO_CONFIG_UNSUPPORTED bad.ts', 'NEO_MISSING_PROVIDER resolve.ts', 'NEO_TOKEN_UNSUPPORTED token.ts'];
  const OF_THE_OTHER = ['NEO_CONFIG_UNSUPPORTED bad.ts'];

  it.each([
    ['imports a class', "import { K } from './bad';\nexport const held = K;\n", OF_ITS_OWN],
    ['imports a type', "import type { T } from './bad';\nexport const held: T = { a: '' };\n", OF_ITS_OWN],
    ['useContainer', `import { root } from './bad';\n${own('useContainer: root')}`, OF_THE_OTHER],
    ['extends', `import { part } from './bad';\n${own('extends: [part]')}`, OF_THE_OTHER],
    ['a grandchild', `import { child } from './mid';\n${own('useContainer: child')}`, OF_THE_OTHER],
  ])('a file that depends on an unreadable one has the errors of the terminal: %s', async (_, depends, expected) => {
    const marked = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";
    const files = {
      'bad.ts': UNREADABLE,
      'good.ts': container('good', 'One'),
      'mid.ts': `${IMPORT}import { root } from './bad';\nexport class Mid {}\nexport const child = defineBuilderConfig({ useContainer: root, injections: [{ token: Mid }] });\n`,
      'resolve.ts': `${marked}import { good } from './good';\n${depends}export class Absent {}\nexport const absent = good.resolve(Absent);\n`,
      'token.ts': `${marked}${depends}export const token = useInterface<{ a: string }>();\n`,
    };
    const at = project(files);
    const server = await serve(at);
    const terminal = await terminalPlaces(server, at, Object.keys(files));
    expect(terminal.map((place) => place.slice(0, place.indexOf(':')))).toEqual(expected);

    await openPage(server);

    const { containers, errors } = told((await data(server)).graphs);
    expect(errors.map(({ code, file, line, column }) => `${code} ${file}:${line}:${column}`).sort()).toEqual(terminal);
    expect(containers).toEqual(['good']);
  }, SLOW);

  describe.each(PATHS)('outside the root, %s', (_, whole) => {
    beforeEach(() => {
      wholeTrees = whole;
    });
    afterEach(() => {
      wholeTrees = undefined;
    });

    it('a dependency outside the root', async () => {
      const service = (parameter: string): string => `export class Dependency {}\nexport class Service { constructor(${parameter}) {} }\n`;
      const at = project({
        '../shared/service.ts': service(''),
        'app.ts': `${IMPORT}import { Service } from '../shared/service';\nexport const app = defineBuilderConfig({ injections: [{ token: Service }] });\n`,
      });
      const server = await serve(at);
      const page = await openPage(server);
      expect(page.boxes()).toEqual(['Service']);

      // The connection reads once more after 250 ms. A save made after that is one only the watcher can report.
      await vi.waitFor(() => expect(server.streams()).toBe(1), WAIT);
      await new Promise((resolve) => setTimeout(resolve, 1000));

      at.write('../shared/service.ts', service('readonly dependency: Dependency'));

      await vi.waitFor(() => expect(page.boxes()).toEqual(['Dependency', 'Service']), WAIT);
    }, SLOW);

    it('added and deleted files', async () => {
      const at = project({ 'first.ts': container('first', 'One'), '../shared/kept.ts': container('kept', 'Kept') }, ['*.ts', '../shared/*.ts']);
      const server = await serve(at);
      const page = await openPage(server);
      expect(page.tabs().sort()).toEqual(['first', 'kept']);

      at.write('inside.ts', container('inside', 'Two'));
      await showsTabs(page, ['first', 'inside', 'kept']);
      at.write('../shared/outside.ts', container('outside', 'Three'));
      await showsTabs(page, ['first', 'inside', 'kept', 'outside']);
      at.remove('../shared/outside.ts');
      await showsTabs(page, ['first', 'inside', 'kept']);
      at.remove('inside.ts');
      await showsTabs(page, ['first', 'kept']);
    }, SLOW);

    it('page and data.json agree', async () => {
      const at = project({ 'good.ts': container('good', 'One'), '../shared/other.ts': container('other', 'Two') }, ['*.ts', '../shared/*.ts']);
      const server = await serve(at);
      const page = await openPage(server);

      at.write('../shared/bad.ts', REFUSED);
      await showsTabs(page, ['good', 'other', 'refused']);

      const answer = await data(server);
      const { containers, errors } = told(answer.graphs);
      expect(page.tabs().sort()).toEqual(containers);
      expect(errors.map((error) => error.file)).toEqual(['../shared/bad.ts']);
      for (const error of errors) {
        expect(page.errors()).toContain(`${error.file}:${error.line}`);
        expect(page.errors()).toContain(error.message);
      }
      const reloaded = await openPage(server);
      expect(reloaded.tabs().sort()).toEqual(containers);
      expect(reloaded.errors()).toBe(page.errors());
      expect(answer.graphs.map((graph) => graph.sourceFileName).sort()).toEqual(['../shared/bad.ts', '../shared/other.ts', 'good.ts']);
      for (const text of [answer.text, reloaded.html]) expect(text).not.toContain(at.base);
    }, SLOW);

    it('a file added beside the configuration, above the root', async () => {
      const at = above(['*.ts', 'app/*.ts'], { 'first.ts': container('first', 'One') });
      const server = await serve(at);
      const page = await openPage(server);
      expect(page.tabs()).toEqual(['first']);
      await followed(server);

      at.write('../extra.ts', container('extra', 'Two'));
      await showsTabs(page, ['extra', 'first']);

      at.remove('../extra.ts');
      await showsTabs(page, ['first']);
    }, SLOW);

    it('a file added in a new folder above the root', async () => {
      // `lib` holds no source yet: no file of the program names it.
      const at = above(['**/*.ts'], { 'first.ts': container('first', 'One'), '../lib/notes.txt': '' });
      const server = await serve(at);
      const page = await openPage(server);
      await followed(server);

      at.write('../lib/x.ts', container('x', 'Two'));
      await showsTabs(page, ['first', 'x']);

      at.write('../lib/deeper/y.ts', container('y', 'Three'));
      await showsTabs(page, ['first', 'x', 'y']);

      // A folder that comes empty, then takes its first source.
      at.write('../later/notes.txt', '');
      await new Promise((resolve) => setTimeout(resolve, 1000));
      at.write('../later/z.ts', container('z', 'Four'));
      await showsTabs(page, ['first', 'x', 'y', 'z']);
    }, SLOW);

    it('a first file in an include folder that did not exist', async () => {
      const at = project({ 'first.ts': container('first', 'One') }, ['*.ts', '../shared/*.ts']);
      const server = await serve(at);
      const page = await openPage(server);
      await followed(server);

      at.write('../shared/kept.ts', container('kept', 'Two'));

      await showsTabs(page, ['first', 'kept']);
    }, SLOW);

    it('an extended configuration repaired, outside the root', async () => {
      const whole = JSON.parse(tsconfig(['*.ts'])) as { compilerOptions: object; include: string[] };
      const base = JSON.stringify({ compilerOptions: whole.compilerOptions });
      const at = project({ 'tsconfig.json': JSON.stringify({ extends: '../base', include: whole.include }), 'good.ts': container('good', 'One') });
      const server = await serve(at);
      const page = await openPage(server);
      expect(page.errors()).toContain('base');
      await followed(server);
      const repaired = async (): Promise<void> => {
        await vi.waitFor(() => expect({ tabs: page.tabs(), errors: page.errors().trim() }).toEqual({ tabs: ['good'], errors: '' }), WAIT);
      };

      at.write('../base.json', base);
      await repaired();

      at.write('../base.json', '{ "compilerOptions": ');
      await vi.waitFor(() => expect(page.errors()).toContain('Expression expected.'), WAIT);
      // The words for a configuration cut short differ between TypeScript versions: a server started on it says them.
      const terminal = await (await serve(at)).vite.transformRequest('/good.ts').then(() => '', (error: unknown) => String(error));
      const said = told((await data(server)).graphs).errors.map((error) => error.message.slice(error.message.indexOf('tsconfig.json: ') + 'tsconfig.json: '.length));
      expect(said).toHaveLength(1);
      expect(terminal).toContain(said[0]);
      at.write('../base.json', base);
      await repaired();
    }, SLOW);

    it('no folder stays watched once no page is open', async () => {
      const at = above(['**/*.ts'], { 'first.ts': container('first', 'One'), '../lib/x.ts': container('x', 'Two') });
      const server = await serve(at);
      const idle = watches();

      const page = await openPage(server);
      await followed(server);
      expect(watches(), 'an open page follows folders').toBeGreaterThan(idle);
      page.close();
      await vi.waitFor(() => expect(watches()).toBe(idle), WAIT);

      await openPage(server);
      await followed(server);
      await server.closeVite();
      await vi.waitFor(() => expect(watches()).toBeLessThanOrEqual(idle), WAIT);
    }, SLOW);

    it('a large tree above the root', async () => {
      const FOLDERS = 1200;
      const at = above(['**/*.ts'], { 'first.ts': container('first', 'One') });
      for (let n = 0; n < FOLDERS; n += 1) mkdirSync(path.join(at.base, 'many', String(n)), { recursive: true });
      const server = await serve(at);
      const idle = watches();
      const page = await openPage(server);
      await followed(server);
      // A tree held with one handle takes a few; a folder at a time takes one for each.
      expect(watches() - idle).toBeLessThanOrEqual(whole ? 5 : FOLDERS + 10);

      at.write('../many/700/x.ts', container('x', 'Two'));

      await showsTabs(page, ['first', 'x']);
      page.close();
      await vi.waitFor(() => expect(watches()).toBe(idle), WAIT);
    }, SLOW);

    it('a save in an excluded folder analyses nothing', async () => {
      const whole = JSON.parse(tsconfig(['**/*.ts'])) as object;
      const at = project({
        '../tsconfig.json': JSON.stringify({ ...whole, exclude: ['generated'] }),
        '../generated/deep/old.ts': 'export const old = 1;\n',
        '../lib/kept.ts': container('kept', 'One'),
      });
      at.remove('tsconfig.json');
      const server = await serve(at);
      const page = await openPage(server);
      expect(page.tabs()).toEqual(['kept']);
      await followed(server);
      const before = server.state().analysesBuilt;

      at.write('../generated/deep/new.ts', 'export const made = 1;\n');
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(server.state().analysesBuilt).toBe(before);

      at.write('../lib/other.ts', container('other', 'Two'));
      await showsTabs(page, ['kept', 'other']);
    }, SLOW);

    it('a file added under a folder that holds a program file, above the root', async () => {
      const at = above(['**/*.ts'], { 'first.ts': container('first', 'One'), '../lib/a.ts': container('a', 'Two'), '../lib/sub/notes.txt': '' });
      const server = await serve(at);
      const page = await openPage(server);
      await followed(server);

      at.write('../lib/sub/x.ts', container('x', 'Three'));
      await showsTabs(page, ['a', 'first', 'x']);

      // A folder made later under it, empty at first.
      at.write('../lib/later/notes.txt', '');
      await new Promise((resolve) => setTimeout(resolve, 1000));
      at.write('../lib/later/z.ts', container('z', 'Four'));
      await showsTabs(page, ['a', 'first', 'x', 'z']);
    }, SLOW);

    it('a linked folder under a tree above the root', async () => {
      const elsewhere = project({ 'sub/kept.ts': container('kept', 'Two') });
      const at = above(['**/*.ts'], { 'first.ts': container('first', 'One') });
      symlinkSync(elsewhere.root, path.join(at.base, 'lib'), 'junction');
      const server = await serve(at);
      const page = await openPage(server);
      expect(page.tabs().sort()).toEqual(['first', 'kept']);
      await followed(server);

      elsewhere.write('sub/kept.ts', container('renamed', 'Two'));

      await showsTabs(page, ['first', 'renamed']);
    }, SLOW);
  });

  it('the docs match', () => {
    const read = (file: string, heading: string): string => {
      const text = readFileSync(path.join(repo, file), 'utf8');
      const start = text.indexOf(heading);
      expect(start, `${file}: ${heading}`).toBeGreaterThanOrEqual(0);
      const end = text.indexOf('\n## ', start + heading.length);
      return text.slice(start, end === -1 ? undefined : end);
    };
    const guide = read('docs/tools/graph.md', '## Vite dev server');
    const option = read('docs/api/plugin-options.md', '## `devtools`');
    const missing = [
      ...['every container', 'deno.json', 'a file a container reads', 'add or delete', 'error', 'No page open', 'connects to its own origin only'].filter((words) => !guide.includes(words)),
      ...['updates', 'errors'].filter((words) => !option.includes(words)),
    ];

    expect(missing).toEqual([]);
  });
});
