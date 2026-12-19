import { describe, expect, it } from 'vitest';
import { GraphValidator } from '../../src/generator';
import type { DependencyGraph, DependencyNode, ServiceDefinition, SourceOrigin } from '../../src/model/graph';

// A validation error holds the position of its registration as plain data: `origin` is `registrationOrigin` of the
// service the error sits on (`tokenPropertyOrigin` for a multi-only parameter), and the key is absent when the service has
// none. The graphs are written by hand: no TypeScript program, no node.

const FILE = '/project/src/container.ts';

function at(start: number): SourceOrigin {
  return { file: FILE, start, length: 20 };
}

function nodeOf(tokenId: string, dependencies: string[], extra: Partial<ServiceDefinition> = {}): DependencyNode {
  return {
    service: { tokenId, type: 'autowire', lifecycle: 'singleton', ...extra } as ServiceDefinition,
    dependencies,
  };
}

function graphOf(nodes: DependencyNode[], extra: Partial<DependencyGraph> = {}): DependencyGraph {
  return { containerId: 'C', nodes: new Map(nodes.map((node) => [node.service.tokenId, node])), roots: [], ...extra };
}

/** What the errors say about their position, or the refusal when the validator cannot read the graph. */
function positionsOf(graph: DependencyGraph): unknown {
  try {
    return new GraphValidator().validateAll(graph).errors.map((error) => ({
      type: error.type,
      origin: 'origin' in error ? error.origin : undefined,
      position: Object.keys(error).filter((key) => key === 'origin' || key === 'node' || key === 'sourceFile'),
    }));
  } catch (error) {
    return { refused: error instanceof Error ? error.message : String(error) };
  }
}

describe('validator errors of a plain graph', () => {
  it('validator errors carry the registration origin', () => {
    const duplicate = graphOf([nodeOf('A', [], { registrationOrigin: at(10) })], { parentProvidedTokens: new Set(['A']) });
    expect(positionsOf(duplicate)).toEqual([{ type: 'duplicate', origin: at(10), position: ['origin'] }]);

    const missing = graphOf([nodeOf('A', ['B'], { registrationOrigin: at(30) })]);
    expect(positionsOf(missing)).toEqual([{ type: 'missing', origin: at(30), position: ['origin'] }]);

    const missingInMulti = graphOf([], { multiNodes: new Map([['M', [nodeOf('M', ['B'], { registrationOrigin: at(50) })]]]) });
    expect(positionsOf(missingInMulti)).toEqual([{ type: 'missing', origin: at(50), position: ['origin'] }]);

    // The error of a cycle sits on the back-edge source: the last registration before the start repeats.
    const cycle = graphOf([nodeOf('A', ['B'], { registrationOrigin: at(70) }), nodeOf('B', ['A'], { registrationOrigin: at(90) })]);
    expect(positionsOf(cycle)).toEqual([{ type: 'cycle', origin: at(90), position: ['origin'] }]);

    // A multi-only parameter sits on the token property, else on the registration.
    const consumer = (extra: Partial<ServiceDefinition>): DependencyNode => nodeOf('Consumer', ['M'], {
      dependencyEdges: [{ tokenId: 'M', paramIndex: 0, paramName: 'plugins', optional: false, multi: false, origin: 'declared' }],
      ...extra,
    });
    const multi = new Map([['M', [nodeOf('M', [], { registrationOrigin: at(200) })]]]);

    const withProperty = graphOf([consumer({ registrationOrigin: at(110), tokenPropertyOrigin: at(112) })], { multiNodes: multi });
    expect(positionsOf(withProperty)).toEqual([{ type: 'unsupported', origin: at(112), position: ['origin'] }]);

    const withoutProperty = graphOf([consumer({ registrationOrigin: at(110) })], { multiNodes: multi });
    expect(positionsOf(withoutProperty)).toEqual([{ type: 'unsupported', origin: at(110), position: ['origin'] }]);

    // A service with no registration origin gives an error with no `origin` key, and none of `node` and `sourceFile`.
    const unplaced = graphOf([nodeOf('A', [])], { parentProvidedTokens: new Set(['A']) });
    expect(positionsOf(unplaced)).toEqual([{ type: 'duplicate', origin: undefined, position: [] }]);
    const unplacedCycle = graphOf([nodeOf('A', ['B']), nodeOf('B', ['A'])]);
    expect(positionsOf(unplacedCycle)).toEqual([{ type: 'cycle', origin: undefined, position: [] }]);
  });
});
