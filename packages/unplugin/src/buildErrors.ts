import { realpathSync } from 'node:fs';
import * as path from 'node:path';
import { formatDiagnostic, toActionableDiagnostic, type AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { canonicalPath } from './analysisCache';

/** Where a build error starts: the file as the program names it, a 1-based line and a 0-based column (what bundlers read). */
export interface BuildLocation {
  file: string;
  line: number;
  column: number;
}

/** The error a failed transform throws: the text is the blocks of `neosyringe-check`, the position is native to the bundler. */
export type NeoBuildError = Error & {
  file: string;
  id: string;
  analysisErrors: AnalysisError[];
  loc: BuildLocation;
  /** webpack and Rspack print the message alone when this is set. */
  hideStack: true;
};

/**
 * The name the disk gives to a path. Windows has two for one folder (`RUNNER~1` is `runneradmin`): Vite 8.4 passes its root
 * by the long one, and the program names its files the way the build was started.
 */
function nameOnDisk(file: string): string {
  const real = canonicalPath(file);
  try {
    return realpathSync.native(real);
  } catch {
    return real;
  }
}

/**
 * The text of the build errors: one `neosyringe-check` block per error (position, code, message, chain, fix),
 * a blank line between blocks. Files are relative to the bundler root.
 */
export function formatBuildErrors(errors: readonly AnalysisError[], root: string): string {
  const base = nameOnDisk(root);
  return errors
    .map((error) => {
      const diagnostic = toActionableDiagnostic(error);
      // Both sides are real paths: a bundler may name the root or the file through a symlink (a temporary folder on macOS).
      const file = path.relative(base, nameOnDisk(diagnostic.file)).replace(/\\/g, '/');
      return formatDiagnostic({ ...diagnostic, file });
    })
    .join('\n\n');
}

/** Where the first error starts. Throws on an empty list: a build error has at least one error. */
export function firstLocation(errors: readonly AnalysisError[]): BuildLocation {
  const [first] = errors;
  if (first === undefined) throw new Error('A build error needs at least one analysis error.');
  return { file: first.origin.file, line: first.line + 1, column: first.character };
}

/** The error of a transform that found these analysis errors in the module `id`. */
export function buildErrorOf(errors: readonly AnalysisError[], root: string, id: string, name?: string): NeoBuildError {
  const error = new Error(formatBuildErrors(errors, root)) as NeoBuildError;
  if (name !== undefined) error.name = name;
  error.file = id;
  error.id = id;
  error.analysisErrors = [...errors];
  error.loc = firstLocation(errors);
  error.hideStack = true;
  // The frames of the plugin say nothing to the person who reads the build output: the message is the whole report.
  error.stack = `${error.name}: ${error.message}`;
  return error;
}

/** A failure that carries analysis errors: the only ones the bundlers get as blocks. */
export function isNeoBuildError(value: unknown): value is NeoBuildError {
  return value instanceof Error
    && 'analysisErrors' in value
    && Array.isArray(value.analysisErrors)
    && value.analysisErrors.length > 0
    && 'loc' in value;
}
