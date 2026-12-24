import * as path from 'node:path';
import * as vscode from 'vscode';
import { NeoSyringeCodeLensProvider } from './CodeLensProvider';
import { ContainerTree } from './ContainerTree';
import { GraphPanel, type Asked, type PanelHost } from './GraphPanel';
import { collection, diagnostics, outputChannel } from './hostOutput';
import { GeneratedDocuments } from './panel/generatedDocuments';
import { onLine } from './panel/locate';
import { Session } from './session';
import { statusBar } from './statusBar';

const DEBOUNCE_MS = 300;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const pendingSaves = new Set<string>();
let session: Session | undefined;

export function activate(context: vscode.ExtensionContext): void {
  outputChannel.appendLine('NeoSyringe extension activated');

  const shared = new Session();
  session = shared;
  const status = statusBar(shared);
  const tree = new ContainerTree(shared);
  const generated = new GeneratedDocuments(shared);
  const host: PanelHost = { extensionUri: context.extensionUri, session: shared, generated, selected: (target) => tree.follow(target) };

  context.subscriptions.push(
    outputChannel,
    collection,
    status,
    tree,
    ...generated.register(),
    vscode.commands.registerCommand('neosyringe.showGraph', (file?: unknown, offset?: unknown) => GraphPanel.show(host, cursorOf(file, offset))),
    vscode.commands.registerCommand('neosyringe.showService', (container?: unknown, registration?: unknown) => {
      if (typeof container !== 'string' || container === '') return GraphPanel.show(host, undefined);
      GraphPanel.show(host, { target: { container, ...(typeof registration === 'string' ? { registration } : {}) } }, true);
    }),
    vscode.commands.registerCommand('neosyringe.refresh', () => shared.refresh()),
    vscode.languages.registerCodeLensProvider({ language: 'typescript', scheme: 'file' }, new NeoSyringeCodeLensProvider(shared)),
    vscode.workspace.onDidGrantWorkspaceTrust(() => shared.trustGranted()),
    vscode.workspace.onDidChangeWorkspaceFolders((event) => {
      if (event.removed.length > 0) closeWorkspace();
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.languageId !== 'typescript' && document.languageId !== 'typescriptreact') return;
      if (!inWorkspace(document.uri.fsPath)) return;
      pendingSaves.add(document.uri.fsPath);
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        const saved = [...pendingSaves];
        pendingSaves.clear();
        shared.saved(saved);
      }, DEBOUNCE_MS);
    }),
  );
}

/** The lens says where it is. The command palette does not: the cursor of the active editor does. */
function cursorOf(file: unknown, offset: unknown): Asked | undefined {
  if (typeof file === 'string') return { cursor: typeof offset === 'number' ? { file, offset } : { file } };
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined || editor.document.uri.scheme !== 'file') return undefined;
  const { document, selection } = editor;
  return { cursor: { file: document.uri.fsPath, offset: onLine(document.getText(), document.offsetAt(selection.active)) } };
}

function inWorkspace(file: string): boolean {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.some((folder) => {
    const relative = path.relative(folder.uri.fsPath, file);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

/** The panel and the analysis go, with the compiler process one in flight may hold, and the entries of the Problems panel. */
function closeWorkspace(): void {
  if (refreshTimer !== undefined) clearTimeout(refreshTimer);
  refreshTimer = undefined;
  pendingSaves.clear();
  GraphPanel.dispose();
  session?.close();
  diagnostics.clear();
}

export function deactivate(): void {
  closeWorkspace();
}
