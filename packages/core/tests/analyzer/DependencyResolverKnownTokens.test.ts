import { afterEach, describe, expect, it, vi } from 'vitest';
import { Analyzer } from '../../src/analyzer/index';
import { DependencyResolver } from '../../src/analyzer/resolvers/DependencyResolver';
import type { DependencyNode, LocatedGraph } from '../../src/analyzer/types';
import { analysisContext } from '../helpers/analysisContext';
import { createVirtualProgram } from '../helpers/createVirtualProgram';

afterEach(() => vi.restoreAllMocks());

/** A map that counts each read of its keys, whatever the way they are asked. `values()` reads no key. */
class KeyCountingMap<K, V> extends Map<K, V> {
  reads = 0;
  override keys(): MapIterator<K> {
    this.reads += 1;
    return super.keys();
  }
  override entries(): MapIterator<[K, V]> {
    this.reads += 1;
    return super.entries();
  }
  override [Symbol.iterator](): MapIterator<[K, V]> {
    this.reads += 1;
    return super[Symbol.iterator]();
  }
  override forEach(callback: (value: V, key: K, map: Map<K, V>) => void, thisArg?: unknown): void {
    this.reads += 1;
    super.forEach(callback, thisArg);
  }
}

/**
 * A parent that provides `Shared`, and a child of `count` registrations: `Maybe`, then `S0`, which takes a token of the parent,
 * an optional registration and an optional class nobody registers, then `S1 ..`, each taking the one before it.
 */
function config(count: number): string {
  const chain = Array.from({ length: count - 2 }, (_, index) => `export class S${index + 1} { constructor(readonly prev: S${index}) {} }`);
  const tokens = ['Maybe', ...Array.from({ length: count - 1 }, (_, index) => `S${index}`)].map((name) => `{ token: ${name} }`);
  return [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class Shared {}',
    'export class Maybe {}',
    'export class Missing {}',
    'export class S0 { constructor(readonly shared: Shared, readonly maybe?: Maybe, readonly missing?: Missing) {} }',
    ...chain,
    'export const parent = defineBuilderConfig({ injections: [{ token: Shared }] });',
    `export const child = defineBuilderConfig({ useContainer: parent, injections: [${tokens.join(', ')}] });`,
    '',
  ].join('\n');
}

/** The class name an id starts with: the hash after the last `_` is not what this file pins. */
const nameOf = (tokenId: string): string => tokenId.slice(0, tokenId.lastIndexOf('_'));

interface Resolved {
  /** The key reads of each `resolveAll` call, and the registrations of its graph. */
  readonly calls: { nodes: number; reads: number }[];
  /** The edges of each node, as `resolveAll` wrote them. */
  readonly edges: Record<string, string[]>;
  /** The edges a lone `resolve` of the same node writes. */
  readonly lone: Record<string, string[]>;
  readonly optional: Record<string, string[]>;
}

function resolveProject(count: number): Resolved {
  const resolved: Resolved = { calls: [], edges: {}, lone: {}, optional: {} };
  const original = DependencyResolver.prototype.resolveAll;
  vi.spyOn(DependencyResolver.prototype, 'resolveAll').mockImplementation(function (this: DependencyResolver, graph: LocatedGraph) {
    const plain = graph.nodes;
    const counting = new KeyCountingMap<string, DependencyNode>();
    for (const [tokenId, node] of plain) counting.set(tokenId, node);
    graph.nodes = counting;
    original.call(this, graph);
    resolved.calls.push({ nodes: plain.size, reads: counting.reads });
    for (const [tokenId, node] of plain) {
      const alone: DependencyNode = { service: node.service, dependencies: [] };
      this.resolve(alone, graph);
      resolved.edges[nameOf(tokenId)] = node.dependencies.map(nameOf);
      resolved.lone[nameOf(tokenId)] = alone.dependencies.map(nameOf);
      resolved.optional[nameOf(tokenId)] = [...(node.optionalDependencies ?? [])].map(nameOf);
    }
    graph.nodes = plain;
  });
  const program = createVirtualProgram('known-tokens.ts', config(count));
  new Analyzer(program, analysisContext()).extractAll();
  vi.restoreAllMocks();
  return resolved;
}

describe('known token ids of a graph', () => {
  it('one key read per graph', () => {
    for (const count of [2, 50]) {
      const resolved = resolveProject(count);
      expect(resolved.calls.map((call) => call.nodes)).toContain(count);
      expect(resolved.calls, `${count} registrations`).toEqual(resolved.calls.map((call) => ({ ...call, reads: 1 })));
      expect(resolved.edges['S0']).toEqual(['Shared', 'Maybe', 'Missing']);
      expect(resolved.optional['S0']).toEqual(['Maybe', 'Missing']);
      expect(resolved.edges[`S${count - 2}`]).toEqual(count === 2 ? ['Shared', 'Maybe', 'Missing'] : [`S${count - 3}`]);
      expect(resolved.lone).toEqual(resolved.edges);
    }
  });
});
