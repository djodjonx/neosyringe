import { Analyzer, type DependencyGraph } from '../../../packages/core/src/analyzer/index';
import { comparePlainFacts, emptyComparison, type Comparison } from '../../../packages/core/tests/helpers/plainFacts';
import { GOLDEN_ROOT, type GoldenCase } from './golden-corpus';
import { closeView } from './program-view';
import { viewOf } from './golden-outputs';

/** The one case analysed in `compatible` mode, as `golden-outputs.ts` does. */
function validationOf(golden: GoldenCase): 'strict' | 'compatible' {
  return golden.name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict';
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    // A case the analyzer refuses has no graph to compare: its errors are still compared.
    return undefined;
  }
}

/**
 * Compares the plain facts of every graph and error of one corpus case (the graph of each container, the merged
 * graph, and the diagnostics of every file) with the value derived from the compiler object.
 */
export function plainFactsOfCase(golden: GoldenCase): Comparison {
  const view = viewOf(golden);
  try {
    const analyzer = new Analyzer(view, { root: GOLDEN_ROOT, validation: validationOf(golden) });
    const graphs: DependencyGraph[] = attempt(() => analyzer.extractAll()) ?? [];
    const merged = attempt(() => analyzer.extract());
    const errors = attempt(() => analyzer.extractAllErrors()) ?? [];
    const total = emptyComparison();
    for (const part of [comparePlainFacts(GOLDEN_ROOT, graphs, errors, analyzer.compilerTable()), comparePlainFacts(GOLDEN_ROOT, merged ? [merged] : [], [], analyzer.compilerTable())]) {
      total.compared += part.compared;
      total.differences.push(...part.differences.map((difference) => ({ ...difference, where: `${golden.name}: ${difference.where}` })));
    }
    return total;
  } finally {
    closeView(view);
  }
}
