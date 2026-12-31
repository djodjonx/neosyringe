import type * as ts from 'typescript';
import {
  chainLineOf,
  fixLineOf,
  stableCodeOf,
  stableSeverityOf,
  toActionableDiagnostic,
} from '../../app/diagnosticParts';
import type { AnalysisError, AnalysisErrorType } from '../../model/graph';

const NeoSyringeErrorCode = {
  Unsupported: 9994,
  Missing: 9995,
  Cycle: 9996,
  TypeMismatch: 9997,
  Duplicate: 9998,
  Unknown: 9999,
} as const;

const ERROR_CODE_MAP: Record<AnalysisErrorType, number> = {
  missing: NeoSyringeErrorCode.Missing,
  cycle: NeoSyringeErrorCode.Cycle,
  'type-mismatch': NeoSyringeErrorCode.TypeMismatch,
  duplicate: NeoSyringeErrorCode.Duplicate,
  unsupported: NeoSyringeErrorCode.Unsupported,
};

function getErrorCode(type: AnalysisErrorType | string): number {
  return ERROR_CODE_MAP[type as AnalysisErrorType] ?? NeoSyringeErrorCode.Unknown;
}

/** Prefixes the stable NEO_ code unless the message already starts with it. */
function withStableCode(error: AnalysisError): string {
  const code = stableCodeOf(error);
  if (code === undefined || error.message.startsWith(code)) return error.message;
  return `${code}: ${error.message}`;
}

/** What the place in the other file is. */
function hereLineOf(error: AnalysisError): string {
  if (error.type === 'duplicate') return 'The duplicate registration is here.';
  if (error.code === 'NEO_DISPOSABLE_TRANSIENT_CAPTURED') return 'The singleton is registered here.';
  return error.type === 'cycle' ? 'The cycle closes here.' : 'The import is here.';
}

/**
 * Converts an analysis error into a TypeScript diagnostic.
 * `ts.Diagnostic.code` is a number, so it keeps the 9994-9999 family.
 * The stable NEO_ code travels in the message. Severity is never changed.
 * The dependency chain and the fix of the shared `ActionableDiagnostic` are the related information of the diagnostic,
 * as the same two lines the CLI prints.
 * `imported` is the file of an import that names no module, or of a registration of a partial that a duplicate, a cycle or a
 * captured transient sits on, when the diagnostic is asked for another file: the diagnostic is then drawn on `neededBy` (the
 * registration that needs the import, or the element of `extends` that brings the other one), and that place is its first
 * related information.
 */
export function toTsDiagnostic(
  ts: typeof import('typescript'),
  error: AnalysisError,
  sourceFile: ts.SourceFile,
  imported?: ts.SourceFile,
): ts.Diagnostic {
  const { start, length } = (imported === undefined ? undefined : error.neededBy) ?? error.origin;
  const code = getErrorCode(error.type);
  const actionable = toActionableDiagnostic(error);
  const lines = [chainLineOf(actionable), fixLineOf(actionable)].flatMap((line) => (
    line === undefined ? [] : [{ file: sourceFile, start, length, messageText: line }]
  ));
  const importLine = imported === undefined
    ? []
    : [{
      file: imported,
      start: error.origin.start,
      length: error.origin.length,
      messageText: hereLineOf(error),
    }];
  const relatedInformation = [...importLine, ...lines].map((line) => ({ ...line, category: ts.DiagnosticCategory.Message, code }));
  return {
    file: sourceFile,
    start,
    length,
    messageText: `[NeoSyringe] ${withStableCode(error)}`,
    category: stableSeverityOf(error) === 'warning' ? ts.DiagnosticCategory.Warning : ts.DiagnosticCategory.Error,
    code,
    ...(relatedInformation.length > 0 ? { relatedInformation } : {}),
  };
}
