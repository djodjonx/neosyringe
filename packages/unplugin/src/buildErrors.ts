import type { AnalysisError } from '@djodjonx/neosyringe-core/analyzer';

/** The text of the build errors: the messages, one per line. */
export function formatBuildErrors(errors: readonly AnalysisError[], _root: string): string {
  return errors.map((error) => error.message).join('\n');
}
