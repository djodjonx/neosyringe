import * as path from 'node:path';
import * as vscode from 'vscode';
import { GraphPanel } from './GraphPanel';
import { NeoSyringeCodeLensProvider } from './CodeLensProvider';

export const outputChannel = vscode.window.createOutputChannel('NeoSyringe');

const DEBOUNCE_MS = 300;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
const pendingSaves = new Set<string>();

export function activate(context: vscode.ExtensionContext): void {
  outputChannel.appendLine('NeoSyringe extension activated');

  const showGraphCommand = vscode.commands.registerCommand('neosyringe.showGraph', (filePath?: string) => {
    GraphPanel.createOrShow(context.extensionUri, filePath);
  });

  const codeLensProvider = vscode.languages.registerCodeLensProvider(
    { language: 'typescript', scheme: 'file' },
    new NeoSyringeCodeLensProvider(),
  );

  context.subscriptions.push(showGraphCommand, codeLensProvider, outputChannel);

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

function inWorkspace(file: string): boolean {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.some((folder) => {
    const relative = path.relative(folder.uri.fsPath, file);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

export function deactivate(): void {
  if (refreshTimer !== undefined) clearTimeout(refreshTimer);
  refreshTimer = undefined;
  pendingSaves.clear();
  GraphPanel.dispose();
}
