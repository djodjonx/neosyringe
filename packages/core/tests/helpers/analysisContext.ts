import type { AnalysisContext } from '../../src/model/analysisContext';
import type { ValidationMode } from '../../src/model/graph';

/**
 * The context of a test that has no project of its own: the process directory is the root, as it always was for a test
 * that set none. A test that names a root passes it.
 */
export function analysisContext(options: { root?: string; validation?: ValidationMode } = {}): AnalysisContext {
  return { root: options.root ?? process.cwd(), validation: options.validation ?? 'strict' };
}
