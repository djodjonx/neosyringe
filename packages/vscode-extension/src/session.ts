import * as path from 'node:path';
import * as vscode from 'vscode';
import type { AnalysisAnswer, AnalysisFailure, AnalysisResult, AnalysisSuccess, GenerationAnswer } from './analysis';
import { diagnostics, outputChannel } from './hostOutput';
import { modelOf, type Model } from './map/model';
import { distinct } from './panel/distinct';
import type { GeneratedAnswer, GeneratedRequest } from './panel/generated';
import type { PanelContainer, PanelState } from './panel/protocol';
import { WorkerClient } from './panel/workerClient';

/** `analysing`: an analysis starts. `state`: what there is to show changed. */
export type SessionEvent = 'analysing' | 'state';

/**
 * The analysis of the workspace, shared by the panel, the tree, the status bar and the line above the code. It starts when
 * one of them asks for it. From then on each save gives a new state.
 */
export class Session {
  private readonly _listeners = new Set<(event: SessionEvent) => void>();
  private readonly _cache = new Map<string, AnalysisResult>();
  private readonly _asked = new Map<number, (answer: GeneratedAnswer) => void>();
  private readonly _files = new Set<string>();
  private readonly _worker = new WorkerClient({
    analysed: (answer) => this._onAnswer(answer),
    generated: (answer) => this._onGenerated(answer),
    stopped: (reason) => {
      this._inflight = undefined;
      this._asked.clear();
      this._stop(reason);
    },
  });
  private _lastId = 0;
  private _lastGenerated = 0;
  /** The projects of the analysis on its way, `null` for all of them. */
  private _inflight: string[] | null | undefined;
  private _workspaceRoot = '';
  private _started = false;
  private _held = false;
  private _state: PanelState | undefined;
  private _model: Model | undefined;

  get state(): PanelState | undefined {
    return this._state;
  }

  get model(): Model {
    this._model ??= modelOf(this._state ?? { projects: [] });
    return this._model;
  }

  get busy(): boolean {
    return this._inflight !== undefined;
  }

  get containers(): PanelContainer[] {
    return (this._state?.projects ?? []).flatMap((project) => project.containers);
  }

  /** The files the page may ask to open: the ones the analysis names. */
  names(file: string): boolean {
    return this._files.has(file);
  }

  listen(listener: (event: SessionEvent) => void): vscode.Disposable {
    this._listeners.add(listener);
    return { dispose: () => this._listeners.delete(listener) };
  }

  // ---- when it runs

  /** The first call analyses the workspace. The next ones do nothing. */
  start(): void {
    if (!this._started) this.refresh();
  }

  refresh(): void {
    this._started = true;
    this._send(null);
  }

  saved(files: readonly string[]): void {
    if (this._started) this._send(this._targetsOf(files));
  }

  /** The workspace trust was granted: the next analysis selects its compiler again, and this is that analysis. */
  trustGranted(): void {
    if (this._started) this._send(null);
  }

  /** While the panel is open the thread stays, for a quick answer. Without it, the thread ends with each answer: it holds a compiler. */
  hold(held: boolean): void {
    this._held = held;
    this._rest();
  }

  /** The thread ends, with the compiler process an analysis in flight may hold, and nothing is shown any more. */
  close(): void {
    this._worker.end();
    this._started = false;
    this._inflight = undefined;
    this._lastId += 1;
    this._asked.clear();
    this._cache.clear();
    this._set(undefined);
  }

  /** The code the build writes for a container. */
  generate(request: GeneratedRequest, then: (answer: GeneratedAnswer) => void): void {
    const id = ++this._lastGenerated;
    this._asked.set(id, then);
    this._worker.post({ id, workspaceRoot: this._workspaceRoot, trusted: vscode.workspace.isTrusted, generate: request });
  }

  private _rest(): void {
    if (!this._held && !this.busy && this._asked.size === 0) this._worker.end();
  }

  // ---- what a save concerns

  /** Listed projects, else tsconfigs whose directory contains the file, else a full discovery. `null` wins. */
  private _targetsOf(files: readonly string[]): string[] | null {
    const hits = new Set<string>();
    for (const file of files) {
      const listed = [...this._cache.values()].filter((result) => 'fileNames' in result && result.fileNames.some((name) => sameFile(name, file)));
      const targets = listed.length > 0 ? listed : [...this._cache.values()].filter((result) => directoryContains(result.tsconfig, file));
      if (targets.length === 0) return null;
      for (const { tsconfig } of targets) hits.add(tsconfig);
    }
    return [...hits];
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
    this._worker.post({ id: ++this._lastId, workspaceRoot: root, tsconfigs: this._inflight, trusted: vscode.workspace.isTrusted });
    this._tell('analysing');
  }

  // ---- the answers

  private _onAnswer(answer: AnalysisAnswer): void {
    // A newer request is on its way, and it asks for all this one asked for.
    if (answer.id !== this._lastId) return;
    if (this._inflight === null) this._cache.clear();
    this._inflight = undefined;
    for (const line of answer.compiler ?? []) outputChannel.appendLine(line);
    for (const result of answer.results) {
      if (!isResult(result)) continue;
      this._cache.set(result.tsconfig, result);
      diagnostics.publish(result);
    }
    this._show();
    this._rest();
  }

  private _onGenerated(answer: GenerationAnswer): void {
    const then = this._asked.get(answer.id);
    this._asked.delete(answer.id);
    then?.(answer.generated);
    this._rest();
  }

  /** There is nothing to show but the reason. */
  private _stop(problem: string): void {
    this._set({ projects: [], failures: [], problem });
  }

  private _show(): void {
    const results = [...this._cache.values()];
    const failures = results.filter(isFailure).map((failure) => ({ tsconfig: failure.tsconfig, name: this._nameOf(failure), error: failure.error }));
    for (const failure of failures) outputChannel.appendLine(`✗ ${failure.name}: ${failure.error}`);
    const projects = results.filter(hasContainers).map(({ tsconfig, projectName, containers, diagnostics: loose }) => ({ tsconfig, name: projectName, containers, diagnostics: loose }));
    this._set({ projects: distinct(projects), failures });
  }

  private _set(state: PanelState | undefined): void {
    this._state = state;
    this._model = undefined;
    this._files.clear();
    for (const file of filesOf(state)) this._files.add(file);
    this._tell('state');
  }

  private _tell(event: SessionEvent): void {
    for (const listener of this._listeners) listener(event);
  }

  private _nameOf(failure: AnalysisFailure): string {
    return path.relative(this._workspaceRoot, failure.tsconfig).split(path.sep).join('/');
  }
}

function filesOf(state: PanelState | undefined): string[] {
  return (state?.projects ?? []).flatMap((project) => [
    ...project.diagnostics.map((diagnostic) => diagnostic.place.file),
    ...project.containers.flatMap((container) => [
      container.place.file,
      ...container.diagnostics.map((diagnostic) => diagnostic.place.file),
      ...container.registrations.flatMap(({ place, providerPlace }) => [place?.file, providerPlace?.file].filter((file) => file !== undefined)),
    ]),
  ]);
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
