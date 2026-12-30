import { stableSeverityOf } from '../analyzer/errors/stableDiagnostic';
import type { AnalysisError } from '../analyzer/types';

/** The causes of `NEO_MULTI_REQUIRES_RESOLVE_ALL` that sit at a registration, not at a call. */
const REGISTRATION_REASONS = new Set<string>(['multi-only-parameter', 'single-dependency', 'single-root-dependency', 'single-only-dependency']);

/** The causes of `NEO_TOKEN_UNSUPPORTED` a resolve or override call can have, past a registration. */
const CALL_TOKEN_REASONS = new Set<string>(['interface-token-unfollowed', 'undeclared-name', 'type-only-class', 'type-only-name']);

/** A resolve / resolveAll / resolveMany call the checker refuses. These are reported once every file is known, not per file. */
export function isResolutionUsageError(error: AnalysisError): boolean {
  if (error.severity === 'warning') return false;
  if (error.code === 'NEO_ROOT_NOT_EXPORTED') return true;
  if (error.code === 'NEO_UNKNOWN_CONTAINER') return true;
  // A multi-only constructor parameter, or a factory that takes `{ all }` of a single token, is a registration error.
  if (error.code === 'NEO_MULTI_REQUIRES_RESOLVE_ALL') return !REGISTRATION_REASONS.has(error.context?.reason ?? '');
  // A token the build cannot follow, or a name with no value, read by a call: it names the container, a registration read does
  // not. Every other NEO_TOKEN_UNSUPPORTED is a registration error and stops the transform of its file.
  if (error.code === 'NEO_TOKEN_UNSUPPORTED') {
    return CALL_TOKEN_REASONS.has(error.context?.reason ?? '') && error.containerId !== undefined;
  }
  // Constructor misses share NEO_MISSING_PROVIDER and do not name a container.
  return error.code === 'NEO_MISSING_PROVIDER' && error.containerId !== undefined;
}

/** The errors that stop a transform. Warnings and resolve-call checks do not. */
export function blockingErrors(errors: readonly AnalysisError[]): AnalysisError[] {
  return errors.filter((error) => stableSeverityOf(error) === 'error' && !isResolutionUsageError(error));
}
