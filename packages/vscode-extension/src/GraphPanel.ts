import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import * as vscode from 'vscode';
// The "." entry also exports the serializer: `sideEffects: false` of the package keeps the compiler out of the host bundle.
import { buildProjectHtml } from '@djodjonx/neosyringe-ui';
import type { AnalysisAnswer, AnalysisFailure, AnalysisRequest, AnalysisResult, AnalysisSuccess } from './analysis';
import { diagnostics, outputChannel } from './hostOutput';

const ANALYZING = '<p style="font-family:system-ui;padding:24px;background:#1e1e2e;color:#cdd6f4">Analyzing…</p>';

function getNonce(): string {
  return randomBytes(16).toString('base64');
}

export class GraphPanel {
  private static _instance: GraphPanel | undefined;
  private readonly _panel: vscode.WebviewPanel;
  private readonly _extensionUri: vscode.Uri;
  private readonly _cache = new Map<string, AnalysisResult>();
  private readonly _sent = new Map<number, string[] | null>();
  private _worker: Worker | undefined;
  private _lastId = 0;
  private _inflight: string[] | null | undefined;
  private _stale = false;
  private _disposed = false;
  private _workspaceRoot = '';
  private readonly _sources = new Set<string>();

  private constructor(extensionUri: vscode.Uri, initialFilePath?: string) {
    this._extensionUri = extensionUri;
    this._panel = vscode.window.createWebviewPanel(
      'neosyringeGraph',
      'NeoSyringe Graph',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
      },
    );
    this._panel.onDidDispose(() => {
      this._stopWorker();
      if (GraphPanel._instance === this) GraphPanel._instance = undefined;
    });
    this._panel.onDidChangeViewState(() => {
      if (this._panel.visible && this._stale) {
        this._stale = false;
        this._dispatch(undefined);
      }
    });
    this._panel.webview.onDidReceiveMessage((msg: unknown) => {
      if (typeof msg !== 'object' || msg === null) return;
      const command = 'command' in msg ? msg.command : undefined;
      const file = 'path' in msg ? msg.path : undefined;
      if (command === 'openFile' && typeof file === 'string' && this._sources.has(file)) {
        vscode.workspace.openTextDocument(file).then((doc) => vscode.window.showTextDocument(doc)).then(undefined, (error: unknown) => {
          outputChannel.appendLine(error instanceof Error ? error.message : String(error));
        });
        return;
      }
      if (command === 'refresh') this._dispatch(undefined);
    });
    this._panel.webview.html = ANALYZING;
    this._dispatch(undefined);
    if (initialFilePath) {
      setTimeout(() => {
        this._panel.webview.postMessage({ command: 'selectByPath', path: initialFilePath });
      }, 500);
    }
  }

  static createOrShow(extensionUri: vscode.Uri, filePath?: string): void {
    if (GraphPanel._instance) {
      GraphPanel._instance._panel.reveal();
      if (filePath) {
        GraphPanel._instance._panel.webview.postMessage({ command: 'selectByPath', path: filePath });
      }
      return;
    }
    GraphPanel._instance = new GraphPanel(extensionUri, filePath);
  }

  static refresh(savedFiles?: readonly string[]): void {
    GraphPanel._instance?._refresh(savedFiles);
  }

  /** The workspace trust was granted: the next analysis selects its compiler again, and this is that analysis. */
  static trustGranted(): void {
    GraphPanel._instance?._dispatch(undefined);
  }

  static dispose(): void {
    GraphPanel._instance?._panel.dispose();
  }

  private _refresh(savedFiles?: readonly string[]): void {
    if (!this._panel.visible) {
      this._stale = true;
      return;
    }
    this._stale = false;
    this._dispatch(savedFiles);
  }

  private _dispatch(savedFiles?: readonly string[]): void {
    if (savedFiles === undefined) {
      this._send(null);
      return;
    }
    const targets = this._targetsOf(savedFiles);
    this._send(targets);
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
      this._sources.clear();
      this._panel.webview.html = errorPage('No workspace folder open.');
      return;
    }
    this._workspaceRoot = root;
    if (this._inflight === undefined) this._inflight = tsconfigs;
    else if (this._inflight === null || tsconfigs === null) this._inflight = null;
    else this._inflight = [...new Set([...this._inflight, ...tsconfigs])];
    const id = ++this._lastId;
    this._sent.clear();
    this._sent.set(id, this._inflight);
    this._ensureWorker().postMessage({
      id,
      workspaceRoot: root,
      tsconfigs: this._inflight,
      trusted: vscode.workspace.isTrusted,
    } satisfies AnalysisRequest);
  }

  private _ensureWorker(): Worker {
    if (this._worker) return this._worker;
    const worker = new Worker(path.join(__dirname, 'analysisWorker.js'), { execArgv: [] });
    this._worker = worker;
    worker.on('message', (value: unknown) => {
      if (isAnswer(value)) this._onAnswer(value);
    });
    worker.on('error', (error: unknown) => {
      if (this._disposed || this._worker !== worker) return;
      this._worker = undefined;
      this._sources.clear();
      this._panel.webview.html = errorPage(error instanceof Error ? error.message : String(error));
    });
    worker.on('exit', (code) => {
      if (this._disposed || this._worker !== worker) return;
      this._worker = undefined;
      this._sources.clear();
      this._panel.webview.html = errorPage(`Analysis worker exited (${code})`);
    });
    return worker;
  }

  private _stopWorker(): void {
    this._disposed = true;
    const worker = this._worker;
    this._worker = undefined;
    worker?.terminate();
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
    this._render();
  }

  private _render(): void {
    const results = [...this._cache.values()];
    const failed = results.filter(isFailure);
    const withGraphs = results.filter(hasGraphs);
    if (withGraphs.length > 0) {
      this._panel.title = failed.length > 0 ? `NeoSyringe Graph (${failed.length} failed)` : 'NeoSyringe Graph';
      for (const failure of failed) outputChannel.appendLine(`✗ ${failureLine(this._workspaceRoot, failure)}`);
      this._panel.webview.html = this._graphHtml(withGraphs);
      return;
    }
    this._panel.title = 'NeoSyringe Graph';
    if (failed.length > 0) {
      this._sources.clear();
      this._panel.webview.html = errorPage(failed.map((failure) => failureLine(this._workspaceRoot, failure)).join('\n'));
      return;
    }
    this._sources.clear();
    this._panel.webview.html = noContainersPage();
  }

  private _graphHtml(projects: AnalysisSuccess[]): string {
    const nonce = getNonce();
    this._sources.clear();
    for (const project of projects) {
      for (const graph of project.graphs) {
        if (typeof graph.sourceFileName === 'string') this._sources.add(graph.sourceFileName);
      }
    }
    const scriptUri = this._panel.webview.asWebviewUri(
      vscode.Uri.joinPath(this._extensionUri, 'media', 'webview.js'),
    );
    const cytoscapeUri = this._panel.webview.asWebviewUri(
      vscode.Uri.joinPath(this._extensionUri, 'media', 'cytoscape.js'),
    );
    return buildProjectHtml(
      projects.map((result) => ({ projectName: result.projectName, graphs: result.graphs })),
      nonce,
      this._panel.webview.cspSource,
      scriptUri.toString(),
      cytoscapeUri.toString(),
    );
  }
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

function failureLine(workspaceRoot: string, result: AnalysisFailure): string {
  const relative = path.relative(workspaceRoot, result.tsconfig).split(path.sep).join('/');
  return `${relative}: ${result.error}`;
}

function isAnswer(value: unknown): value is AnalysisAnswer {
  if (typeof value !== 'object' || value === null) return false;
  if (!('id' in value) || !('results' in value)) return false;
  return typeof value.id === 'number' && Array.isArray(value.results);
}

function isResult(value: unknown): value is AnalysisResult {
  if (typeof value !== 'object' || value === null) return false;
  if (!('tsconfig' in value) || !('projectName' in value)) return false;
  if (typeof value.tsconfig !== 'string' || typeof value.projectName !== 'string') return false;
  if ('error' in value) return typeof value.error === 'string';
  return 'fileNames' in value && 'graphs' in value && Array.isArray(value.fileNames) && Array.isArray(value.graphs);
}

function isFailure(result: AnalysisResult): result is AnalysisFailure {
  return 'error' in result;
}

function hasGraphs(result: AnalysisResult): result is AnalysisSuccess {
  return 'graphs' in result && result.graphs.length > 0;
}

function errorPage(message: string): string {
  return `<!DOCTYPE html><html><body style="font-family:system-ui;padding:24px;background:#1a1a2e;color:#ef9a9a">
    <h2>⚠️ NeoSyringe — Analysis Error</h2>
    <pre style="background:#2d2d4a;padding:16px;border-radius:8px;overflow:auto">${escapeHtml(message)}</pre>
  </body></html>`;
}

function noContainersPage(): string {
  return `<!DOCTYPE html><html><body style="font-family:system-ui;padding:24px;background:#1a1a2e;color:#90caf9">
    <h2>NeoSyringe — No Containers Found</h2>
    <p>No <code>defineBuilderConfig</code> calls detected in this workspace.</p>
  </body></html>`;
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
