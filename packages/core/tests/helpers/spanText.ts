import { readFileSync } from 'node:fs';
import type * as ts from 'typescript';
import type { AnalysisError } from '../../src/analyzer/types';

/**
 * The text of an error is read from the file its plain `origin` names. A program made in memory has no file on disk:
 * `tracked(program)` remembers its texts, and `spanTextOf` reads them back.
 */
const memory = new Map<string, string>();

function key(file: string): string {
  return file.replace(/\\/g, '/').toLowerCase();
}

/** Remembers the text of every source file of `program`, and returns the program. */
export function tracked<T extends ts.Program>(program: T): T {
  for (const file of program.getSourceFiles()) {
    if (!file.isDeclarationFile) memory.set(key(file.fileName), file.text);
  }
  return program;
}

/** The text the error spans: what `node.getText()` returned before the error was plain. */
export function spanTextOf(error: AnalysisError): string {
  const text = memory.get(key(error.origin.file)) ?? readFileSync(error.origin.file, 'utf8');
  return text.slice(error.origin.start, error.origin.start + error.origin.length);
}

/** The offset where the error ends. */
export function endOf(error: AnalysisError): number {
  return error.origin.start + error.origin.length;
}
