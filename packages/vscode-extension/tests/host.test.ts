import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

/**
 * Host tests load the built extension with a stand-in for the `vscode` module.
 * The worker and the page are the real ones. `vscode` is the only replacement.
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

interface PostSpy {
  mock: { calls: unknown[][]; contexts: readonly unknown[] };
  mockImplementationOnce: (fn: (message: unknown) => void) => void;
}

interface Loaded {
  deactivate: () => void;
  save: (languageId: string, file: string) => void;
  show: () => Promise<void>;
  pages: string[];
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
let current: Loaded | undefined;

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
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
  cpSync(path.join(packageRoot, 'media/cytoscape.js'), path.join(target, 'media/cytoscape.js'));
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

function load(workspace: string): Loaded {
  const pages: string[] = [];
  const outputLines: string[] = [];
  const saves: Array<(document: SaveDocument) => void> = [];
  const commands = new Map<string, (file?: string) => void>();
  const viewListeners: Array<(event: { webviewPanel: { visible: boolean } }) => void> = [];
  const disposeListeners: Array<() => void> = [];
  const state = { visible: true };
  const uri = {
    file(fsPath: string) {
      return { fsPath };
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
    postMessage() {
      return Promise.resolve(true);
    },
    onDidReceiveMessage() {
      return { dispose() {} };
    },
    set html(value: string) {
      pages.push(value);
    },
    get html() {
      return pages.at(-1) ?? '';
    },
  };
  const panel = {
    title: 'NeoSyringe Graph',
    get visible() {
      return state.visible;
    },
    webview,
    reveal() {},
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
    ViewColumn: { Beside: -2 },
    RelativePattern: class RelativePattern {},
    Range: class Range {},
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
        return panel;
      },
      showTextDocument() {
        return Promise.resolve();
      },
    },
    commands: {
      registerCommand(name: string, handler: (file?: string) => void) {
        commands.set(name, handler);
        return { dispose() {} };
      },
    },
    languages: {
      registerCodeLensProvider() {
        return { dispose() {} };
      },
    },
    workspace: {
      workspaceFolders: [{ uri: uri.file(workspace) }],
      findFiles() {
        return Promise.resolve([]);
      },
      openTextDocument() {
        return Promise.resolve();
      },
      onDidSaveTextDocument(handler: (document: SaveDocument) => void) {
        saves.push(handler);
        return { dispose() {} };
      },
    },
  };
  Reflect.set(globalThis, '__neosyringeVscode', api);
  const require = createRequire(path.join(extDir, 'package.json'));
  const loaded: unknown = require(path.join(extDir, 'dist/extension.js'));
  if (!isExtension(loaded)) throw new Error('extension bundle has no activate');
  loaded.activate({ extensionUri: uri.file(extDir), subscriptions: [] });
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
        expect(pages.at(-1)?.includes('Analyzing')).toBe(false);
      }, { timeout: 15_000 });
    },
    pages,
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
  const require = createRequire(path.join(extDir, 'package.json'));
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(extDir)) delete require.cache[key];
  }
}

beforeAll(() => {
  extDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-ext-')));
  copyExtension(extDir);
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
  if (extDir) dropCache();
  Reflect.deleteProperty(globalThis, '__neosyringeVscode');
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
  expect(page).toContain('Analysis Error');
  expect(page).toContain('tsconfig.json: defineBuilderConfig() must be assigned');
  expect(page.includes('No Containers Found')).toBe(false);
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
  expect(page.includes('No Containers Found')).toBe(false);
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
  expect(host.pages.at(-1) ?? '').toContain('Analysis Error');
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
    expect(page.includes('Analysis Error')).toBe(false);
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
