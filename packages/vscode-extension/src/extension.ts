import * as path from 'node:path';
import * as vscode from 'vscode';
import { GraphPanel, type Cursor } from './GraphPanel';
import { NeoSyringeCodeLensProvider } from './CodeLensProvider';
import { collection, diagnostics, outputChannel } from './hostOutput';
import { GeneratedDocuments } from './panel/generatedDocuments';
import { onLine } from './panel/locate';

const DEBOUNCE_MS = 300;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const pendingSaves = new Set<string>();

export function activate(context: vscode.ExtensionContext): void {
  outputChannel.appendLine('NeoSyringe extension activated');

  const generated = new GeneratedDocuments();
  const showGraphCommand = vscode.commands.registerCommand('neosyringe.showGraph', (file?: unknown, offset?: unknown) => {
    GraphPanel.createOrShow(context.extensionUri, generated, cursorOf(file, offset));
  });

  const codeLensProvider = vscode.languages.registerCodeLensProvider(
    { language: 'typescript', scheme: 'file' },
    new NeoSyringeCodeLensProvider(),
  );

  context.subscriptions.push(showGraphCommand, generated.register(), codeLensProvider, outputChannel, collection);

  context.subscriptions.push(
    vscode.workspace.onDidGrantWorkspaceTrust(() => GraphPanel.trustGranted()),
    vscode.workspace.onDidChangeWorkspaceFolders((event) => {
      if (event.removed.length > 0) closeWorkspace();
    }),
  );

  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (document.languageId !== 'typescript' && document.languageId !== 'typescriptreact') return;
      if (!inWorkspace(document.uri.fsPath)) return;
      const savedFile = document.uri.fsPath;
      pendingSaves.add(savedFile);
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        refreshTimer = undefined;
        const saved = [...pendingSaves];
        pendingSaves.clear();
        GraphPanel.refresh(saved);
      }, DEBOUNCE_MS);
    }),
  );
}

/** The lens says where it is. The command palette does not: the cursor of the active editor does. */
function cursorOf(file: unknown, offset: unknown): Cursor | undefined {
  if (typeof file === 'string') return typeof offset === 'number' ? { file, offset } : { file };
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined || editor.document.uri.scheme !== 'file') return undefined;
  const { document, selection } = editor;
  return { file: document.uri.fsPath, offset: onLine(document.getText(), document.offsetAt(selection.active)) };
}

function inWorkspace(file: string): boolean {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.some((folder) => {
    const relative = path.relative(folder.uri.fsPath, file);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

/** The panel and its worker go, with the compiler process an analysis in flight may hold, and the entries of the Problems panel. */
function closeWorkspace(): void {
  if (refreshTimer !== undefined) clearTimeout(refreshTimer);
  refreshTimer = undefined;
  pendingSaves.clear();
  GraphPanel.dispose();
  diagnostics.clear();
}

export function deactivate(): void {
  closeWorkspace();
}
