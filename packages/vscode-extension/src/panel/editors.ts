import * as vscode from 'vscode';
import { positionOf } from '../diagnostics';

/** Shows `document` with `start`..`end` selected, beside the panel and never over it. */
export function showBeside(document: vscode.TextDocument, text: string, panel: vscode.ViewColumn | undefined, range?: { start: number; end: number }): Promise<void> {
  return showIn(document, text, columnFor(document, panel), range);
}

export async function showIn(document: vscode.TextDocument, text: string, column: vscode.ViewColumn, range?: { start: number; end: number }): Promise<void> {
  if (range === undefined) {
    await vscode.window.showTextDocument(document, { viewColumn: column });
    return;
  }
  const from = positionOf(text, range.start);
  const to = positionOf(text, range.end);
  await vscode.window.showTextDocument(document, { viewColumn: column, selection: new vscode.Range(from.line, from.character, to.line, to.character) });
}

/** The column that already shows the file, else one with an editor, else the one next to the panel. */
function columnFor(document: vscode.TextDocument, panel: vscode.ViewColumn | undefined): vscode.ViewColumn {
  const editors = vscode.window.visibleTextEditors;
  const same = editors.find((editor) => editor.document.uri.toString() === document.uri.toString());
  const other = editors.find((editor) => editor.viewColumn !== undefined && editor.viewColumn !== panel);
  return same?.viewColumn ?? other?.viewColumn ?? (panel === vscode.ViewColumn.One ? vscode.ViewColumn.Beside : vscode.ViewColumn.One);
}
