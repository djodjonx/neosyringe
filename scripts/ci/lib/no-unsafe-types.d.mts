export function assertNoUnsafeTypes(
  ts: typeof import('typescript'),
  source: string,
  filename: string,
): void;

export function candidateSources(root: string): string[];
