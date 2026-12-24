import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AnalysisAnswer, AnalysisFailure, AnalysisResult, AnalysisSuccess, GenerationAnswer } from './analysis';
import { diagnostics, outputChannel } from './hostOutput';
import { showIn } from './panel/editors';
import type { GeneratedRequest } from './panel/generated';
import { GeneratedDocuments } from './panel/generatedDocuments';
import { targetAt } from './panel/locate';
import { pageMessage } from './panel/messages';
import { withIds, type HostMessage, type PanelState, type PanelTarget } from './panel/protocol';
import { shellHtml } from './panel/shell';
import { WorkerClient } from './panel/workerClient';

/** Where the reader was when the panel was asked for. */
export interface Cursor {
  file: string;
  /** UTF-16 offset in the file. */
  offset?: number;
}

const TITLE = 'NeoSyringe Graph';

export class GraphPanel {
  private static _instance: GraphPanel | undefined;
  private readonly _panel: vscode.WebviewPanel;
  private readonly _cache = new Map<string, AnalysisResult>();
  private readonly _sent = new Map<number, string[] | null>();
  private readonly _asked = new Map<number, { request: GeneratedRequest; show: boolean }>();
  private readonly _files = new Set<string>();
  private readonly _generated: GeneratedDocuments;
  private readonly _worker = new WorkerClient({
    analysed: (answer) => this._onAnswer(answer),
    generated: (answer) => this._onGenerated(answer),
    stopped: (reason) => this._onStop(reason),
  });
  private _lastId = 0;
  private _lastGenerated = 0;
  private _inflight: string[] | null | undefined;
  private _stale = false;
  private _workspaceRoot = '';
  /** The page listens: a message sent before is lost. */
  private _ready = false;
  private _state: PanelState | undefined;
  private _cursor: Cursor | undefined;

  private constructor(extensionUri: vscode.Uri, generated: GeneratedDocuments, cursor?: Cursor) {
    this._generated = generated;
    this._cursor = cursor;
    this._panel = vscode.window.createWebviewPanel('neosyringeGraph', TITLE, vscode.ViewColumn.Beside, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
    });
    this._panel.onDidDispose(() => {
      this._worker.dispose();
      if (GraphPanel._instance === this) GraphPanel._instance = undefined;
    });
    this._panel.onDidChangeViewState(() => {
      if (this._panel.visible && this._stale) {
        this._stale = false;
        this._send(null);
      }
    });
    this._panel.webview.onDidReceiveMessage((value: unknown) => this._onMessage(value));
    const address = (name: string): string => this._panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', name)).toString();
    this._panel.webview.html = shellHtml({
      nonce: randomBytes(16).toString('base64'),
      source: this._panel.webview.cspSource,
      script: address('map.js'),
      style: address('map.css'),
    });
    this._send(null);
  }

  /** Opens the panel, or shows the one there is, on what `cursor` points at. */
  static createOrShow(extensionUri: vscode.Uri, generated: GeneratedDocuments, cursor?: Cursor): void {
    if (GraphPanel._instance) {
      GraphPanel._instance._panel.reveal();
      if (cursor !== undefined) GraphPanel._instance._goTo(cursor);
      return;
    }
    GraphPanel._instance = new GraphPanel(extensionUri, generated, cursor);
  }

  static refresh(savedFiles?: readonly string[]): void {
    GraphPanel._instance?._refresh(savedFiles);
  }

  /** The workspace trust was granted: the next analysis selects its compiler again, and this is that analysis. */
  static trustGranted(): void {
    GraphPanel._instance?._send(null);
  }

  static dispose(): void {
    GraphPanel._instance?._panel.dispose();
  }

  // ---- the page

  private _onMessage(value: unknown): void {
    const message = pageMessage(value);
    if (message?.command === 'ready') {
      this._ready = true;
      this._publish();
      if (this._inflight !== undefined) this._post({ command: 'analysing' });
    }
    if (message?.command === 'refresh') this._send(null);
    if (message?.command === 'openFile' && this._files.has(message.path)) {
      const { path: file, start, end } = message;
      void this._openFile(file, start === undefined ? undefined : { start, end: end ?? start }).then(undefined, report);
    }
    if (message?.command === 'generated') this._askGenerated(message.container, message.registration);
  }

  private _post(message: HostMessage): void {
    if (this._ready) void this._panel.webview.postMessage(message);
  }

  /** Sends all there is to show. The first time after the cursor was given, the page goes there. */
  private _publish(): void {
    if (this._state === undefined || !this._ready) return;
    const target = this._cursor === undefined ? undefined : this._targetOf(this._cursor);
    this._cursor = undefined;
    this._post({ command: 'state', state: this._state, ...(target !== undefined ? { target } : {}) });
  }

  private _targetOf({ file, offset }: Cursor): PanelTarget | undefined {
    return targetAt(this._state?.projects ?? [], file, offset);
  }

  private _goTo(cursor: Cursor): void {
    const target = this._ready ? this._targetOf(cursor) : undefined;
    if (target !== undefined) this._post({ command: 'select', target });
    // Not known yet: a file saved a moment ago is in the answer to come.
    else if (this._inflight !== undefined) this._cursor = cursor;
  }

  private async _openFile(file: string, range: { start: number; end: number } | undefined): Promise<void> {
    const document = await vscode.workspace.openTextDocument(file);
    await showIn(document, range === undefined ? '' : document.getText(), this._panel.viewColumn, range);
  }

  // ---- the code the build writes

  private _askGenerated(container: string, registration: string): void {
    for (const project of this._state?.projects ?? []) {
      const shown = project.containers.find((candidate) => candidate.id === container);
      const found = shown && withIds(shown).find(([id]) => id === registration);
      if (shown && found) this._generate({ tsconfig: project.tsconfig, container: shown.place, registration: found[1] }, true);
    }
  }

  private _generate(request: GeneratedRequest, show: boolean): void {
    const id = ++this._lastGenerated;
    this._asked.set(id, { request, show });
    this._worker.post({ id, workspaceRoot: this._workspaceRoot, trusted: vscode.workspace.isTrusted, generate: request });
  }

  private _onGenerated(answer: GenerationAnswer): void {
    const asked = this._asked.get(answer.id);
    this._asked.delete(answer.id);
    if (asked === undefined) return;
    if (asked.show) void this._generated.show(asked.request, answer.generated, this._panel.viewColumn).then(undefined, report);
    else this._generated.update(asked.request, answer.generated);
  }

  /** The open documents follow the analysis: each one is asked for again, from where its container is now. */
  private _refreshGenerated(): void {
    for (const { container, registration } of this._generated.open()) {
      for (const project of this._state?.projects ?? []) {
        const shown = project.containers.find((candidate) => candidate.place.file === container.file);
        if (shown !== undefined) {
          this._generate({ tsconfig: project.tsconfig, container: shown.place, registration }, false);
          break;
        }
      }
    }
  }

  // ---- the analysis

  private _refresh(savedFiles?: readonly string[]): void {
    if (!this._panel.visible) {
      this._stale = true;
      return;
    }
    this._stale = false;
    this._send(savedFiles === undefined ? null : this._targetsOf(savedFiles));
  }

  /** Listed projects, else tsconfigs whose directory contains the file, else a full discovery. `null` wins. */
  private _targetsOf(files: readonly string[]): string[] | null {
    const hits: string[] = [];
    for (const file of files) {
      const targets = this._targets(file);
      if (targets === null) return null;
      for (const tsconfig of targets) {
        if (!hits.includes(tsconfig)) hits.push(tsconfig);
      }
    }
    return hits;
  }

  private _targets(file: string): string[] | null {
    const listed = this._listed(file);
    if (listed.length > 0) return listed;
    return this._contained(file);
  }

  private _listed(file: string): string[] {
    const hits: string[] = [];
    for (const result of this._cache.values()) {
      if (!('fileNames' in result)) continue;
      if (result.fileNames.some((name) => sameFile(name, file))) hits.push(result.tsconfig);
    }
    return hits;
  }

  private _contained(file: string): string[] | null {
    const hits: string[] = [];
    for (const result of this._cache.values()) {
      if (directoryContains(result.tsconfig, file)) hits.push(result.tsconfig);
    }
    return hits.length > 0 ? hits : null;
  }

  private _send(tsconfigs: string[] | null): void {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!root) {
      this._stop('No workspace folder open.');
      return;
    }
    this._workspaceRoot = root;
    if (this._inflight === undefined) this._inflight = tsconfigs;
    else if (this._inflight === null || tsconfigs === null) this._inflight = null;
    else this._inflight = [...new Set([...this._inflight, ...tsconfigs])];
    const id = ++this._lastId;
    this._sent.clear();
    this._sent.set(id, this._inflight);
    this._worker.post({ id, workspaceRoot: root, tsconfigs: this._inflight, trusted: vscode.workspace.isTrusted });
    this._post({ command: 'analysing' });
  }

  private _onAnswer(answer: AnalysisAnswer): void {
    if (answer.id !== this._lastId) return;
    const sent = this._sent.get(answer.id);
    this._inflight = undefined;
    this._sent.delete(answer.id);
    if (sent === null) this._cache.clear();
    for (const line of answer.compiler ?? []) outputChannel.appendLine(line);
    for (const result of answer.results) {
      if (!isResult(result)) continue;
      this._cache.set(result.tsconfig, result);
      diagnostics.publish(result);
    }
    this._show();
  }

  private _onStop(reason: string): void {
    this._inflight = undefined;
    this._asked.clear();
    this._stop(reason);
  }

  /** There is nothing to show but the reason. */
  private _stop(problem: string): void {
    this._files.clear();
    this._panel.title = TITLE;
    this._state = { projects: [], failures: [], problem };
    this._publish();
  }

  private _show(): void {
    const results = [...this._cache.values()];
    const failed = results.filter(isFailure);
    const projects = results.filter(hasContainers);
    this._panel.title = failed.length > 0 ? `${TITLE} (${failed.length} failed)` : TITLE;
    for (const failure of failed) outputChannel.appendLine(`✗ ${this._nameOf(failure)}: ${failure.error}`);
    this._state = {
      projects: projects.map(({ tsconfig, projectName, containers, diagnostics: loose }) => ({ tsconfig, name: projectName, containers, diagnostics: loose })),
      failures: failed.map((failure) => ({ tsconfig: failure.tsconfig, name: this._nameOf(failure), error: failure.error })),
    };
    this._files.clear();
    for (const file of filesOf(this._state)) this._files.add(file);
    this._publish();
    this._refreshGenerated();
  }

  private _nameOf(failure: AnalysisFailure): string {
    return path.relative(this._workspaceRoot, failure.tsconfig).split(path.sep).join('/');
  }
}

/** The files the page may ask to open: the ones the analysis names. */
function filesOf(state: PanelState): string[] {
  return state.projects.flatMap((project) => [
    ...project.diagnostics.map((diagnostic) => diagnostic.place.file),
    ...project.containers.flatMap((container) => [
      container.place.file,
      ...container.diagnostics.map((diagnostic) => diagnostic.place.file),
      ...container.registrations.flatMap(({ place, providerPlace }) => [place?.file, providerPlace?.file].filter((file) => file !== undefined)),
    ]),
  ]);
}

function report(error: unknown): void {
  outputChannel.appendLine(error instanceof Error ? error.message : String(error));
}

function sameFile(left: string, right: string): boolean {
  const a = left.replaceAll('\\', '/');
  const b = right.replaceAll('\\', '/');
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function directoryContains(tsconfig: string, file: string): boolean {
  const config = tsconfig.replaceAll('\\', '/');
  const slash = file.replaceAll('\\', '/');
  const slashIndex = config.lastIndexOf('/');
  if (slashIndex < 0) return false;
  const prefix = config.slice(0, slashIndex + 1);
  return process.platform === 'win32'
    ? slash.toLowerCase().startsWith(prefix.toLowerCase())
    : slash.startsWith(prefix);
}

function isResult(value: unknown): value is AnalysisResult {
  if (typeof value !== 'object' || value === null) return false;
  if (!('tsconfig' in value) || !('projectName' in value)) return false;
  if (typeof value.tsconfig !== 'string' || typeof value.projectName !== 'string') return false;
  if ('error' in value) return typeof value.error === 'string';
  return 'fileNames' in value && 'containers' in value && Array.isArray(value.fileNames) && Array.isArray(value.containers);
}

function isFailure(result: AnalysisResult): result is AnalysisFailure {
  return 'error' in result;
}

function hasContainers(result: AnalysisResult): result is AnalysisSuccess {
  return 'containers' in result && result.containers.length > 0;
}
