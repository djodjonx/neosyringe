import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import { buildProjectHtml, buildStandaloneHtml, buildWebviewScript } from '../src/html';
import type { SerializableGraph, SerializableNode } from '../src/types';

/** The browser bundle produced by the UI build. The page must embed this text, not the source entry. */
function bundledLibrary(): string {
  return readFileSync(new URL('../dist/graph-library.js', import.meta.url), 'utf8');
}

function scriptSrcDirective(html: string): string {
  return html.match(/script-src ([^;]*);/)?.[1] ?? '';
}

const node: SerializableNode = {
  tokenId: 'TestService',
  lifecycle: 'singleton',
  type: 'explicit',
  dependencies: [],
  optionalDependencies: [],
};

const graphWithNode: SerializableGraph = {
  containerId: 'App',
  containerName: 'AppContainer',
  nodes: [node],
  roots: ['TestService'],
};

describe('buildStandaloneHtml', () => {
  it('returns a full HTML document', () => {
    const html = buildStandaloneHtml([graphWithNode]);
    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('</html>');
  });

  it('standalone page loads no remote script', () => {
    const library = bundledLibrary();
    const second: SerializableGraph = { ...graphWithNode, containerId: 'Second', containerName: 'SecondContainer' };
    for (const graphs of [[], [graphWithNode, second]] as const) {
      const html = buildStandaloneHtml([...graphs]);
      expect(html).not.toMatch(/<script[^>]*\ssrc=/);
      expect(html.replace(library, '')).not.toMatch(/https?:\/\//);
    }
  });

  it('the page of one graph is the same at any time', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_700_000_001_234);
      // The nonce is random in the CLI page: one is given here.
      const page = () => buildProjectHtml([{ projectName: 'App', graphs: [graphWithNode] }], 'nonce', undefined, 'webview.js', 'cytoscape.js');
      const first = page();
      vi.setSystemTime(1_700_000_005_678);
      expect(page()).toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });

  it('two standalone pages are equal', () => {
    // No nonce is given: this is the call of `neosyringe --graph`.
    expect(buildStandaloneHtml([graphWithNode])).toBe(buildStandaloneHtml([graphWithNode]));
  });

  it('includes the container name as heading', () => {
    const html = buildStandaloneHtml([graphWithNode]);
    expect(html).toContain('AppContainer');
  });

  it('includes a graph container element', () => {
    const html = buildStandaloneHtml([graphWithNode]);
    expect(html).toContain('id="cy-inner"');
  });

  it('renders all graphs when multiple are passed', () => {
    const g2: SerializableGraph = { ...graphWithNode, containerId: 'Second', containerName: 'SecondContainer' };
    const html = buildStandaloneHtml([graphWithNode, g2]);
    expect(html).toContain('AppContainer');
    expect(html).toContain('SecondContainer');
  });

  it('falls back to containerId when containerName is absent', () => {
    const g: SerializableGraph = { containerId: 'RawId', nodes: [node], roots: [] };
    const html = buildStandaloneHtml([g]);
    expect(html).toContain('RawId');
  });

  it('excludes empty containers', () => {
    const empty: SerializableGraph = { containerId: 'Empty', containerName: 'ShouldBeHidden', nodes: [], roots: [] };
    const html = buildStandaloneHtml([graphWithNode, empty]);
    expect(html).not.toContain('ShouldBeHidden');
    expect(html).toContain('AppContainer');
  });

  it('declares DATA in the inlined script (no scriptUri) — buildMainJs() alone references DATA as a global', () => {
    const html = buildStandaloneHtml([graphWithNode]);
    expect(html).toContain("const DATA = JSON.parse(document.getElementById('neosyringe-data')");
  });

  it('standalone policy uses a nonce', () => {
    const first = buildStandaloneHtml([graphWithNode]);
    const second = buildStandaloneHtml([graphWithNode]);
    for (const html of [first, second]) {
      const directive = scriptSrcDirective(html);
      expect(directive).toMatch(/^'nonce-[A-Za-z0-9]{32}'$/);
      expect(directive).not.toContain("'unsafe-inline'");
      const nonce = directive.match(/^'nonce-([A-Za-z0-9]{32})'$/)?.[1] ?? '';
      const tags = html.match(/<script\b[^>]*>/g) ?? [];
      expect(tags.length).toBeGreaterThan(0);
      for (const tag of tags) expect(tag).toContain(`nonce="${nonce}"`);
    }
    const firstNonce = scriptSrcDirective(first).match(/^'nonce-([A-Za-z0-9]{32})'$/)?.[1];
    const secondNonce = scriptSrcDirective(second).match(/^'nonce-([A-Za-z0-9]{32})'$/)?.[1];
    expect(firstNonce).toBe(secondNonce);
    const other = buildStandaloneHtml([{ ...graphWithNode, containerName: 'OtherContainer' }]);
    expect(scriptSrcDirective(other)).not.toBe(scriptSrcDirective(first));
  });

  it('standalone page embeds the graph library', () => {
    const library = bundledLibrary();
    const page = buildStandaloneHtml([graphWithNode]);
    const nonce = scriptSrcDirective(page).match(/^'nonce-([A-Za-z0-9]{32})'$/)?.[1] ?? '';
    const tag = `<script nonce="${nonce}">${library}</script>`;
    expect(page).toContain(tag);
    expect(page.indexOf(tag)).toBeLessThan(page.indexOf('const DATA = JSON.parse'));
  });
});

interface GraphNodeData {
  id: string;
  label: string;
  lifecycle: string;
  type: string;
  isRoot: boolean;
  isParent: boolean;
}

interface GraphEdgeData {
  source: string;
  target: string;
  optional: boolean;
}

interface ContainerData {
  name: string;
  appName: string | null;
  sourcePath: string | null;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  stats: {
    total: number;
    singleton: number;
    transient: number;
    factory: number;
    value: number;
    parent: number;
  };
}

interface ProjectData {
  name: string;
  containers: ContainerData[];
}

function readData(html: string): ProjectData[] {
  const match = html.match(/<script\b[^>]*\btype="application\/json"[^>]*\bid="neosyringe-data"[^>]*>([\s\S]*?)<\/script>/);
  if (match === null || match[1] === undefined) {
    throw new Error('missing neosyringe-data');
  }
  const parsed: unknown = JSON.parse(match[1]);
  if (!Array.isArray(parsed)) {
    throw new Error('neosyringe-data is not an array');
  }
  return parsed as ProjectData[];
}

function svc(
  tokenId: string,
  overrides: Partial<Omit<SerializableNode, 'tokenId'>> = {},
): SerializableNode {
  return {
    tokenId,
    lifecycle: overrides.lifecycle ?? 'singleton',
    type: overrides.type ?? 'explicit',
    dependencies: overrides.dependencies ?? [],
    optionalDependencies: overrides.optionalDependencies ?? [],
  };
}

function graph(overrides: Partial<SerializableGraph> & Pick<SerializableGraph, 'containerId'>): SerializableGraph {
  return { nodes: [], roots: [], ...overrides };
}

function one(graphs: SerializableGraph[]): ContainerData {
  const container = readData(buildProjectHtml([{ projectName: 'App', graphs }]))[0]?.containers[0];
  if (container === undefined) {
    throw new Error('expected one container');
  }
  return container;
}

describe('buildProjectHtml', () => {
  it('adds a ghost node when a dependency is missing from the graph', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [svc('UserService', { dependencies: ['a1b2c3d4_Missing'] })],
    })]);
    expect(container.nodes).toContainEqual({
      id: 'a1b2c3d4_Missing',
      label: 'Missing',
      lifecycle: 'singleton',
      type: 'parent',
      isRoot: false,
      isParent: true,
    });
    expect(container.stats.parent).toBe(1);
    expect(container.edges).toContainEqual({
      source: 'UserService',
      target: 'a1b2c3d4_Missing',
      optional: false,
    });
  });

  it('creates one ghost when two nodes share a missing dependency', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [
        svc('A', { dependencies: ['a1b2c3d4_Missing'] }),
        svc('B', { dependencies: ['a1b2c3d4_Missing'] }),
      ],
    })]);
    expect(container.nodes.filter(n => n.id === 'a1b2c3d4_Missing')).toHaveLength(1);
  });

  it('creates no ghost when the dependency exists in the graph', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [svc('A', { dependencies: ['B'] }), svc('B')],
    })]);
    expect(container.nodes).toHaveLength(2);
    expect(container.nodes.map(n => n.id)).toEqual(['A', 'B']);
  });

  it('prefers exportedVariableName over containerName', () => {
    const container = one([graph({
      containerId: 'raw-id',
      containerName: 'AppContainer',
      exportedVariableName: 'appContainer',
      nodes: [svc('S')],
    })]);
    expect(container.name).toBe('appContainer');
    expect(container.appName).toBe('AppContainer');
  });

  it('propagates sourceFileName to sourcePath', () => {
    const projects = readData(buildProjectHtml([{
      projectName: 'App',
      graphs: [
        graph({
          containerId: 'with-file',
          containerName: 'Named',
          sourceFileName: '/src/app.ts',
          nodes: [svc('S')],
        }),
        graph({
          containerId: 'no-file',
          exportedVariableName: 'bare',
          nodes: [svc('T')],
        }),
      ],
    }]));
    const containers = projects[0]?.containers ?? [];
    expect(containers.map(c => c.sourcePath)).toEqual(['/src/app.ts', null]);
    expect(containers.map(c => c.appName)).toEqual(['Named', null]);
  });

  it('sets isRoot only for tokens listed as roots', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [svc('RootSvc'), svc('ChildSvc')],
      roots: ['RootSvc'],
    })]);
    expect(container.nodes.find(n => n.id === 'RootSvc')?.isRoot).toBe(true);
    expect(container.nodes.find(n => n.id === 'ChildSvc')?.isRoot).toBe(false);
  });

  it('sets optional true only on optional dependency edges', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [
        svc('A', { dependencies: ['Opt', 'Req'], optionalDependencies: ['Opt'] }),
        svc('Opt'),
        svc('Req'),
      ],
    })]);
    expect(container.edges).toEqual([
      { source: 'A', target: 'Opt', optional: true },
      { source: 'A', target: 'Req', optional: false },
    ]);
  });

  it('strips leading and trailing hex hashes from labels', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [
        svc('a1b2c3d4_UserService'),
        svc('UserService_d6f15683'),
        svc('ab_User'),
        svc('User_12ab'),
        svc('zzzzzzzz_Keep'),
      ],
    })]);
    expect(container.nodes.map(n => n.label)).toEqual([
      'UserService',
      'UserService',
      'ab_User',
      'User_12ab',
      'zzzzzzzz_Keep',
    ]);
  });

  it('counts lifecycles and excludes parent nodes from the total', () => {
    const container = one([graph({
      containerId: 'C',
      nodes: [
        svc('Single', { lifecycle: 'singleton', type: 'explicit' }),
        svc('Temp', { lifecycle: 'transient', type: 'explicit' }),
        svc('Maker', { lifecycle: 'singleton', type: 'factory' }),
        svc('Const', { lifecycle: 'transient', type: 'value' }),
        svc('FromParent', { lifecycle: 'singleton', type: 'parent' }),
      ],
    })]);
    expect(container.stats).toEqual({
      total: 4,
      singleton: 2,
      transient: 2,
      factory: 1,
      value: 1,
      parent: 1,
    });
  });

  it('E20-F6 an alias keeps its type, is counted under the lifecycle it shows, and its detail says it is an alias', () => {
    const html = buildProjectHtml([{ projectName: 'App', graphs: [graph({
      containerId: 'C',
      nodes: [
        svc('Engine', { lifecycle: 'transient' }),
        svc('Logger', { lifecycle: 'transient', type: 'alias', dependencies: ['Engine'] }),
      ],
    })] }]);
    const container = readData(html)[0]?.containers[0];
    expect(container?.nodes.map((entry) => entry.type), 'the alias node keeps its type').toEqual(['explicit', 'alias']);
    expect(container?.stats, 'an alias is counted under the lifecycle of its target').toMatchObject({ total: 2, singleton: 0, transient: 2 });
    expect(html, 'the detail panel names it').toContain("'alias \u00B7 '");
  });

  it('webview policy pinned to the nonce', () => {
    const graphs = [{ projectName: 'App', graphs: [graph({ containerId: 'C', nodes: [svc('S')] })] }];
    const uri = 'https://webview.test/media/file.js';
    const withCsp = buildProjectHtml(graphs, 'N0nce', 'https://webview.test', uri, uri);
    const without = buildProjectHtml(graphs);
    const directive = withCsp.match(/script-src ([^;]*);/)?.[1] ?? '';
    expect(withCsp).toContain("script-src 'nonce-N0nce';");
    expect(withCsp).not.toContain('cdn.jsdelivr.net');
    expect(directive).not.toContain("'unsafe-inline'");
    expect(scriptSrcDirective(without)).toMatch(/^'nonce-[A-Za-z0-9]{32}'$/);
  });

  it('every script tag carries the nonce in webview mode', () => {
    const graphs = [{ projectName: 'App', graphs: [graph({ containerId: 'C', nodes: [svc('S')] })] }];
    const uri = 'https://webview.test/media/file.js';
    const html = buildProjectHtml(graphs, 'N0nce', 'https://webview.test', uri, uri);
    const tags = html.match(/<script\b[^>]*>/g) ?? [];
    expect(tags).toHaveLength(3);
    for (const tag of tags) expect(tag).toContain('nonce="N0nce"');
  });

  it('error text escaped in the page script', () => {
    const script = buildWebviewScript();
    expect(script).toContain('esc(msg)');
    expect(script).toContain('esc(line)');
    expect(script).toContain('esc(String(err))');
    expect(script).not.toContain('+ msg +');
    expect(script).not.toContain('+ line +');
    expect(script).not.toContain('+ String(err) +');
  });

  it('loads the main script from scriptUri', () => {
    const graphs = [{ projectName: 'App', graphs: [graph({ containerId: 'C', nodes: [svc('S')] })] }];
    const external = buildProjectHtml(graphs, undefined, undefined, 'https://ext.example/webview.js');
    const inline = buildProjectHtml(graphs);
    expect(external).toMatch(/<script nonce="[A-Za-z0-9]{32}" src="https:\/\/ext\.example\/webview\.js"><\/script>/);
    expect(external).not.toContain('const DATA = JSON.parse');
    expect(inline).toContain("const DATA = JSON.parse(document.getElementById('neosyringe-data')");
    expect(inline).not.toContain('<script src="https://ext.example/webview.js"></script>');
  });

  it('inlines the graph library only when cytoscapeUri is absent', () => {
    const graphs = [{ projectName: 'App', graphs: [graph({ containerId: 'C', nodes: [svc('S')] })] }];
    const localUri = 'https://local.example/cy.js';
    const local = buildProjectHtml(graphs, undefined, undefined, undefined, localUri);
    const standalone = buildProjectHtml(graphs);
    const library = bundledLibrary();
    expect(local).toMatch(/<script nonce="[A-Za-z0-9]{32}" src="https:\/\/local\.example\/cy\.js"><\/script>/);
    expect(local).not.toContain(library);
    expect(standalone).toContain(library);
    expect(standalone).not.toMatch(/<script[^>]*\ssrc=/);
  });

  it('drops projects that contain no graphs', () => {
    const html = buildProjectHtml([
      { projectName: 'Filled', graphs: [graph({ containerId: 'One', nodes: [svc('S')] })] },
      { projectName: 'EmptyProject', graphs: [] },
      { projectName: 'AlsoFilled', graphs: [graph({ containerId: 'Two', nodes: [svc('T')] })] },
    ]);
    const empty = buildProjectHtml([]);
    expect(readData(html).map(p => p.name)).toEqual(['Filled', 'AlsoFilled']);
    expect(readData(html).flatMap(p => p.containers.map(c => c.name))).toEqual(['One', 'Two']);
    expect(html).toContain('2 packages · 2 containers');
    expect(readData(empty)).toEqual([]);
    expect(empty).toContain('0 packages · 0 containers');
  });
});
