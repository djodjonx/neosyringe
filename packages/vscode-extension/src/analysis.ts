import * as fs from 'node:fs';
import * as path from 'node:path';
import { Analyzer, toStableDiagnostic, type AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { selectBinding, type SelectedBinding, type ViewHooks } from '@djodjonx/neosyringe-core/context';
import { panelContainers } from './panel/containers';
import type { GeneratedAnswer, GeneratedRequest } from './panel/generated';
import type { PanelContainer, PanelDiagnostic } from './panel/protocol';

/** `null` asks the worker to discover every tsconfig under `workspaceRoot`. */
export interface AnalysisRequest {
  id: number;
  workspaceRoot: string;
  tsconfigs: string[] | null;
  /** `vscode.workspace.isTrusted`: only a trusted workspace is read with its own TypeScript. */
  trusted?: boolean;
}

/** An analyzer error as the editor shows it. `line` and `column` are 1-based as in the CLI report; `start` and `end` are offsets in `file`. */
export interface AnalysisDiagnostic {
  code?: string;
  severity: 'error' | 'warning';
  message: string;
  file: string;
  line: number;
  column: number;
  start: number;
  /** `origin.start + origin.length` */
  end: number;
}

export interface AnalysisSuccess {
  tsconfig: string;
  projectName: string;
  fileNames: string[];
  containers: PanelContainer[];
  /** The diagnostics no container owns. */
  diagnostics: PanelDiagnostic[];
  /** What `extractAllErrors()` found; the containers are still shown. */
  errors: AnalysisDiagnostic[];
}

export interface AnalysisFailure {
  tsconfig: string;
  projectName: string;
  error: string;
  /** Empty: a failure is a throw or a tsconfig error, not a finding of the analyzer. */
  errors: AnalysisDiagnostic[];
}

export type AnalysisResult = AnalysisSuccess | AnalysisFailure;

export interface AnalysisAnswer {
  id: number;
  results: AnalysisResult[];
  /** The `compiler:` and `why:` lines of this analysis. */
  compiler?: string[];
}

/** Asks for the code the build writes for one container. */
export interface GenerationRequest {
  id: number;
  workspaceRoot: string;
  trusted?: boolean;
  generate: GeneratedRequest;
}

export interface GenerationAnswer {
  id: number;
  generated: GeneratedAnswer;
}

const SKIP = new Set(['node_modules', 'dist', '.git']);

/** Today's workspace walk: depth 6, skipping dependencies, build output and git metadata. */
export function discoverTsconfigs(root: string): string[] {
  const found: string[] = [];
  walk(root, found, 0);
  return found;
}

function walk(dir: string, found: string[], depth: number): void {
  if (depth > 6) return;
  const tsconfig = path.join(dir, 'tsconfig.json');
  if (fs.existsSync(tsconfig)) found.push(tsconfig);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (SKIP.has(entry.name)) continue;
    walk(path.join(dir, entry.name), found, depth + 1);
  }
}

/**
 * The projects of `tsconfigs`, each once. A tsconfig that lists no file and references others stands for them: it is the
 * root of the Vite and Nuxt templates.
 */
export function analyseProjects(tsconfigs: readonly string[], workspaceRoot: string, chosen: SelectedBinding = selectBinding()): AnalysisResult[] {
  return tsconfigs.map((tsconfig) => analyseProject(tsconfig, workspaceRoot, undefined, chosen));
}

/**
 * One project. A throw or a tsconfig diagnostic becomes `error`.
 * TS18003 ("No inputs were found") stays an empty file list: the project is skipped, as today.
 */
export function analyseProject(
  tsconfigPath: string,
  workspaceRoot: string,
  hooks?: ViewHooks,
  chosen: SelectedBinding = selectBinding(),
): AnalysisResult {
  const projectName = projectNameOf(workspaceRoot, tsconfigPath);
  try {
    if ('unsupported' in chosen) return failure(tsconfigPath, projectName, chosen.unsupported);
    const { binding } = chosen;
    const resolved = binding.resolveProject({ cwd: path.dirname(tsconfigPath), project: tsconfigPath });
    const blocking = resolved.parseErrors.filter((diagnostic) => !isNoInputs(diagnostic));
    if (blocking.length > 0) {
      return failure(tsconfigPath, projectName, diagnosticText(blocking));
    }
    if (resolved.fileNames.length === 0) {
      return { tsconfig: tsconfigPath, projectName, fileNames: [], containers: [], diagnostics: [], errors: [] };
    }
    const view = binding.openView(resolved);
    try {
      hooks?.viewOpened(view);
      const analyzer = new Analyzer(view, { root: resolved.root, validation: 'strict' });
      const graphs = analyzer.extractAll();
      const errors = analyzer.extractAllErrors();
      const textOf = (file: string): string | undefined => {
        const source = view.sourceFile(file);
        return source === undefined ? undefined : view.syntax.fullTextOf(source);
      };
      const shown = panelContainers({ tsconfig: tsconfigPath, root: resolved.root, graphs, errors, textOf });
      return { tsconfig: tsconfigPath, projectName, fileNames: resolved.fileNames, ...shown, errors: errors.map(diagnosticOf) };
    } finally {
      view.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure(tsconfigPath, projectName, message);
  }
}

function failure(tsconfig: string, projectName: string, error: string): AnalysisFailure {
  return { tsconfig, projectName, error, errors: [] };
}

/** The fields the CLI `--json` report has, from the same `toStableDiagnostic`, and the span of the node. */
function diagnosticOf(error: AnalysisError): AnalysisDiagnostic {
  const stable = toStableDiagnostic(error);
  return {
    ...(stable.code !== undefined ? { code: stable.code } : {}),
    severity: stable.severity,
    message: stable.message,
    file: stable.file,
    line: stable.line,
    column: stable.column,
    start: error.origin.start,
    end: error.origin.start + error.origin.length,
  };
}

function projectNameOf(workspaceRoot: string, tsconfigPath: string): string {
  const relative = path.relative(workspaceRoot, path.dirname(tsconfigPath));
  return relative || path.basename(workspaceRoot);
}

function isNoInputs(diagnostic: { code: number }): boolean {
  return diagnostic.code === 18003;
}

function diagnosticText(diagnostics: readonly { text: string }[]): string {
  return diagnostics.map((diagnostic) => diagnostic.text).join('\n');
}
