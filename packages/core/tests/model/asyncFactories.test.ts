import { describe, expect, it } from 'vitest';
import { hasAsyncFactories } from '../../src/model/asyncFactories';
import type { DependencyGraph, DependencyNode } from '../../src/model/graph';

// The one rule of the generator and of the analyzer: an async factory anywhere in the graph makes the container async.

const node = (tokenId: string, isAsync: boolean): DependencyNode => ({
  service: { tokenId, type: 'factory', lifecycle: 'singleton', ...(isAsync ? { isAsync } : {}) },
  dependencies: [],
});

function graphOf(single: readonly DependencyNode[], multi?: readonly DependencyNode[]): DependencyGraph {
  return {
    containerId: 'c',
    nodes: new Map(single.map((entry) => [entry.service.tokenId, entry])),
    roots: [],
    ...(multi ? { multiNodes: new Map([['Many', [...multi]]]) } : {}),
  };
}

describe('hasAsyncFactories', () => {
  it('an empty graph has none, with or without an empty multi map', () => {
    expect(hasAsyncFactories(graphOf([]))).toBe(false);
    expect(hasAsyncFactories(graphOf([], []))).toBe(false);
  });

  it('sync factories only, single and multi, are none', () => {
    expect(hasAsyncFactories(graphOf([node('A', false)], [node('Many', false)]))).toBe(false);
  });

  it('one async factory among the single registrations counts, without a multi map', () => {
    expect(hasAsyncFactories(graphOf([node('A', false), node('B', true)]))).toBe(true);
  });

  it('one async contribution of a multi token counts, with no async single registration', () => {
    expect(hasAsyncFactories(graphOf([node('A', false)], [node('Many', false), node('Many', true)]))).toBe(true);
  });
});
