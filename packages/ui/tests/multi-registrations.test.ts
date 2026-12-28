import type { DependencyGraph, DependencyNode } from '@djodjonx/neosyringe-core/analyzer';
import { describe, expect, it } from 'vitest';
import { buildProjectHtml } from '../src/html';
import { graphToMermaid } from '../src/mermaid';
import { serializeGraph } from '../src/serialize';

const HANDLER = 'Handler_773510c8';

interface Fields {
  deps?: string[];
  optional?: string[];
  type?: DependencyNode['service']['type'];
  lifecycle?: 'singleton' | 'transient';
  /** The implementation class, as the analyzer names it. */
  provider?: { name: string; declaredName?: string };
}

function registration(tokenId: string, fields: Fields = {}): DependencyNode {
  return {
    service: {
      tokenId,
      lifecycle: fields.lifecycle ?? 'singleton',
      type: fields.type ?? 'explicit',
      ...(fields.provider ? { implementationClass: { id: `src/a.ts#${fields.provider.name}`, ...fields.provider } } : {}),
    },
    dependencies: fields.deps ?? [],
    ...(fields.optional ? { optionalDependencies: new Set(fields.optional) } : {}),
  };
}

function graphOf(single: DependencyNode[], multi: DependencyNode[][]): DependencyGraph {
  return {
    containerId: 'App',
    roots: [],
    nodes: new Map(single.map((node) => [node.service.tokenId, node])),
    multiNodes: new Map(multi.map((list) => [list[0]!.service.tokenId, list])),
  };
}

/** `Dep`, two providers of a list (the second needs `Dep`) and a factory that reads the list. */
function app(): DependencyGraph {
  return graphOf(
    [registration('Dep'), registration('Bus', { type: 'factory', deps: [HANDLER] })],
    [[
      registration(HANDLER, { provider: { name: 'FetchHandler' } }),
      registration(HANDLER, { provider: { name: 'LogHandler' }, deps: ['Dep'] }),
    ]],
  );
}

interface PageContainer {
  nodes: Array<{ id: string; label: string; type: string; isParent: boolean }>;
  edges: Array<{ source: string; target: string; optional: boolean }>;
  stats: Record<string, number>;
}

/** The containers the data tag of the page holds. */
function containers(graph: DependencyGraph): PageContainer[] {
  const html = buildProjectHtml([{ projectName: 'App', graphs: [serializeGraph(graph)] }], 'n', undefined, 'webview.js', 'cytoscape.js');
  const data = html.match(/id="neosyringe-data">([\s\S]*?)<\/script>/)?.[1] ?? '[]';
  return (JSON.parse(data) as Array<{ containers: PageContainer[] }>)[0]?.containers ?? [];
}

function page(graph: DependencyGraph): PageContainer {
  const [container] = containers(graph);
  expect(container, 'the container is in the page').toBeDefined();
  return container!;
}

const edgesOf = (container: PageContainer) =>
  container.edges.map((edge) => `${edge.source} -> ${edge.target}${edge.optional ? ' (optional)' : ''}`).sort();

describe('the graph page draws multi registrations', () => {
  it('the page has one box per multi registration with a stable id', () => {
    const ids = page(app()).nodes.map((node) => node.id).sort();
    expect(ids).toEqual(['Bus', 'Dep', `${HANDLER}#1`, `${HANDLER}#2`]);
    expect(page(app()).nodes.map((node) => node.id).sort()).toEqual(ids);
  });

  it('every reader of a list has an edge to each registration', () => {
    const graph = graphOf(
      [
        registration('Dep'),
        registration('Bus', { type: 'factory', deps: [HANDLER] }),
        registration('Relay', { deps: [HANDLER, HANDLER], optional: [HANDLER] }),
      ],
      [
        [registration(HANDLER), registration(HANDLER, { deps: ['Dep'], optional: ['Dep'] })],
        [registration('Step', { deps: [HANDLER] })],
      ],
    );
    expect(edgesOf(page(graph))).toEqual([
      `Bus -> ${HANDLER}#1`,
      `Bus -> ${HANDLER}#2`,
      `${HANDLER}#2 -> Dep (optional)`,
      `Relay -> ${HANDLER}#1 (optional)`,
      `Relay -> ${HANDLER}#2 (optional)`,
      `Step#1 -> ${HANDLER}#1`,
      `Step#1 -> ${HANDLER}#2`,
    ].sort());
  });

  it('two boxes of one token are told apart by provider name or rank', () => {
    const graph = graphOf([], [
      [
        registration(HANDLER, { provider: { name: 'FetchHandler' } }),
        registration(HANDLER, { provider: { name: 'LogHandler' } }),
      ],
      [registration('Hook', { type: 'value' }), registration('Hook', { type: 'factory' })],
      [
        registration('Step', { provider: { name: 'Same' } }),
        registration('Step', { provider: { name: 'Same' } }),
        registration('Step', { provider: { name: 'Other' } }),
      ],
      [registration('Plugin', { provider: { name: 'default' } })],
    ]);
    expect(page(graph).nodes.map((node) => node.label)).toEqual([
      'Handler (FetchHandler)',
      'Handler (LogHandler)',
      'Hook #1',
      'Hook #2',
      'Step #1',
      'Step #2',
      'Step (Other)',
      'Plugin #1',
    ]);
  });

  it('serializeGraph names the provider class of a multi registration', () => {
    const graph = graphOf([], [[
      registration(HANDLER, { provider: { name: 'FetchHandler' } }),
      registration(HANDLER, { provider: { name: 'default', declaredName: 'LogHandler' } }),
      registration(HANDLER, { provider: { name: 'default' } }),
      registration(HANDLER, { type: 'factory', provider: { name: 'Built' } }),
      registration(HANDLER, { type: 'value', provider: { name: 'Held' } }),
    ]]);
    expect(serializeGraph(graph).multiNodes?.map((node) => ('providerName' in node ? node.providerName : undefined))).toEqual([
      'FetchHandler',
      'LogHandler',
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('the counters count each multi registration', () => {
    const graph = graphOf(
      [registration('Dep'), registration('Bus', { type: 'factory' })],
      [[
        registration(HANDLER),
        registration(HANDLER, { type: 'factory', lifecycle: 'transient' }),
        registration(HANDLER, { type: 'value' }),
      ]],
    );
    expect(page(graph).stats).toEqual({ total: 5, singleton: 4, transient: 1, factory: 2, value: 1, parent: 0 });
  });

  it('a container with only multi registrations is in the page', () => {
    const found = containers(graphOf([], [[registration(HANDLER), registration(HANDLER)]]));
    expect(found.map((container) => container.nodes.map((node) => node.id))).toEqual([[`${HANDLER}#1`, `${HANDLER}#2`]]);
  });

  it('a list read in a container with no parent draws no parent box', () => {
    const container = page(app());
    expect(container.nodes.filter((node) => node.isParent)).toEqual([]);
    expect(container.stats.parent).toBe(0);
  });

  it('a dependency of a multi registration nobody provides is missing or absent', () => {
    const graph = graphOf(
      [registration('Dep')],
      [[registration(HANDLER, { deps: ['Audit', 'Trace'], optional: ['Trace'] })]],
    );
    const container = page(graph);
    const outside = container.nodes.filter((node) => node.id === 'Audit' || node.id === 'Trace');
    expect(outside.map((node) => [node.id, node.type, node.isParent])).toEqual([
      ['Audit', 'missing', false],
      ['Trace', 'absent', false],
    ]);
    expect(container.stats.missing).toBe(1);
  });
});

describe('Mermaid draws multi registrations', () => {
  it('Mermaid draws each multi registration and its edges', () => {
    const graph = graphOf(
      [
        registration('Dep'),
        // The id of the first box of `Handler_773510c8` once `#` is replaced.
        registration(`${HANDLER}_1`),
        registration('Bus', { type: 'factory', deps: [HANDLER] }),
      ],
      [[
        registration(HANDLER, { provider: { name: 'FetchHandler' }, deps: ['Audit_a1b2c3d4'] }),
        registration(HANDLER, { provider: { name: 'LogHandler' }, lifecycle: 'transient', deps: ['Dep'], optional: ['Dep'] }),
      ]],
    );
    const text = graphToMermaid(serializeGraph(graph));
    const boxes = [...text.matchAll(/^ {2}(\w+)\["(.*)"\](?::::(\w+))?$/gm)].map((match) => ({
      id: match[1]!,
      drawn: `${match[2]!}${match[3] ? ` :${match[3]}` : ''}`,
    }));
    const drawn = new Map(boxes.map((box) => [box.id, box.drawn]));
    expect(drawn.size, 'every box has an id of its own').toBe(boxes.length);
    expect(boxes.map((box) => box.drawn).sort()).toEqual([
      'Audit',
      'Bus\\n[singleton] :factory',
      'Dep\\n[singleton] :singleton',
      'Handler (FetchHandler)\\n[singleton] :singleton',
      'Handler (LogHandler)\\n[transient] :transient',
      `${HANDLER}_1\\n[singleton] :singleton`,
    ].sort());
    const name = (id: string) => drawn.get(id)?.split('\\n')[0] ?? id;
    const arrows = [...text.matchAll(/^ {2}(\w+) (-->|-\.->) (\w+)$/gm)].map((match) => `${name(match[1]!)} ${match[2]!} ${name(match[3]!)}`);
    expect(arrows.sort()).toEqual([
      'Bus --> Handler (FetchHandler)',
      'Bus --> Handler (LogHandler)',
      'Handler (FetchHandler) --> Audit',
      'Handler (LogHandler) -.-> Dep',
    ]);
  });
});
