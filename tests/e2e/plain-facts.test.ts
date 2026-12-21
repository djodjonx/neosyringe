import { describe, expect, it } from 'vitest';
import { Analyzer } from '../../packages/core/src/analyzer/index';
import { comparePlainFacts } from '../../packages/core/tests/helpers/plainFacts';
import { goldenCases } from './helpers/golden-corpus';
import { skipOnNative } from './helpers/native-skip';
import { plainFactsOfCase } from './helpers/plain-facts';
import { openSingleFile } from './helpers/program-view';

const SLOW = 900_000;

// #315: every fact the generator derives from a compiler object is also stored as plain data in the graph. This test
// walks the graphs and the errors of every source of the golden corpus and compares each plain value with the value
// derived from the compiler object, with the generator's own rules (see the helper for the `file:line` of each).

describe('plain facts of the graph model', () => {
  // comparePlainFacts derives each value from the classic compiler object (`declaration.getSourceFile()`, symbol flags): a native view holds none.
  it.skipIf(skipOnNative('the facts are derived from classic compiler objects, which the 7.1 binding does not hand out'))('plain equals derived on every source of the golden corpus', () => {
    const differences: unknown[] = [];
    let compared = 0;
    let cases = 0;
    for (const golden of goldenCases()) {
      const result = plainFactsOfCase(golden);
      cases += 1;
      compared += result.compared;
      differences.push(...result.differences);
    }
    expect(cases).toBeGreaterThan(50);
    expect({ count: differences.length, first: differences.slice(0, 3) }).toEqual({ count: 0, first: [] });
    // A walk that finds nothing would also have zero differences.
    expect(compared).toBeGreaterThan(1000);

    // One source with zero registrations: nothing to compare, and no throw.
    const analyzer = new Analyzer(openSingleFile('empty.ts', 'export const nothing = 1;\n'), { root: process.cwd(), validation: 'strict' });
    expect(analyzer.extractAll()).toEqual([]);
    const merged = analyzer.extract();
    expect(merged.nodes.size).toBe(0);
    expect(comparePlainFacts(process.cwd(), [merged], analyzer.extractAllErrors(), analyzer.compilerTable()).differences).toEqual([]);
  }, SLOW);
});
