import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { nameOfToken, type HostMessage, type PanelState } from '../src/panel/protocol';

/**
 * Host tests load the built extension with a stand-in for the `vscode` module.
 * The worker is the real one. `vscode` is the only replacement: it keeps what the page is given to show, in `pages`.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const packageRoot = path.join(repoRoot, 'packages/vscode-extension');
const originalPostMessage = Worker.prototype.postMessage;

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'Bundler',
    strict: true,
    skipLibCheck: true,
    types: [] as string[],
    noEmit: true,
    lib: ['ES2022'],
  },
  include: ['src'],
};

const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Service {}',
  'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  '',
].join('\n');

const SECOND = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Second {}',
  'export const container = defineBuilderConfig({ injections: [{ token: Second }] });',
  '',
].join('\n');

const UNASSIGNED = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'defineBuilderConfig({ injections: [] });',
  '',
].join('\n');

interface RequestMessage {
  id: number;
  workspaceRoot: string;
  tsconfigs: string[] | null;
}

interface SaveDocument {
  languageId: string;
  uri: { fsPath: string };
}

interface ShownEditor {
  file: string;
  column: number | undefined;
  selection: [number, number, number, number] | undefined;
}

interface PostSpy {
  mock: { calls: unknown[][]; contexts: readonly unknown[] };
  mockImplementationOnce: (fn: (message: unknown) => void) => void;
}

interface Loaded {
  deactivate: () => void;
  save: (languageId: string, file: string) => void;
  show: () => Promise<void>;
  showGraph: (file?: string, offset?: number) => void;
  panelsCreated: () => number;
  reveals: () => number;
  message: (value: unknown) => void;
  /** The states the page was given, as text. */
  pages: string[];
  /** Every message the page was given. */
  posted: HostMessage[];
  /** The page itself, each time it was written. */
  shells: string[];
  opened: unknown[];
  /** The editors that were shown. */
  shown: ShownEditor[];
  editor: { active?: { file: string; offset: number }; columns: Array<{ file: string; column: number }> };
  warnings: string[];
  /** The text of a virtual document, as the editor asks for it. */
  virtual: (key: string) => string | undefined;
  outputLines: string[];
  panel: { title: string };
  setVisible: (visible: boolean) => void;
  fireViewState: () => void;
  spy: PostSpy;
}

function slash(file: string): string {
  return file.replaceAll('\\', '/');
}

function isRequest(value: unknown): value is RequestMessage {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('workspaceRoot' in value) || !('tsconfigs' in value)) return false;
  const { id, workspaceRoot, tsconfigs } = value;
  return typeof id === 'number'
    && typeof workspaceRoot === 'string'
    && (tsconfigs === null || (Array.isArray(tsconfigs) && tsconfigs.every((item) => typeof item === 'string')));
}

function writeProject(root: string, dir: string, source: string): void {
  const project = path.join(root, dir);
  mkdirSync(path.join(project, 'src'), { recursive: true });
  writeFileSync(path.join(project, 'tsconfig.json'), `${JSON.stringify(TSCONFIG, null, 2)}\n`);
  writeFileSync(path.join(project, 'src', 'container.ts'), source);
}

function services(names: readonly string[]): string {
  const classes = names.map((name) => `export class ${name} {}`).join('\n');
  const injections = names.map((name) => `{ token: ${name} }`).join(',\n  ');
  return [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    classes,
    'export const container = defineBuilderConfig({ injections: [',
    `  ${injections},`,
    '] });',
    '',
  ].join('\n');
}

let extDir = '';
const scratch: string[] = [];
const extensionDirs: string[] = [];
const restores: Array<{ path: string; mode: number }> = [];
let current: Loaded | undefined;

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
}

function lockExtension(root: string): void {
  const files: string[] = [];
  const dirs = [root];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, name.name);
      if (name.isDirectory()) {
        dirs.push(abs);
        walk(abs);
      } else {
        files.push(abs);
      }
    }
  };
  walk(root);
  const saved = [
    ...dirs.map((dir) => ({ path: dir, mode: statSync(dir).mode & 0o777 })),
    ...files.map((file) => ({ path: file, mode: statSync(file).mode & 0o777 })),
  ];
  for (const file of files) chmodSync(file, 0o444);
  for (const dir of [...dirs].reverse()) chmodSync(dir, 0o555);
  restores.push(...saved);
}

function copyExtension(target: string): void {
  mkdirSync(path.join(target, 'dist'), { recursive: true });
  mkdirSync(path.join(target, 'media'), { recursive: true });
  cpSync(path.join(packageRoot, 'dist/extension.js'), path.join(target, 'dist/extension.js'));
  const worker = path.join(packageRoot, 'dist/analysisWorker.js');
  if (existsSync(worker)) cpSync(worker, path.join(target, 'dist/analysisWorker.js'));
  for (const name of readdirSync(path.join(packageRoot, 'dist'))) {
    if (/^lib\..*\.d\.ts$/.test(name)) {
      cpSync(path.join(packageRoot, 'dist', name), path.join(target, 'dist', name));
    }
  }
  for (const name of ['map.js', 'map.css', 'codicon.ttf']) cpSync(path.join(packageRoot, 'media', name), path.join(target, 'media', name));
  mkdirSync(path.join(target, 'node_modules/vscode'), { recursive: true });
  writeFileSync(
    path.join(target, 'node_modules/vscode/index.js'),
    'module.exports = globalThis.__neosyringeVscode;\n',
  );
}

function workerOf(loaded: Loaded): Worker | undefined {
  const context = loaded.spy.mock.contexts[0];
  return context instanceof Worker ? context : undefined;
}

function workersOf(loaded: Loaded): Worker[] {
  const found: Worker[] = [];
  for (const context of loaded.spy.mock.contexts) {
    if (context instanceof Worker && !found.includes(context)) found.push(context);
  }
  return found;
}

function rememberExtension(dir: string): void {
  if (!extensionDirs.includes(dir)) extensionDirs.push(dir);
}

function listing(root: string): Record<string, { size: number; mtimeMs: number }> {
  const found: Record<string, { size: number; mtimeMs: number }> = {};
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, name.name);
      if (name.isDirectory()) {
        walk(abs);
        continue;
      }
      const rel = path.relative(root, abs).split(path.sep).join('/');
      const info = statSync(abs);
      found[rel] = { size: info.size, mtimeMs: info.mtimeMs };
    }
  };
  walk(root);
  return found;
}

function policyNonce(page: string): string {
  const match = page.match(/'nonce-([^']+)'/);
  if (match === null || match[1] === undefined) throw new Error('missing nonce');
  return match[1];
}

/** The file of the first container the page was given. */
function sourcePathOf(page: string): string {
  const file = (JSON.parse(page) as PanelState).projects[0]?.containers[0]?.place.file;
  if (file === undefined) throw new Error('no container on the page');
  return file;
}

interface FakeUri {
  fsPath: string;
  path: string;
  scheme: string;
  toString(): string;
}

interface Loading {
  ext?: string;
  /** The page says it listens. `false`: the test says it. */
  listens?: boolean;
}

function load(workspace: string, ext = extDir, { listens = true }: Loading = {}): Loaded {
  rememberExtension(ext);
  const pages: string[] = [];
  const posted: HostMessage[] = [];
  const shells: string[] = [];
  const shown: ShownEditor[] = [];
  const editor: Loaded['editor'] = { columns: [] };
  const warnings: string[] = [];
  const documents: Array<{ uri: FakeUri; getText: () => string }> = [];
  let provider: { provideTextDocumentContent(uri: FakeUri): string } | undefined;
  const opened: unknown[] = [];
  const outputLines: string[] = [];
  let onMessage: ((value: unknown) => void) | undefined;
  const saves: Array<(document: SaveDocument) => void> = [];
  const commands = new Map<string, (file?: string, offset?: number) => void>();
  let created = 0;
  let revealed = 0;
  const viewListeners: Array<(event: { webviewPanel: { visible: boolean } }) => void> = [];
  const disposeListeners: Array<() => void> = [];
  const state = { visible: true };
  const uri = {
    file(fsPath: string): FakeUri {
      return { fsPath, path: fsPath, scheme: 'file', toString: () => `file:${fsPath}` };
    },
    from(parts: { scheme: string; path: string }): FakeUri {
      return { ...parts, fsPath: parts.path, toString: () => `${parts.scheme}:${parts.path}` };
    },
    joinPath(base: { fsPath: string }, ...parts: string[]) {
      return { fsPath: path.join(base.fsPath, ...parts) };
    },
  };
  const webview = {
    cspSource: 'https://webview.test',
    asWebviewUri(resource: { fsPath: string }) {
      return { toString: () => `https://webview.test${resource.fsPath}`, fsPath: resource.fsPath };
    },
    postMessage(message: HostMessage) {
      posted.push(message);
      if (message.command === 'state') pages.push(JSON.stringify(message.state));
      return Promise.resolve(true);
    },
    onDidReceiveMessage(handler: (value: unknown) => void) {
      onMessage = handler;
      return { dispose() {} };
    },
    set html(value: string) {
      shells.push(value);
      if (listens) queueMicrotask(() => onMessage?.({ command: 'ready' }));
    },
    get html() {
      return shells.at(-1) ?? '';
    },
  };
  const panel = {
    title: 'NeoSyringe Graph',
    viewColumn: 2,
    get visible() {
      return state.visible;
    },
    webview,
    reveal() {
      revealed += 1;
    },
    dispose() {
      for (const listener of disposeListeners.splice(0)) listener();
    },
    onDidDispose(listener: () => void) {
      disposeListeners.push(listener);
      return { dispose() {} };
    },
    onDidChangeViewState(listener: (event: { webviewPanel: { visible: boolean } }) => void) {
      viewListeners.push(listener);
      return { dispose() {} };
    },
  };
  const api = {
    Uri: uri,
    ViewColumn: { Beside: -2, One: 1 },
    RelativePattern: class RelativePattern {},
    Range: class Range {
      readonly at: [number, number, number, number];
      constructor(...at: [number, number, number, number]) {
        this.at = at;
      }
    },
    EventEmitter: class EventEmitter {
      readonly event = () => ({ dispose() {} });
      fire() {}
    },
    Diagnostic: class Diagnostic {
      constructor(readonly range: unknown, readonly message: string, readonly severity: number) {}
    },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    CodeLens: class CodeLens {},
    window: {
      createOutputChannel() {
        return {
          appendLine(line: string) {
            outputLines.push(line);
          },
          dispose() {},
        };
      },
      createWebviewPanel() {
        created += 1;
        return panel;
      },
      showTextDocument(document: { uri: FakeUri }, options?: { viewColumn?: number; selection?: { at: [number, number, number, number] } }) {
        shown.push({ file: document.uri.toString(), column: options?.viewColumn, selection: options?.selection?.at });
        return Promise.resolve();
      },
      showWarningMessage(text: string) {
        warnings.push(text);
        return Promise.resolve();
      },
      get visibleTextEditors() {
        return editor.columns.map(({ file, column }) => ({ viewColumn: column, document: { uri: uri.file(file) } }));
      },
      get activeTextEditor() {
        const active = editor.active;
        return active && { document: { uri: uri.file(active.file), offsetAt: (at: number) => at, getText: () => (existsSync(active.file) ? readFileSync(active.file, 'utf8') : '') }, selection: { active: active.offset } };
      },
    },
    commands: {
      registerCommand(name: string, handler: (file?: string, offset?: number) => void) {
        commands.set(name, handler);
        return { dispose() {} };
      },
    },
    languages: {
      registerCodeLensProvider() {
        return { dispose() {} };
      },
      createDiagnosticCollection() {
        return { set() {}, delete() {}, clear() {}, dispose() {} };
      },
    },
    workspace: {
      isTrusted: true,
      onDidGrantWorkspaceTrust() {
        return { dispose() {} };
      },
      onDidChangeWorkspaceFolders() {
        return { dispose() {} };
      },
      workspaceFolders: [{ uri: uri.file(workspace) }],
      findFiles() {
        return Promise.resolve([]);
      },
      openTextDocument(target: string | FakeUri) {
        opened.push(typeof target === 'string' ? target : target.toString());
        const document = typeof target === 'string'
          ? { uri: uri.file(target), getText: () => readFileSync(target, 'utf8') }
          : { uri: target, getText: () => provider?.provideTextDocumentContent(target) ?? '' };
        documents.push(document);
        return Promise.resolve(document);
      },
      get textDocuments() {
        return documents;
      },
      registerTextDocumentContentProvider(_scheme: string, value: typeof provider) {
        provider = value;
        return { dispose() {} };
      },
      onDidSaveTextDocument(handler: (document: SaveDocument) => void) {
        saves.push(handler);
        return { dispose() {} };
      },
    },
  };
  Reflect.set(globalThis, '__neosyringeVscode', api);
  const require = createRequire(path.join(ext, 'package.json'));
  const loaded: unknown = require(path.join(ext, 'dist/extension.js'));
  if (!isExtension(loaded)) throw new Error('extension bundle has no activate');
  loaded.activate({ extensionUri: uri.file(ext), subscriptions: [] });
  const spy = vi.spyOn(Worker.prototype, 'postMessage');
  const handle: Loaded = {
    deactivate: () => loaded.deactivate(),
    save(languageId, file) {
      const handler = saves[0];
      if (!handler) throw new Error('no save listener');
      handler({ languageId, uri: { fsPath: file } });
    },
    async show() {
      const command = commands.get('neosyringe.showGraph');
      if (!command) throw new Error('showGraph is not registered');
      command();
      await vi.waitFor(() => {
        expect(pages.length).toBeGreaterThan(0);
      }, { timeout: 15_000 });
    },
    showGraph(file, offset) {
      const command = commands.get('neosyringe.showGraph');
      if (!command) throw new Error('showGraph is not registered');
      command(file, offset);
    },
    panelsCreated: () => created,
    reveals: () => revealed,
    message(value: unknown) {
      if (!onMessage) throw new Error('no message handler');
      onMessage(value);
    },
    pages,
    posted,
    shells,
    opened,
    shown,
    editor,
    warnings,
    virtual: (key) => {
      const document = documents.find((candidate) => candidate.uri.toString() === key);
      return document?.getText();
    },
    outputLines,
    panel,
    setVisible(visible) {
      state.visible = visible;
    },
    fireViewState() {
      for (const listener of viewListeners) listener({ webviewPanel: panel });
    },
    spy,
  };
  current = handle;
  return handle;
}

function isExtension(value: unknown): value is { activate: (context: {
  extensionUri: { fsPath: string };
  subscriptions: unknown[];
}) => void; deactivate: () => void } {
  return typeof value === 'object'
    && value !== null
    && 'activate' in value
    && typeof value.activate === 'function'
    && 'deactivate' in value
    && typeof value.deactivate === 'function';
}

function dropCache(): void {
  for (const root of extensionDirs) {
    const require = createRequire(path.join(root, 'package.json'));
    for (const key of Object.keys(require.cache)) {
      if (key.startsWith(root)) delete require.cache[key];
    }
  }
}

beforeAll(() => {
  extDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-ext-')));
  copyExtension(extDir);
  rememberExtension(extDir);
});

afterEach(async () => {
  const workers = current ? workersOf(current) : [];
  current?.deactivate();
  current = undefined;
  for (const worker of workers) {
    await Promise.race([
      worker.terminate(),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  dropCache();
  Reflect.deleteProperty(globalThis, '__neosyringeVscode');
  for (const entry of restores.splice(0)) chmodSync(entry.path, entry.mode);
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterAll(() => {
  if (extDir) rmSync(extDir, { recursive: true, force: true });
});

it('a Markdown save starts no analysis and leaves the page', async () => {
  const root = temp('neo-md-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const pages = host.pages.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('markdown', path.join(root, 'README.md'));
  vi.advanceTimersByTime(300);
  host.save('markdown', path.join(root, 'NOTES.md'));
  expect(host.pages.length).toBe(pages);
  expect(host.spy.mock.calls).toHaveLength(1);
  vi.useRealTimers();
}, 20_000);

it('a TypeScript save outside the workspace starts no analysis', async () => {
  const root = temp('neo-out-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const pages = host.pages.length;
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', path.join(tmpdir(), 'outside-the-workspace.ts'));
  vi.advanceTimersByTime(300);
  expect(host.pages.length).toBe(pages);
  expect(host.spy.mock.calls).toHaveLength(calls);
  vi.useRealTimers();
}, 20_000);

it('a TypeScript save returns before the page of the answer', async () => {
  const root = temp('neo-return-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const pages = host.pages.length;
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', path.join(root, 'src', 'container.ts'));
  expect(host.spy.mock.calls).toHaveLength(calls);
  expect(host.pages.length).toBe(pages);
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  expect(host.pages.length).toBe(pages);
  vi.useRealTimers();
  await vi.waitFor(() => {
    expect(host.pages.length).toBe(pages + 1);
  }, { timeout: 15_000 });
}, 20_000);

it('two TypeScript saves within 300 ms send one request', async () => {
  const root = temp('neo-debounce-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const file = path.join(root, 'src', 'container.ts');
  host.save('typescript', file);
  vi.advanceTimersByTime(100);
  host.save('typescript', file);
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  vi.useRealTimers();
}, 20_000);

it('a save analyses only the projects that include the file', async () => {
  const root = temp('neo-affected-');
  writeProject(root, 'a', CONTAINER);
  writeProject(root, 'b', CONTAINER);
  const host = load(root);
  await host.show();
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', path.join(root, 'a', 'src', 'container.ts'));
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  const message: unknown = host.spy.mock.calls.at(-1)?.[0];
  expect(isRequest(message) && message.tsconfigs !== null).toBe(true);
  if (!isRequest(message) || message.tsconfigs === null) return;
  expect(message.tsconfigs.map(slash)).toEqual([slash(path.join(root, 'a', 'tsconfig.json'))]);
  vi.useRealTimers();
  const pages = host.pages.length;
  await vi.waitFor(() => {
    expect(host.pages.length).toBe(pages + 1);
  }, { timeout: 15_000 });
  const page = host.pages.at(-1) ?? '';
  expect(page).toContain('"name":"a"');
  expect(page).toContain('"name":"b"');
}, 20_000);

it('a workspace whose only project fails shows its tsconfig and message', async () => {
  const root = temp('neo-fail-');
  writeProject(root, '.', UNASSIGNED);
  const host = load(root);
  await host.show();
  const page = host.pages.at(-1) ?? '';
  const { projects, failures } = JSON.parse(page) as PanelState;
  expect(projects).toEqual([]);
  expect(failures.map((failure) => failure.name)).toEqual(['tsconfig.json']);
  expect(failures[0]?.error).toContain('defineBuilderConfig() must be assigned');
}, 20_000);

it('a workspace with one failing project still shows the other graph', async () => {
  const root = temp('neo-mixed-');
  writeProject(root, 'a', CONTAINER);
  writeProject(root, 'b', UNASSIGNED);
  const host = load(root);
  await host.show();
  expect(host.panel.title).toContain('(1 failed)');
  const page = host.pages.at(-1) ?? '';
  expect(page).toContain('"name":"a"');
  expect((JSON.parse(page) as PanelState).failures.map((failure) => failure.name)).toEqual(['b/tsconfig.json']);
  const line = host.outputLines.find((entry) => entry.includes('b/tsconfig.json: '));
  expect(line).toContain('defineBuilderConfig() must be assigned');
}, 20_000);

it('a hidden panel analyses when it becomes visible', async () => {
  const root = temp('neo-hidden-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const calls = host.spy.mock.calls.length;
  host.setVisible(false);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', path.join(root, 'src', 'container.ts'));
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls);
  host.setVisible(true);
  host.fireViewState();
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  const message: unknown = host.spy.mock.calls.at(-1)?.[0];
  expect(isRequest(message) && message.tsconfigs === null).toBe(true);
  host.fireViewState();
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  vi.useRealTimers();
}, 20_000);

it('an older answer does not replace a newer page', async () => {
  const root = temp('neo-stale-');
  const file = path.join(root, 'src', 'container.ts');
  writeProject(root, '.', services(['Alpha']));
  const host = load(root);
  await host.show();
  expect(host.pages.at(-1) ?? '').toContain('Alpha');
  let held: unknown;
  host.spy.mockImplementationOnce(function hold(message: unknown) {
    held = message;
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', file);
  vi.advanceTimersByTime(300);
  expect(held).toBeDefined();
  vi.useRealTimers();
  writeFileSync(file, services(['Alpha', 'Beta']));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', file);
  vi.advanceTimersByTime(300);
  vi.useRealTimers();
  await vi.waitFor(() => {
    expect(host.pages.at(-1) ?? '').toContain('Beta');
  }, { timeout: 15_000 });
  const pages = host.pages.length;
  writeFileSync(file, services(['Alpha']));
  const worker = workerOf(host);
  expect(worker).toBeInstanceOf(Worker);
  if (!(worker instanceof Worker)) return;
  const answered = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('stale answer timed out')), 15_000);
    worker.once('message', () => {
      clearTimeout(timer);
      resolve();
    });
  });
  originalPostMessage.call(worker, held);
  await answered;
  expect(host.pages.at(-1) ?? '').toContain('Beta');
  expect(host.pages.length).toBe(pages);
}, 20_000);

it('deactivate terminates the worker', async () => {
  const root = temp('neo-stop-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const worker = workerOf(host);
  expect(worker).toBeInstanceOf(Worker);
  if (!(worker instanceof Worker)) return;
  let exited = false;
  worker.once('exit', () => {
    exited = true;
  });
  const calls = host.spy.mock.calls.length;
  host.deactivate();
  await vi.waitFor(() => {
    expect(exited).toBe(true);
  }, { timeout: 5_000 });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', path.join(root, 'src', 'container.ts'));
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls);
  vi.useRealTimers();
}, 20_000);

it('a failing project refreshes after its file is fixed and saved', async () => {
  const root = temp('neo-refail-');
  const file = path.join(root, 'src', 'container.ts');
  writeProject(root, '.', UNASSIGNED);
  const host = load(root);
  await host.show();
  expect(host.pages.at(-1) ?? '').toContain('must be assigned');
  writeFileSync(file, CONTAINER);
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', file);
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  const message: unknown = host.spy.mock.calls.at(-1)?.[0];
  expect(isRequest(message) && message.tsconfigs !== null).toBe(true);
  if (!isRequest(message) || message.tsconfigs === null) return;
  expect(message.tsconfigs.map(slash)).toEqual([slash(path.join(root, 'tsconfig.json'))]);
  vi.useRealTimers();
  await vi.waitFor(() => {
    const page = host.pages.at(-1) ?? '';
    expect(page.includes('must be assigned')).toBe(false);
    expect(page).toContain('Service');
  }, { timeout: 15_000 });
}, 20_000);

it('a new TypeScript file of a project is analysed', async () => {
  const root = temp('neo-new-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const second = path.join(root, 'src', 'second.ts');
  writeFileSync(second, SECOND);
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', second);
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  const message: unknown = host.spy.mock.calls.at(-1)?.[0];
  expect(isRequest(message) && message.tsconfigs !== null).toBe(true);
  if (!isRequest(message) || message.tsconfigs === null) return;
  expect(message.tsconfigs.map(slash)).toEqual([slash(path.join(root, 'tsconfig.json'))]);
  vi.useRealTimers();
  await vi.waitFor(() => {
    expect(host.pages.at(-1) ?? '').toContain('Second');
  }, { timeout: 15_000 });
}, 20_000);

it('saves of two projects within 300 ms analyse both', async () => {
  const root = temp('neo-both-');
  const fileA = path.join(root, 'a', 'src', 'container.ts');
  const fileB = path.join(root, 'b', 'src', 'container.ts');
  writeProject(root, 'a', services(['Alpha']));
  writeProject(root, 'b', services(['Beta']));
  const host = load(root);
  await host.show();
  writeFileSync(fileA, services(['FromA']));
  writeFileSync(fileB, services(['FromB']));
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  host.save('typescript', fileA);
  vi.advanceTimersByTime(100);
  host.save('typescript', fileB);
  vi.advanceTimersByTime(300);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  const message: unknown = host.spy.mock.calls.at(-1)?.[0];
  expect(isRequest(message) && message.tsconfigs !== null).toBe(true);
  if (!isRequest(message) || message.tsconfigs === null) return;
  expect(message.tsconfigs.map(slash)).toEqual([
    slash(path.join(root, 'a', 'tsconfig.json')),
    slash(path.join(root, 'b', 'tsconfig.json')),
  ]);
  vi.useRealTimers();
  await vi.waitFor(() => {
    const page = host.pages.at(-1) ?? '';
    expect(page).toContain('FromA');
    expect(page).toContain('FromB');
  }, { timeout: 15_000 });
}, 20_000);

it('a crashed worker shows an error page and the next save uses a new worker', async () => {
  const root = temp('neo-crash-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const crashed = host.spy.mock.contexts[0];
  expect(crashed).toBeInstanceOf(Worker);
  if (!(crashed instanceof Worker)) return;
  const exited = new Promise<void>((resolve) => {
    crashed.once('exit', () => resolve());
  });
  await crashed.terminate();
  await exited;
  await vi.waitFor(() => {
    expect(host.pages.at(-1) ?? '').toContain('Analysis worker exited');
  }, { timeout: 5_000 });
  const calls = host.spy.mock.calls.length;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let thrown: unknown;
  try {
    host.save('typescript', path.join(root, 'src', 'container.ts'));
    vi.advanceTimersByTime(300);
  } catch (error) {
    thrown = error;
  }
  vi.useRealTimers();
  const next = host.spy.mock.contexts.at(-1);
  expect(next).toBeInstanceOf(Worker);
  expect(next).not.toBe(crashed);
  expect(host.spy.mock.calls).toHaveLength(calls + 1);
  if (thrown !== undefined) throw thrown;
}, 20_000);

it.skipIf(process.platform === 'win32')('the panel shows the graph when the extension folder is read-only', async () => {
  const root = temp('neo-ro-');
  writeProject(root, '.', CONTAINER);
  const copy = temp('neo-ext-');
  copyExtension(copy);
  lockExtension(copy);
  const host = load(root, copy);
  host.showGraph();
  await vi.waitFor(() => {
    const page = host.pages.at(-1) ?? '';
    expect(page).toContain('"name":"Service"');
    expect(page).toContain('"failures":[]');
  }, { timeout: 15_000 });
}, 20_000);

it('showGraph opens a panel and a second call reveals the same panel', async () => {
  const root = temp('neo-panel-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  expect(host.panelsCreated()).toBe(1);
  expect(host.reveals()).toBe(0);
  host.showGraph();
  expect(host.panelsCreated()).toBe(1);
  expect(host.reveals()).toBe(1);
}, 20_000);

it('opening the panel writes nothing in the extension folder', async () => {
  const root = temp('neo-write-');
  writeProject(root, '.', CONTAINER);
  const copy = temp('neo-ext-');
  copyExtension(copy);
  const before = listing(copy);
  const host = load(root, copy);
  await host.show();
  expect(listing(copy)).toEqual(before);
}, 20_000);

it('the build ships the page of the panel: its script, its style and its icons', () => {
  const media = (name: string) => readFileSync(path.join(packageRoot, 'media', name));
  expect(media('map.css').toString()).toBe(readFileSync(path.join(packageRoot, 'src/map/map.css'), 'utf8'));
  expect(media('map.js').toString()).toContain('acquireVsCodeApi');
  // A TrueType file starts with its version, 1.0.
  expect([...media('codicon.ttf').subarray(0, 4)]).toEqual([0, 1, 0, 0]);
});

it('two panels use different nonces carried by every script tag, and allow nothing else', async () => {
  const pages: string[] = [];
  for (const name of ['neo-nonce-a-', 'neo-nonce-b-']) {
    const root = temp(name);
    writeProject(root, '.', CONTAINER);
    const host = load(root);
    await host.show();
    expect(host.shells).toHaveLength(1);
    pages.push(host.shells[0] ?? '');
    host.deactivate();
    dropCache();
  }
  const [first, second] = pages.map(policyNonce);
  expect(first).not.toBe(second);
  for (const page of pages) {
    const tags = page.match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toContain(`nonce="${policyNonce(page)}"`);
    expect(page).toContain("default-src 'none'");
    expect(page).not.toContain('unsafe-inline');
    expect(page).not.toMatch(/\sstyle="/);
  }
}, 30_000);

it('openFile outside the graph opens nothing', async () => {
  const root = temp('neo-outpath-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  host.message({ command: 'openFile', path: '/etc/hosts' });
  expect(host.opened).toEqual([]);
}, 20_000);

it('openFile does nothing after the graph is gone', async () => {
  const root = temp('neo-gone-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const sourcePath = sourcePathOf(host.pages.at(-1) ?? '');
  writeFileSync(path.join(root, 'src', 'container.ts'), 'export const x = 1;\n');
  host.message({ command: 'refresh' });
  await vi.waitFor(() => {
    expect(host.pages.at(-1)).toBe('{"projects":[],"failures":[]}');
  }, { timeout: 15_000 });
  host.message({ command: 'openFile', path: sourcePath });
  expect(host.opened).toEqual([]);
}, 20_000);

it('openFile on a shown container source opens it', async () => {
  const root = temp('neo-srcpath-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const sourcePath = sourcePathOf(host.pages.at(-1) ?? '');
  expect(slash(sourcePath)).toBe(slash(path.join(root, 'src', 'container.ts')));
  host.message({ command: 'openFile', path: sourcePath });
  expect(host.opened).toEqual([sourcePath]);
}, 20_000);

it('malformed messages do nothing', async () => {
  const root = temp('neo-badmsg-');
  writeProject(root, '.', CONTAINER);
  const host = load(root);
  await host.show();
  const calls = host.spy.mock.calls.length;
  const samples: unknown[] = [
    { command: 'openFile', path: { scheme: 'untitled' } },
    { command: 'other' },
    null,
  ];
  for (const sample of samples) expect(() => host.message(sample)).not.toThrow();
  expect(host.opened).toEqual([]);
  expect(host.spy.mock.calls).toHaveLength(calls);
}, 20_000);

describe('the page and the editor', () => {
  const PAIR = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    "import { Pool } from './pool';",
    'export class Service { constructor(public readonly pool: Pool) {} }',
    'export const container = defineBuilderConfig({ injections: [{ token: Service }, { token: Pool }] });',
    '',
  ].join('\n');
  const POOL = 'export class Pool {}\n';

  function pair(prefix: string): { root: string; container: string; pool: string } {
    const root = temp(prefix);
    writeProject(root, '.', PAIR);
    writeFileSync(path.join(root, 'src', 'pool.ts'), POOL);
    return { root, container: slash(path.join(root, 'src', 'container.ts')), pool: slash(path.join(root, 'src', 'pool.ts')) };
  }

  /** The service a message sends the page to. */
  function targets(host: Loaded): string[] {
    return host.posted.flatMap((message) => {
      const target = message.command === 'analysing' ? undefined : message.target;
      if (target === undefined) return [];
      return [target.registration === undefined ? 'container' : nameOfToken(target.registration)];
    });
  }

  it('a save sends a new state and never writes the page again', async () => {
    const { root, container } = pair('neo-shell-');
    const host = load(root);
    await host.show();
    const before = host.pages.length;
    host.save('typescript', container);
    await vi.waitFor(() => expect(host.pages.length).toBe(before + 1), { timeout: 15_000 });
    expect(host.shells).toHaveLength(1);
    expect(host.posted.map((message) => message.command).slice(-2)).toEqual(['analysing', 'state']);
  }, 20_000);

  it('a page that listens late gets the state it missed', async () => {
    const { root } = pair('neo-late-');
    const host = load(root, extDir, { listens: false });
    host.showGraph();
    await vi.waitFor(() => expect(host.outputLines.some((line) => line.startsWith('compiler:'))).toBe(true), { timeout: 15_000 });
    expect(host.posted).toEqual([]);
    host.message({ command: 'ready' });
    expect(host.pages).toHaveLength(1);
    expect(host.pages[0]).toContain('"name":"Pool"');
  }, 20_000);

  it('the command opens on the service under the cursor, once', async () => {
    const { root, container } = pair('neo-cursor-');
    const host = load(root);
    host.editor.active = { file: container, offset: PAIR.indexOf('{ token: Pool }') + 3 };
    await host.show();
    expect(targets(host)).toEqual(['Pool']);
    const before = host.pages.length;
    host.message({ command: 'refresh' });
    await vi.waitFor(() => expect(host.pages.length).toBe(before + 1), { timeout: 15_000 });
    expect(targets(host)).toEqual(['Pool']);
  }, 20_000);

  it('the whole line of a service counts, its indent and its comma included', async () => {
    const root = temp('neo-line-');
    const text = PAIR.replace('[{ token: Service }, { token: Pool }]', '[\n    { token: Service },\n    { token: Pool },\n  ]');
    writeProject(root, '.', text);
    writeFileSync(path.join(root, 'src', 'pool.ts'), POOL);
    const file = path.join(root, 'src', 'container.ts');
    const host = load(root);
    const line = '    { token: Pool },';
    host.editor.active = { file, offset: text.indexOf(line) };
    await host.show();
    expect(targets(host)).toEqual(['Pool']);
    host.editor.active = { file, offset: text.indexOf('    { token: Service }') + 1 };
    host.showGraph();
    host.editor.active = { file, offset: text.indexOf(line) + line.length };
    host.showGraph();
    expect(targets(host)).toEqual(['Pool', 'Service', 'Pool']);
  }, 20_000);

  it('the lens says where it is, whatever the cursor', async () => {
    const { root, container, pool } = pair('neo-lens-');
    const host = load(root);
    host.editor.active = { file: pool, offset: 0 };
    host.showGraph(container, PAIR.indexOf('defineBuilderConfig({'));
    await vi.waitFor(() => expect(host.pages.length).toBe(1), { timeout: 15_000 });
    expect(targets(host)).toEqual(['container']);
  }, 20_000);

  it('a second command moves the panel that is open, and one from elsewhere leaves it', async () => {
    const { root, container, pool } = pair('neo-again-');
    const host = load(root);
    await host.show();
    expect(targets(host)).toEqual([]);
    host.editor.active = { file: pool, offset: 0 };
    host.showGraph();
    expect(targets(host)).toEqual(['Pool']);
    host.editor.active = { file: `${container}.other.ts`, offset: 0 };
    host.showGraph();
    host.editor.active = undefined;
    host.showGraph();
    expect(targets(host)).toEqual(['Pool']);
    expect(host.panelsCreated()).toBe(1);
  }, 20_000);

  it('a registration opens selected, beside the panel', async () => {
    const { root, container } = pair('neo-select-');
    const host = load(root);
    await host.show();
    const text = '{ token: Pool }';
    const start = PAIR.indexOf(text);
    const column = PAIR.split('\n')[3]?.indexOf(text) ?? -1;
    const open = () => host.message({ command: 'openFile', path: container, start, end: start + text.length });
    open();
    await vi.waitFor(() => expect(host.shown).toHaveLength(1));
    expect(host.shown[0]).toEqual({ file: `file:${container}`, column: 1, selection: [3, column, 3, column + text.length] });
    host.editor.columns = [{ file: '/other.ts', column: 2 }, { file: '/another.ts', column: 3 }];
    open();
    await vi.waitFor(() => expect(host.shown).toHaveLength(2));
    expect(host.shown[1]?.column).toBe(3);
    host.editor.columns.push({ file: container, column: 4 });
    open();
    await vi.waitFor(() => expect(host.shown).toHaveLength(3));
    expect(host.shown[2]?.column).toBe(4);
  }, 20_000);

  it('the generated code opens on the service, and follows the container', async () => {
    const { root, container } = pair('neo-code-');
    const host = load(root);
    await host.show();
    const [shown] = (JSON.parse(host.pages.at(-1) ?? '') as PanelState).projects[0]?.containers ?? [];
    const service = shown?.registrations.find((registration) => registration.name === 'Service');
    host.message({ command: 'generated', container: shown?.id, registration: service?.token });
    await vi.waitFor(() => expect(host.shown).toHaveLength(1), { timeout: 15_000 });
    // The path of an address starts with a slash, on Windows too: `/C:/…`.
    const key = `neosyringe-generated:${path.posix.join('/', container.replace('container.ts', 'container.generated.ts'))}`;
    expect(host.shown[0]?.file).toBe(key);
    const line = host.virtual(key)?.split('\n')[host.shown[0]?.selection?.[0] ?? -1] ?? '';
    expect(line.slice(host.shown[0]?.selection?.[1])).toMatch(/^new Service\(/);
    expect(existsSync(container.replace('container.ts', 'container.generated.ts'))).toBe(false);

    writeFileSync(container, PAIR.replace(', { token: Pool }', ''));
    host.save('typescript', container);
    await vi.waitFor(() => expect(host.virtual(key)).toContain("'Pool' required by 'Service'"), { timeout: 15_000 });
    writeFileSync(container, PAIR);
    host.save('typescript', container);
    await vi.waitFor(() => expect(host.virtual(key)).toContain('new Service('), { timeout: 15_000 });
    expect(host.shown).toHaveLength(1);
  }, 40_000);

  it('the generated code of a container the build refuses is a warning, and opens nothing', async () => {
    const root = temp('neo-refused-');
    writeProject(root, '.', PAIR.replace(', { token: Pool }', '').replace("import { Pool } from './pool';", 'export class Pool {}'));
    const host = load(root);
    await host.show();
    const [shown] = (JSON.parse(host.pages.at(-1) ?? '') as PanelState).projects[0]?.containers ?? [];
    host.message({ command: 'generated', container: shown?.id, registration: shown?.registrations[0]?.token });
    await vi.waitFor(() => expect(host.warnings).toHaveLength(1), { timeout: 15_000 });
    expect(host.warnings[0]).toContain("'Pool' required by 'Service'");
    expect(host.shown).toEqual([]);
    host.message({ command: 'generated', container: 'nowhere', registration: 'nothing' });
    expect(host.warnings).toHaveLength(1);
  }, 20_000);
});
