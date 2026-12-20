import { describe, expect, it } from 'vitest';
import { firstDifference } from './golden';

describe('firstDifference of the golden graphs', () => {
  it('compares the entries of a Map and the values of a Set', () => {
    // `retention` is a Map, `expectedExternalTokens` and `optionalDependencies` are Sets: a graph holds them.
    const graph = (retention: [string, number][], external: string[]): unknown => ({
      retention: new Map(retention),
      expectedExternalTokens: new Set(external),
    });
    expect(firstDifference(graph([['a', 1]], ['x']), graph([['a', 2]], ['x']))).toBe('$.retention.a');
    expect(firstDifference(graph([['a', 1]], ['x']), graph([['b', 1]], ['x']))).toBe('$.retention.a');
    expect(firstDifference(graph([['a', 1]], ['x']), graph([['a', 1]], ['y']))).toBe('$.expectedExternalTokens.x');
    expect(firstDifference(graph([['a', 1]], ['x']), graph([['a', 1]], ['x', 'y']))).toBe('$.expectedExternalTokens.y');
    expect(firstDifference(new Map([['a', 1]]), { a: 1 })).toBe('$');
  });

  it('is equal for the same entries in another order, and for nested values that are equal', () => {
    const left = new Map<string, unknown>([['a', { b: new Set(['x', 'y']) }], ['c', 1]]);
    const right = new Map<string, unknown>([['c', 1], ['a', { b: new Set(['y', 'x']) }]]);
    expect(firstDifference(left, right)).toBeUndefined();
    expect(firstDifference([new Set<string>()], [new Set<string>()])).toBeUndefined();
  });
});
