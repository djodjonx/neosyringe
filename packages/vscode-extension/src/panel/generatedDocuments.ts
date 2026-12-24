import * as path from 'node:path';
import * as vscode from 'vscode';
import { positionOf } from '../diagnostics';
import { outputChannel } from '../hostOutput';
import type { Session } from '../session';
import { accessorsOf, callsOf, inFile, nameOf, serviceOf } from './accessors';
import { showIn } from './editors';
import type { GeneratedAnswer, GeneratedRequest } from './generated';

const SCHEME = 'neosyringe-generated';

interface Shown {
  text: string;
  request: GeneratedRequest;
}

/**
 * The read-only documents that hold the code the build writes. Nothing is written on the disk. The methods that give the
 * services have short names there: a line above each one names the service, and a call goes to its method.
 */
export class GeneratedDocuments implements vscode.TextDocumentContentProvider, vscode.CodeLensProvider, vscode.DocumentLinkProvider {
  private readonly _changed = new vscode.EventEmitter<vscode.Uri>();
  private readonly _shown = new Map<string, Shown>();
  readonly onDidChange = this._changed.event;

  constructor(private readonly _session: Session) {}

  register(): vscode.Disposable[] {
    return [
      vscode.workspace.registerTextDocumentContentProvider(SCHEME, this),
      vscode.languages.registerCodeLensProvider({ scheme: SCHEME }, this),
      vscode.languages.registerDocumentLinkProvider({ scheme: SCHEME }, this),
      this._session.listen((event) => {
        if (event === 'state') this._follow();
      }),
    ];
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this._shown.get(uri.toString())?.text ?? '// Ask for the generated code again from the NeoSyringe panel.\n';
  }

  provideCodeLenses(document: Pick<vscode.TextDocument, 'uri' | 'getText'>): vscode.CodeLens[] {
    const file = this._shown.get(document.uri.toString())?.request.container.file;
    if (file === undefined) return [];
    const text = document.getText();
    const containers = inFile(this._session.containers, file);
    return accessorsOf(text).flatMap((accessor) => {
      const target = serviceOf(accessor, containers);
      if (target === undefined) return [];
      const { line, character } = positionOf(text, accessor.at);
      return [new vscode.CodeLens(new vscode.Range(line, character, line, character), {
        title: `$(type-hierarchy) Show ${nameOf(accessor)} on the map`,
        command: 'neosyringe.showService',
        arguments: [target.container, target.registration],
      })];
    });
  }

  provideDocumentLinks(document: Pick<vscode.TextDocument, 'uri' | 'getText'>): vscode.DocumentLink[] {
    const text = document.getText();
    return callsOf(text, accessorsOf(text)).map(({ start, end, to }) => {
      const [from, until, there] = [positionOf(text, start), positionOf(text, end), positionOf(text, to.at)];
      const link = new vscode.DocumentLink(new vscode.Range(from.line, from.character, until.line, until.character), document.uri.with({ fragment: `L${there.line + 1},${there.character + 1}` }));
      link.tooltip = `Go to ${nameOf(to)}`;
      return link;
    });
  }

  /** Opens the answer at the service in `column`, or says why the build writes nothing. */
  async show(request: GeneratedRequest, answer: GeneratedAnswer, column: vscode.ViewColumn | undefined): Promise<void> {
    if ('error' in answer) {
      outputChannel.appendLine(`✗ generated code: ${answer.error}`);
      await vscode.window.showWarningMessage(`The build stops before it writes this container: ${answer.error}`);
      return;
    }
    const uri = uriOf(request.container.file);
    this._put(uri, answer.text, request);
    const document = await vscode.workspace.openTextDocument(uri);
    // The start of the line, not the call in it: the editor would scroll sideways, and cut the code.
    const line = answer.text.lastIndexOf('\n', answer.offset - 1) + 1;
    const start = line + answer.text.slice(line).search(/\S/);
    await showIn(document, answer.text, column ?? vscode.ViewColumn.Beside, { start, end: start });
  }

  /** The open documents follow the analysis: each one is asked for again, from where its container is now. */
  private _follow(): void {
    const open = new Set(vscode.workspace.textDocuments.filter((document) => document.uri.scheme === SCHEME).map((document) => document.uri.toString()));
    for (const [key, { request }] of this._shown) {
      if (!open.has(key)) {
        this._shown.delete(key);
        continue;
      }
      const project = this._session.state?.projects.find(({ containers }) => inFile(containers, request.container.file).length > 0);
      const [container] = inFile(project?.containers ?? [], request.container.file);
      if (project === undefined || container === undefined) continue;
      const again = { tsconfig: project.tsconfig, container: container.place, registration: request.registration };
      this._session.generate(again, (answer) => this._update(again, answer));
    }
  }

  /** Replaces the text of an open document. An old text would lie about the code of today. */
  private _update(request: GeneratedRequest, answer: GeneratedAnswer): void {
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
