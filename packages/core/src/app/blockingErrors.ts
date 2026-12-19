import { stableSeverityOf } from '../analyzer/errors/stableDiagnostic';
import type { AnalysisError } from '../analyzer/types';

/** A resolve / resolveAll / resolveMany call the checker refuses. These are reported once every file is known, not per file. */
export function isResolutionUsageError(error: AnalysisError): boolean {
  if (error.severity === 'warning') return false;
  if (error.code === 'NEO_ROOT_NOT_EXPORTED') return true;
  if (error.code === 'NEO_UNKNOWN_CONTAINER') return true;
  // A multi-only constructor parameter is a registration error: it stops the transform like a constructor miss.
  if (error.code === 'NEO_MULTI_REQUIRES_RESOLVE_ALL') return error.context?.reason !== 'multi-only-parameter';
  // A token the build cannot follow, read by a resolve call: it names the container, a registration read does not.
  // Every other NEO_TOKEN_UNSUPPORTED reason is a registration error and stops the transform of its file.
  if (error.code === 'NEO_TOKEN_UNSUPPORTED') {
    return error.context?.reason === 'interface-token-unfollowed' && error.containerId !== undefined;
  }
  // Constructor misses share NEO_MISSING_PROVIDER and do not name a container.
  return error.code === 'NEO_MISSING_PROVIDER' && error.containerId !== undefined;
}

/** The errors that stop a transform. Warnings and resolve-call checks do not. */
export function blockingErrors(errors: readonly AnalysisError[]): AnalysisError[] {
  return errors.filter((error) => stableSeverityOf(error) === 'error' && !isResolutionUsageError(error));
}
