import * as vscode from 'vscode';
import { containerCallOffsets } from './containerCalls';

type CodeLensDocument = Pick<vscode.TextDocument, 'getText' | 'positionAt'> & {
  uri: { fsPath: string };
};

export class NeoSyringeCodeLensProvider implements vscode.CodeLensProvider {
  provideCodeLenses(document: CodeLensDocument): vscode.CodeLens[] {
    const lenses: vscode.CodeLens[] = [];
    const text = document.getText();
    for (const offset of containerCallOffsets(text)) {
      const pos = document.positionAt(offset);
      const range = new vscode.Range(pos, pos);
      lenses.push(
        new vscode.CodeLens(range, {
          title: '$(type-hierarchy) Show Dependency Graph',
          command: 'neosyringe.showGraph',
          arguments: [document.uri.fsPath, offset],
        }),
      );
    }

    return lenses;
  }
}
