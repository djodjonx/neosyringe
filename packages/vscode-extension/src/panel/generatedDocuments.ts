import * as path from 'node:path';
import * as vscode from 'vscode';
import { outputChannel } from '../hostOutput';
import { showIn } from './editors';
import type { GeneratedAnswer, GeneratedRequest } from './generated';

const SCHEME = 'neosyringe-generated';

interface Shown {
  text: string;
  request: GeneratedRequest;
}

/** The read-only documents that hold the code the build writes. Nothing is written on the disk. */
export class GeneratedDocuments implements vscode.TextDocumentContentProvider {
  private readonly _changed = new vscode.EventEmitter<vscode.Uri>();
  private readonly _shown = new Map<string, Shown>();
  readonly onDidChange = this._changed.event;

  register(): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(SCHEME, this);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this._shown.get(uri.toString())?.text ?? '// Ask for the generated code again from the NeoSyringe panel.\n';
  }

  /** Opens the answer at the service, or says why the build writes nothing. */
  async show(request: GeneratedRequest, answer: GeneratedAnswer, panel: vscode.ViewColumn | undefined): Promise<void> {
    if ('error' in answer) {
      outputChannel.appendLine(`✗ generated code: ${answer.error}`);
      await vscode.window.showWarningMessage(`The build stops before it writes this container: ${answer.error}`);
      return;
    }
    const uri = uriOf(request.container.file);
    this._put(uri, answer.text, request);
    const document = await vscode.workspace.openTextDocument(uri);
    await showIn(document, answer.text, panel, { start: answer.offset, end: answer.offset });
  }

  /** The requests whose document is still open: they are asked again after an analysis. */
  open(): GeneratedRequest[] {
    const open = new Set(vscode.workspace.textDocuments.filter((document) => document.uri.scheme === SCHEME).map((document) => document.uri.toString()));
    for (const key of this._shown.keys()) if (!open.has(key)) this._shown.delete(key);
    return [...this._shown.values()].map((shown) => shown.request);
  }

  /** Replaces the text of an open document. An old text would lie about the code of today. */
  update(request: GeneratedRequest, answer: GeneratedAnswer): void {
    this._put(uriOf(request.container.file), 'error' in answer ? `// The build stops before it writes this file:\n// ${answer.error.replaceAll('\n', '\n// ')}\n` : answer.text, request);
  }

  private _put(uri: vscode.Uri, text: string, request: GeneratedRequest): void {
    const key = uri.toString();
    const same = this._shown.get(key)?.text === text;
    this._shown.set(key, { text, request });
    if (!same) this._changed.fire(uri);
  }
}

/** `src/container.ts` is shown as `container.generated.ts`: the name says it is not the file. */
function uriOf(file: string): vscode.Uri {
  const { dir, name, ext } = path.posix.parse(file.replaceAll('\\', '/'));
  return vscode.Uri.from({ scheme: SCHEME, path: path.posix.join('/', dir, `${name}.generated${ext}`) });
}
