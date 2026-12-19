import * as fs from 'node:fs';
import * as path from 'node:path';
import { Analyzer } from '@djodjonx/neosyringe-core/analyzer';
import { selectBinding, type ViewHooks } from '@djodjonx/neosyringe-core/context';
import { serializeGraph, type SerializableGraph } from '@djodjonx/neosyringe-ui';

/** `null` asks the worker to discover every tsconfig under `workspaceRoot`. */
export interface AnalysisRequest {
  id: number;
  workspaceRoot: string;
  tsconfigs: string[] | null;
}

export interface AnalysisSuccess {
  tsconfig: string;
  projectName: string;
  fileNames: string[];
  graphs: SerializableGraph[];
}

export interface AnalysisFailure {
  tsconfig: string;
  projectName: string;
  error: string;
}

export type AnalysisResult = AnalysisSuccess | AnalysisFailure;

export interface AnalysisAnswer {
  id: number;
  results: AnalysisResult[];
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
 * One project. A throw or a tsconfig diagnostic becomes `error`.
 * TS18003 ("No inputs were found") stays an empty file list: the project is skipped, as today.
 */
export function analyseProject(tsconfigPath: string, workspaceRoot: string, hooks?: ViewHooks): AnalysisResult {
  const projectName = projectNameOf(workspaceRoot, tsconfigPath);
  try {
    const selected = selectBinding();
    if ('unsupported' in selected) return { tsconfig: tsconfigPath, projectName, error: selected.unsupported };
    const { binding } = selected;
    const resolved = binding.resolveProject({ cwd: path.dirname(tsconfigPath), project: tsconfigPath });
    const blocking = resolved.parseErrors.filter((diagnostic) => !isNoInputs(diagnostic));
    if (blocking.length > 0) {
      return { tsconfig: tsconfigPath, projectName, error: diagnosticText(blocking) };
    }
    if (resolved.fileNames.length === 0) {
      return { tsconfig: tsconfigPath, projectName, fileNames: [], graphs: [] };
    }
    const view = binding.openView(resolved);
    try {
      hooks?.viewOpened(view);
      const graphs = new Analyzer(view, { root: resolved.root, validation: 'strict' }).extractAll().map((graph) => serializeGraph(graph));
      return { tsconfig: tsconfigPath, projectName, fileNames: resolved.fileNames, graphs };
    } finally {
      view.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { tsconfig: tsconfigPath, projectName, error: message };
  }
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
