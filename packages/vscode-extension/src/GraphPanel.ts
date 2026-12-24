import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { outputChannel } from './hostOutput';
import { showBeside } from './panel/editors';
import type { GeneratedDocuments } from './panel/generatedDocuments';
import { targetAt } from './panel/locate';
import { pageMessage } from './panel/messages';
import { withIds, type HostMessage, type PanelTarget } from './panel/protocol';
import { shellHtml } from './panel/shell';
import type { Session, SessionEvent } from './session';

/** Where the reader was when the panel was asked for. */
export interface Cursor {
  file: string;
  /** UTF-16 offset in the file. */
  offset?: number;
}

/** What the panel opens on: a place of the code, or a service of the tree. */
export type Asked = { cursor: Cursor } | { target: PanelTarget };

export interface PanelHost {
  extensionUri: vscode.Uri;
  session: Session;
  generated: GeneratedDocuments;
  /** The reader selected a service on the map. */
  selected: (target: PanelTarget) => void;
}

const TITLE = 'NeoSyringe';

/** The tab with the map. What it shows comes from the session. */
export class GraphPanel {
  private static _instance: GraphPanel | undefined;
  private readonly _panel: vscode.WebviewPanel;
  private readonly _listening: vscode.Disposable;
  /** The page listens: a message sent before is lost. */
  private _ready = false;

  private constructor(private readonly _host: PanelHost, private _asked: Asked | undefined, keepFocus: boolean) {
    const { extensionUri, session } = _host;
    this._panel = vscode.window.createWebviewPanel('neosyringeGraph', TITLE, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: keepFocus }, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
    });
    this._listening = session.listen((event) => this._follow(event));
    this._panel.onDidDispose(() => {
      this._listening.dispose();
      session.hold(false);
      if (GraphPanel._instance === this) GraphPanel._instance = undefined;
    });
    this._panel.webview.onDidReceiveMessage((value: unknown) => this._onMessage(value));
    const address = (name: string): string => this._panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', name)).toString();
    this._panel.webview.html = shellHtml({
      nonce: randomBytes(16).toString('base64'),
      source: this._panel.webview.cspSource,
      script: address('map.js'),
      style: address('map.css'),
    });
    session.hold(true);
    session.start();
  }

  /** Opens the panel, or shows the one there is, on what was asked. `keepFocus`: the reader stays where they are, in the tree. */
  static show(host: PanelHost, asked: Asked | undefined, keepFocus = false): void {
    const { _instance: open } = GraphPanel;
    if (open === undefined) {
      GraphPanel._instance = new GraphPanel(host, asked, keepFocus);
      return;
    }
    open._panel.reveal(undefined, keepFocus);
    if (asked !== undefined) open._goTo(asked);
  }

  static dispose(): void {
    GraphPanel._instance?._panel.dispose();
  }

  // ---- what the page is told

  private _follow(event: SessionEvent): void {
    if (event === 'analysing') return this._post({ command: 'analysing' });
    const failed = this._host.session.state?.failures.length ?? 0;
    this._panel.title = failed > 0 ? `${TITLE} (${failed} failed)` : TITLE;
    this._publish();
  }

  private _post(message: HostMessage): void {
    if (this._ready) void this._panel.webview.postMessage(message);
  }

  /** Sends all there is to show. The first time after the page was asked for something, it goes there. */
  private _publish(): void {
    const { state } = this._host.session;
    if (state === undefined || !this._ready) return;
    const target = this._asked === undefined ? undefined : this._targetOf(this._asked);
    this._asked = undefined;
    this._post({ command: 'state', state, ...(target !== undefined ? { target } : {}) });
  }

  private _targetOf(asked: Asked): PanelTarget | undefined {
    return 'target' in asked ? asked.target : targetAt(this._host.session.state?.projects ?? [], asked.cursor.file, asked.cursor.offset);
  }

  private _goTo(asked: Asked): void {
    const target = this._ready ? this._targetOf(asked) : undefined;
    if (target !== undefined) this._post({ command: 'select', target });
    // Not known yet: a file saved a moment ago is in the answer to come.
    else if (this._host.session.busy) this._asked = asked;
  }

  // ---- what the page asks

  private _onMessage(value: unknown): void {
    const { session, selected } = this._host;
    const message = pageMessage(value);
    switch (message?.command) {
      case 'ready': {
        this._ready = true;
        this._publish();
        if (session.busy) this._post({ command: 'analysing' });
        return;
      }
      case 'refresh': return session.refresh();
      case 'selected': return selected({ container: message.container, ...(message.registration === undefined ? {} : { registration: message.registration }) });
      case 'generated': return this._showGenerated(message.container, message.registration);
      case 'openFile': {
        const { path: file, start, end } = message;
        if (session.names(file)) void this._openFile(file, start === undefined ? undefined : { start, end: end ?? start }).then(undefined, report);
      }
    }
  }

  private async _openFile(file: string, range: { start: number; end: number } | undefined): Promise<void> {
    const document = await vscode.workspace.openTextDocument(file);
    await showBeside(document, range === undefined ? '' : document.getText(), this._panel.viewColumn, range);
  }

  /** The code the reader wrote on one side, the code the build writes for it on the other, over the map. */
  private _showGenerated(container: string, registration: string): void {
    const { session, generated } = this._host;
    for (const project of session.state?.projects ?? []) {
      const shown = project.containers.find((candidate) => candidate.id === container);
      const found = shown && withIds(shown).find(([id]) => id === registration)?.[1];
      if (shown === undefined || found === undefined) continue;
      const request = { tsconfig: project.tsconfig, container: shown.place, registration: found };
      session.generate(request, (answer) => {
        const written = 'error' in answer || found.place === undefined ? Promise.resolve() : this._openFile(found.place.file, found.place);
        void written.then(() => generated.show(request, answer, this._panel.viewColumn)).then(undefined, report);
      });
      return;
    }
  }
}

function report(error: unknown): void {
  outputChannel.appendLine(error instanceof Error ? error.message : String(error));
}
