import * as fs from 'node:fs';
import * as vscode from 'vscode';
import type { AnalysisDiagnostic, AnalysisResult } from './analysis';

/**
 * The diagnostics of the analyzer in the Problems panel: the entries of each project, replaced at each analysis of it.
 * A project that no longer reports a file loses its entries there.
 */
export class ProjectDiagnostics {
  private readonly _files = new Map<string, Set<string>>();

  constructor(private readonly _collection: vscode.DiagnosticCollection) {}

  /** Replaces what `result.tsconfig` published before with what it reports now. */
  publish(result: AnalysisResult): void {
    for (const file of this._files.get(result.tsconfig) ?? []) this._collection.delete(vscode.Uri.file(file));
    const byFile = new Map<string, AnalysisDiagnostic[]>();
    for (const error of result.errors ?? []) byFile.set(error.file, [...(byFile.get(error.file) ?? []), error]);
    this._files.set(result.tsconfig, new Set(byFile.keys()));
    for (const [file, errors] of byFile) {
      const text = readText(file);
      this._collection.set(vscode.Uri.file(file), errors.map((error) => diagnosticOf(error, text)));
    }
  }

  /** The workspace closed: no entry stays. */
  clear(): void {
    this._files.clear();
    this._collection.clear();
  }
}

function diagnosticOf(error: AnalysisDiagnostic, text: string | undefined): vscode.Diagnostic {
  const line = error.line - 1;
  const character = error.column - 1;
  const end = text === undefined ? { line, character } : positionOf(text, error.end);
  const range = new vscode.Range(line, character, end.line, end.character);
  const diagnostic = new vscode.Diagnostic(range, error.message, error.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Error);
  if (error.code !== undefined) diagnostic.code = error.code;
  diagnostic.source = 'NeoSyringe';
  return diagnostic;
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** 0-based line and character of an offset, as an editor counts them (`\n` ends a line). */
export function positionOf(text: string, offset: number): { line: number; character: number } {
  const before = text.slice(0, offset).split('\n');
  return { line: before.length - 1, character: (before.at(-1) ?? '').length };
}
