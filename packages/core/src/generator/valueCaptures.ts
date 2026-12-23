import type { DependencyGraph } from '../model/graph';
import { concat, fragment, type Fragment, type UserCopy } from './fragments';
import { isUnreachable, visitServices } from './graphReading';
import type { GetProviderTypes } from './providerTypes';

/** The hoisted useValue constants: the type each is declared under, its `const` line, and the read of a pruned one. */

/** The types a hoisted useValue constant is declared under, keyed by its capture. */
export function hoistedTypes(sourceGraph: DependencyGraph, providerTypes: GetProviderTypes): Map<string, string> {
  // A hoisted useValue constant carries the type its registration is declared under: the user's own
  // `Injection` typed the expression with it, and a bare `const` would widen its literals. Resolved here,
  // before the import lines are written, because naming a type may add an `import type`.
  const hoistTypes = new Map<string, string>();
  visitServices(sourceGraph, (node) => {
    const capture = node.service.valueCapture;
    if (!capture || node.service.valueCaptureRead) return;
    // A pruned value is evaluated once for its effect (ADR006): nothing reads it, so its type is not named, and no `import type` is written for it.
    if (isUnreachable(sourceGraph, node)) return;
    const type = providerTypes(node).creator;
    if (type !== undefined) hoistTypes.set(capture, type);
  });
  return hoistTypes;
}

/**
 * Direct useValue consts. Partial captures are property reads and stay at `new`. A const the registration's
 * declared type is known for is annotated with it, so the expression keeps the contextual type it had in the
 * user's file (`{ kind: 'a' }` stays assignable to `{ kind: 'a' | 'b' }`).
 */
export function captureHoists(graph: DependencyGraph, copy: UserCopy, types: ReadonlyMap<string, string>): Fragment[] {
  const lines: Fragment[] = [];
  visitServices(graph, (node) => {
    const name = node.service.valueCapture;
    const expr = node.service.valueSource;
    if (!name || !expr || node.service.valueCaptureRead) return;
    const type = types.get(name);
    const annotation = type === undefined ? '' : `: ${type}`;
    lines.push(fragment`const ${name}${annotation} = ${concat(copy(expr, node.service.valueOrigin, node.service.valueRewrites))};`);
  });
  return lines;
}

export function residualValueReads(graph: DependencyGraph): string[] {
  const lines: string[] = [];
  visitServices(graph, (node) => {
    if (!isUnreachable(graph, node)) return;
    const capture = node.service.valueCapture;
    if (!capture || !node.service.valueCaptureRead) return;
    lines.push(`void ${capture};`);
  });
  return lines;
}
