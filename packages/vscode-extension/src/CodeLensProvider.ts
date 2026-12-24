import * as vscode from 'vscode';
import { containerCallOffsets } from './containerCalls';
import { inFile } from './panel/accessors';
import type { Session } from './session';
import { lensOf } from './summary';

type CodeLensDocument = Pick<vscode.TextDocument, 'getText' | 'positionAt'> & {
  uri: { fsPath: string };
};

/** The line above each container: what is in it, once the analysis knows. A click opens the map on it. */
export class NeoSyringeCodeLensProvider implements vscode.CodeLensProvider {
  private readonly _changed = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this._changed.event;

  constructor(private readonly _session: Pick<Session, 'listen' | 'start' | 'containers' | 'model'>) {
    _session.listen((event) => {
      if (event === 'state') this._changed.fire();
    });
  }

  provideCodeLenses(document: CodeLensDocument): vscode.CodeLens[] {
    const offsets = containerCallOffsets(document.getText());
    if (offsets.length === 0) return [];
    this._session.start();
    const containers = inFile(this._session.containers, document.uri.fsPath);
    return offsets.map((offset, rank) => {
      // By rank: the text moved since the analysis when the file is not saved. With another count, by place.
      const container = containers.length === offsets.length ? containers[rank] : containers.find(({ place }) => place.start === offset);
      const position = document.positionAt(offset);
      return new vscode.CodeLens(new vscode.Range(position, position), {
        title: `$(type-hierarchy) ${container === undefined ? 'Show Dependency Graph' : lensOf(container, this._session.model)}`,
        tooltip: 'Show this container on the NeoSyringe map',
        command: 'neosyringe.showGraph',
        arguments: [document.uri.fsPath, offset],
      });
    });
  }
}
