import * as path from 'node:path';
import type { AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { diskFiles } from '@djodjonx/neosyringe-core/context';

// A refused import names no file. The bundler follows no import of the module that failed: it is given the files the import
// could be, and builds again once one of them is created.

/** What the compiler adds to a name with no extension. */
const ADDED = ['.ts', '.tsx', '.d.ts', '.js', '.jsx'];

/** What the compiler puts in the place of a written extension. */
const REPLACED = new Map<string, readonly string[]>([
  ['.ts', ADDED],
  ['.tsx', ADDED],
  ['.js', ADDED],
  ['.jsx', ADDED],
  ['.mts', ['.mts', '.d.mts', '.mjs']],
  ['.mjs', ['.mts', '.d.mts', '.mjs']],
  ['.cts', ['.cts', '.d.cts', '.cjs']],
  ['.cjs', ['.cts', '.d.cts', '.cjs']],
]);

/** The files a relative specifier could be, from the folder of the file that writes it. */
function candidatesOf(from: string, specifier: string): string[] {
  const base = path.resolve(path.dirname(from), specifier);
  const extension = path.extname(base);
  const stem = base.slice(0, base.length - extension.length);
  return [
    ...(REPLACED.get(extension) ?? []).map((replacement) => `${stem}${replacement}`),
    ...ADDED.map((added) => `${base}${added}`),
    ...ADDED.map((added) => path.join(base, `index${added}`)),
  ];
}

/** The specifier at an error, without its quotes. The compiler counts no byte order mark in its positions. */
function specifierOf({ origin }: AnalysisError): string {
  const text = diskFiles.read(origin.file)?.replace(/^﻿/, '') ?? '';
  return text.slice(origin.start + 1, origin.start + origin.length - 1);
}

/** The files that do not exist and that a refused relative import could be. */
export function missingImportFiles(errors: readonly AnalysisError[]): Set<string> {
  const refused = errors.filter((error) => error.context?.reason === 'unresolved-import');
  return new Set(refused.flatMap((error) => {
    const specifier = specifierOf(error);
    return /^\.\.?\//.test(specifier) ? candidatesOf(error.origin.file, specifier) : [];
  }));
}
