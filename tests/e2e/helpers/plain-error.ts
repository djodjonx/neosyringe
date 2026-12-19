import type { AnalysisError, SourceOrigin } from '../../../packages/core/src/analyzer/index';

/** What an analysis error says of its position, read as plain data. */
export interface Located {
  origin: SourceOrigin;
  line: number;
  character: number;
}

/** The position of an error. Throws when the error holds none: a test must not read a position that is not there. */
export function located(error: AnalysisError): Located {
  const { origin, line, character } = error;
  if (origin === undefined || line === undefined || character === undefined) {
    throw new Error(`the ${error.code ?? error.type} error holds no plain position`);
  }
  return { origin, line, character };
}

/** True when the error still holds a compiler object. */
export function holdsCompilerObject(error: AnalysisError): boolean {
  return 'node' in error || 'sourceFile' in error;
}
