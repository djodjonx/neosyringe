import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, vi } from 'vitest';

/**
 * The built extension, loaded with a stand-in for the `vscode` module (the only replacement), on a temporary workspace whose
 * `node_modules/typescript` is the compiler the test names. The worker, the compiler and the CLI are the real ones.
 */

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export const PACKAGE = path.join(REPO, 'packages/vscode-extension');

/** The compiler a workspace holds: 7.1.2 (the core alias), the workspace one, a `7.0.2` package, or none. */
export type WorkspaceTypeScript = 'seven-one' | 'workspace' | 'seven-zero' | 'none';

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

/** A container whose `count` services each take a class that has no provider. `0` gives a clean container. */
export function containerWithMissing(count: number): string {
  const lines = ["import { defineBuilderConfig } from '@djodjonx/neosyringe';"];
  const tokens: string[] = [];
  if (count === 0) {
    lines.push('export class Dep {}', 'export class Service { constructor(public readonly dep: Dep) {} }');
    tokens.push('{ token: Dep }', '{ token: Service }');
  }
  for (let index = 0; index < count; index += 1) {
    lines.push(`export class Missing${index} {}`, `export class Service${index} { constructor(public readonly dep: Missing${index}) {} }`);
    tokens.push(`{ token: Service${index} }`);
  }
  lines.push(`export const container = defineBuilderConfig({ injections: [${tokens.join(', ')}] });`, '');
  return lines.join('\n');
}

/** What TypeScript the extension ships: the package it was bundled from. */
export function shippedVersion(): string {
  const manifest = JSON.parse(readFileSync(path.join(PACKAGE, 'node_modules/typescript/package.json'), 'utf8')) as { version: string };
  return manifest.version;
}

export function versionOf(workspace: string): string | undefined {
  const file = path.join(workspace, 'node_modules/typescript/package.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version : undefined;
}

const PACKAGES = [
  ['cli', 'neosyringe-cli'],
  ['core', 'neosyringe-core'],
  ['ui', 'neosyringe-ui'],
] as const;

/** A workspace with `src/app.ts`, a tsconfig and the `typescript` of `kind`. `withCli` copies the built CLI beside it. */
export function makeWorkspace(kind: WorkspaceTypeScript, source: string, withCli = false): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ext-ts-')));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  writeFileSync(path.join(root, 'tsconfig.json'), `${JSON.stringify(TSCONFIG, null, 2)}\n`);
  writeFileSync(path.join(root, 'src/app.ts'), source);
  const modules = path.join(root, 'node_modules');
  mkdirSync(modules, { recursive: true });
  if (kind === 'seven-one') symlinkSync(realpathSync(path.join(REPO, 'packages/core/node_modules/typescript-native')), path.join(modules, 'typescript'), 'dir');
  if (kind === 'workspace') symlinkSync(realpathSync(path.join(PACKAGE, 'node_modules/typescript')), path.join(modules, 'typescript'), 'dir');
  if (kind === 'seven-zero') {
    mkdirSync(path.join(modules, 'typescript'));
    writeFileSync(path.join(modules, 'typescript/package.json'), JSON.stringify({ name: 'typescript', version: '7.0.2', main: 'index.js' }));
    writeFileSync(path.join(modules, 'typescript/index.js'), "module.exports = { version: '7.0.2' };\n");
  }
  if (withCli) {
    for (const [folder, name] of PACKAGES) {
      const source = path.join(REPO, 'packages', folder);
      if (!existsSync(path.join(source, 'dist'))) throw new Error(`packages/${folder}/dist is missing: run \`pnpm build\` before this test.`);
      const target = path.join(modules, '@djodjonx', name);
      mkdirSync(target, { recursive: true });
      cpSync(path.join(source, 'package.json'), path.join(target, 'package.json'));
      cpSync(path.join(source, 'dist'), path.join(target, 'dist'), { recursive: true });
    }
  }
  return root;
}

export interface CliError {
  code?: string;
  message: string;
  file: string;
  line: number;
  column: number;
  token?: string;
  chain?: string[];
}

/** `neosyringe-check --json`, run live in `workspace` with the CLI copied there: it reads the `typescript` beside it. */
export function cliReport(workspace: string): CliError[] {
  const entry = path.join(workspace, 'node_modules/@djodjonx/neosyringe-cli/dist/index.mjs');
  const result = spawnSync(process.execPath, [entry, '--json'], { cwd: workspace, encoding: 'utf8', timeout: 120_000 });
  if (result.error !== undefined) throw result.error;
  return (JSON.parse(result.stdout) as { errors: CliError[] }).errors;
}

/** The pids below this process whose command line names `needle`, from `ps -A -o pid=,ppid=,command=`. */
export function descendantsRunning(needle: string): string[] {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' })
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => ({ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] ?? '' }));
  const below = new Set<number>([process.pid]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (below.has(row.ppid) && !below.has(row.pid)) {
        below.add(row.pid);
        grew = true;
      }
    }
  }
  return rows.filter((row) => row.pid !== process.pid && below.has(row.pid) && row.command.includes(needle)).map((row) => `${row.pid} ${row.command}`);
}

export interface Position {
  line: number;
  character: number;
}

export interface PublishedDiagnostic {
  file: string;
  message: string;
  code: string | undefined;
  start: Position;
  end: Position;
}

export interface Host {
  outputLines: string[];
  /** What the page was given to show, one text per analysis. */
  pages: string[];
  /** The diagnostics the collection holds now, all files. */
  diagnostics(): PublishedDiagnostic[];
  show(): Promise<void>;
  /** Runs the command that opens the panel and returns at once: the analysis is in flight. */
  open(): void;
  save(file: string): void;
  grantTrust(): void;
  removeFolder(): void;
  deactivate(): void;
  /** Resolves once more pages than `before` were sent. */
  nextPage(before: number): Promise<void>;
}

let extensionDir = '';
const scratch: string[] = [];
let current: Host | undefined;
let loadedRoots: string[] = [];

function copyExtension(target: string): void {
  mkdirSync(path.join(target, 'dist'), { recursive: true });
  mkdirSync(path.join(target, 'media'), { recursive: true });
  cpSync(path.join(PACKAGE, 'dist/extension.js'), path.join(target, 'dist/extension.js'));
  cpSync(path.join(PACKAGE, 'dist/analysisWorker.js'), path.join(target, 'dist/analysisWorker.js'));
  for (const name of readdirSync(path.join(PACKAGE, 'dist'))) {
    if (/^lib\..*\.d\.ts$/.test(name)) cpSync(path.join(PACKAGE, 'dist', name), path.join(target, 'dist', name));
  }
  for (const name of ['map.js', 'map.css', 'codicon.ttf']) cpSync(path.join(PACKAGE, 'media', name), path.join(target, 'media', name));
  mkdirSync(path.join(target, 'node_modules/vscode'), { recursive: true });
  writeFileSync(path.join(target, 'node_modules/vscode/index.js'), 'module.exports = globalThis.__neosyringeVscode;\n');
}

/** One copy of the built extension for the whole file; call it from `beforeAll`. */
export function prepareExtension(): void {
  extensionDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'ext-copy-')));
  copyExtension(extensionDir);
  loadedRoots = [extensionDir];
}

/** Removes the copy and the workspaces; call it from `afterAll`. */
export function cleanUp(): void {
  if (extensionDir !== '') rmSync(extensionDir, { recursive: true, force: true });
  extensionDir = '';
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
}

/** Deactivates the extension of the test that ended and forgets its modules; call it from `afterEach`. */
export async function endTest(): Promise<void> {
  current?.deactivate();
  current = undefined;
  await new Promise((resolve) => setTimeout(resolve, 200));
  vi.restoreAllMocks();
  for (const root of loadedRoots) {
    const load = createRequire(path.join(root, 'package.json'));
    for (const key of Object.keys(load.cache)) {
      if (key.startsWith(root)) delete load.cache[key];
    }
  }
  Reflect.deleteProperty(globalThis, '__neosyringeVscode');
}

export function track(directory: string): string {
  scratch.push(directory);
  return directory;
}

interface Folder {
  uri: { fsPath: string };
}

/** Loads the built extension on `workspace`. `trusted` is what `vscode.workspace.isTrusted` answers until `grantTrust()`. */
export function loadExtension(workspace: string, trusted: boolean): Host {
  const pages: string[] = [];
  const outputLines: string[] = [];
  const published = new Map<string, Array<{ message: string; code: string | undefined; range: { start: Position; end: Position } }>>();
  const saves: Array<(document: { languageId: string; uri: { fsPath: string } }) => void> = [];
  const grants: Array<() => void> = [];
  const folderChanges: Array<(event: { added: Folder[]; removed: Folder[] }) => void> = [];
  const commands = new Map<string, (file?: string) => void>();
  const disposers: Array<() => void> = [];
  const listeners: Array<(message: unknown) => void> = [];
  const state = { trusted };
  const folder: Folder = { uri: { fsPath: workspace } };
  const uri = {
    file: (fsPath: string) => ({ fsPath }),
    joinPath: (base: { fsPath: string }, ...parts: string[]) => ({ fsPath: path.join(base.fsPath, ...parts) }),
  };
  const webview = {
    cspSource: 'https://webview.test',
    asWebviewUri: (resource: { fsPath: string }) => ({ toString: () => `https://webview.test${resource.fsPath}`, fsPath: resource.fsPath }),
    postMessage(message: { command: string; state?: unknown }) {
      if (message.command === 'state') pages.push(JSON.stringify(message.state));
      return Promise.resolve(true);
    },
    onDidReceiveMessage(handler: (message: unknown) => void) {
      listeners.push(handler);
      return { dispose() {} };
    },
    // The page says it listens once it is loaded: later than the call that wrote it.
    set html(_value: string) {
      queueMicrotask(() => {
        for (const handler of listeners) handler({ command: 'ready' });
      });
    },
  };
  const panel = {
    title: 'NeoSyringe Graph',
    visible: true,
    webview,
    reveal() {},
    dispose() {
      for (const listener of disposers.splice(0)) listener();
      listeners.length = 0;
    },
    onDidDispose(listener: () => void) {
      disposers.push(listener);
      return { dispose() {} };
    },
    onDidChangeViewState: () => ({ dispose() {} }),
  };
  const api = {
    Uri: uri,
    ViewColumn: { Beside: -2, One: 1 },
    EventEmitter: class EventEmitter {
      readonly event = () => ({ dispose() {} });
      fire() {}
    },
    RelativePattern: class RelativePattern {},
    Range: class Range {
      readonly start: Position;
      readonly end: Position;
      constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number) {
        this.start = { line: startLine, character: startCharacter };
        this.end = { line: endLine, character: endCharacter };
      }
    },
    Diagnostic: class Diagnostic {
      code: string | undefined;
      source: string | undefined;
      constructor(readonly range: { start: Position; end: Position }, readonly message: string, readonly severity: number) {}
    },
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
    CodeLens: class CodeLens {},
    StatusBarAlignment: { Left: 1, Right: 2 },
    window: {
      createOutputChannel: () => ({ appendLine: (line: string) => outputLines.push(line), dispose() {} }),
      createWebviewPanel: () => panel,
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
      createTreeView: () => ({ visible: false, selection: [], dispose() {} }),
      showTextDocument: () => Promise.resolve(),
      activeTextEditor: undefined,
      visibleTextEditors: [],
    },
    commands: {
      registerCommand(name: string, handler: (file?: string) => void) {
        commands.set(name, handler);
        return { dispose() {} };
      },
    },
    languages: {
      registerCodeLensProvider: () => ({ dispose() {} }),
      registerDocumentLinkProvider: () => ({ dispose() {} }),
      createDiagnosticCollection: () => ({
        set(target: { fsPath: string }, entries: Array<{ message: string; code?: string; range: { start: Position; end: Position } }>) {
          published.set(target.fsPath, entries.map((entry) => ({ message: entry.message, code: entry.code, range: entry.range })));
        },
        delete(target: { fsPath: string }) {
          published.delete(target.fsPath);
        },
        clear() {
          published.clear();
        },
        dispose() {
          published.clear();
        },
      }),
    },
    workspace: {
      get isTrusted() {
        return state.trusted;
      },
      workspaceFolders: [folder],
      findFiles: () => Promise.resolve([]),
      openTextDocument: () => Promise.resolve(),
      textDocuments: [],
      registerTextDocumentContentProvider: () => ({ dispose() {} }),
      onDidSaveTextDocument(handler: (document: { languageId: string; uri: { fsPath: string } }) => void) {
        saves.push(handler);
        return { dispose() {} };
      },
      onDidGrantWorkspaceTrust(handler: () => void) {
        grants.push(handler);
        return { dispose() {} };
      },
      onDidChangeWorkspaceFolders(handler: (event: { added: Folder[]; removed: Folder[] }) => void) {
        folderChanges.push(handler);
        return { dispose() {} };
      },
    },
  };
  Reflect.set(globalThis, '__neosyringeVscode', api);
  const load = createRequire(path.join(extensionDir, 'package.json'));
  const extension = load(path.join(extensionDir, 'dist/extension.js')) as {
    activate(context: { extensionUri: { fsPath: string }; subscriptions: unknown[] }): void;
    deactivate(): void;
  };
  extension.activate({ extensionUri: uri.file(extensionDir), subscriptions: [] });
  const host: Host = {
    outputLines,
    pages,
    diagnostics: () => [...published].flatMap(([file, entries]) => entries.map((entry) => ({ file, message: entry.message, code: entry.code, start: entry.range.start, end: entry.range.end }))),
    open() {
      const open = commands.get('neosyringe.showGraph');
      if (!open) throw new Error('showGraph is not registered');
      open();
    },
    async show() {
      const before = pages.length;
      host.open();
      await vi.waitFor(() => expect(pages.length).toBeGreaterThan(before), { timeout: 60_000, interval: 50 });
    },
    save(file) {
      const handler = saves[0];
      if (!handler) throw new Error('no save listener');
      handler({ languageId: 'typescript', uri: { fsPath: file } });
    },
    grantTrust() {
      state.trusted = true;
      for (const handler of grants) handler();
    },
    removeFolder() {
      for (const handler of folderChanges) handler({ added: [], removed: [folder] });
    },
    deactivate: () => extension.deactivate(),
    async nextPage(before) {
      await vi.waitFor(() => expect(pages.length).toBeGreaterThan(before), { timeout: 60_000, interval: 50 });
    },
  };
  current = host;
  return host;
}

/** 0-based line and character of an offset of `text`. */
export function positionOf(text: string, offset: number): Position {
  const before = text.slice(0, offset).split('\n');
  return { line: before.length - 1, character: (before.at(-1) ?? '').length };
}

export function offsetOf(text: string, position: Position): number {
  const lines = text.split('\n');
  let offset = 0;
  for (let index = 0; index < position.line; index += 1) offset += (lines[index] ?? '').length + 1;
  return offset + position.character;
}
