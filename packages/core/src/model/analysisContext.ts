import type { ValidationMode } from './graph';

/**
 * What an analysis is given by its caller: the root its project-relative ids are measured from, and how strict its
 * diagnostics are. It is an argument of every entry of the analysis and travels as a value. Nothing is read from a
 * global, so two analyses of two projects can run in one process, one inside the other.
 */
export interface AnalysisContext {
  /** The project root (the tsconfig directory). Token and container ids carry the origin of a file relative to it. */
  readonly root: string;
  readonly validation: ValidationMode;
}

/** Refuses a missing context and an empty root. Every public entry of the analysis calls it first. */
export function assertAnalysisContext(context: AnalysisContext | undefined): asserts context is AnalysisContext {
  if (context === undefined || context === null || typeof context.root !== 'string' || context.root === '') {
    throw new TypeError('AnalysisContext.root is required');
  }
}
