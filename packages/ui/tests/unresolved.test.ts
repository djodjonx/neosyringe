import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import type { DependencyGraph, DependencyNode } from '@djodjonx/neosyringe-core/analyzer';
import type { Core } from 'cytoscape';
import { describe, expect, it } from 'vitest';
import { buildProjectHtml, buildWebviewScript } from '../src/html';
import { serializeGraph } from '../src/serialize';
import type { SerializableGraph } from '../src/types';

function registration(tokenId: string, dependencies: string[] = [], optional: string[] = []): DependencyNode {
  return {
    service: { tokenId, lifecycle: 'singleton', type: 'explicit' },
    dependencies,
    ...(optional.length > 0 ? { optionalDependencies: new Set(optional) } : {}),
  };
}

function graphOf(nodes: DependencyNode[], fields: Partial<DependencyGraph> = {}): DependencyGraph {
  return { containerId: 'App', roots: [], nodes: new Map(nodes.map((node) => [node.service.tokenId, node])), ...fields };
}

describe('serializeGraph lists the dependencies nobody provides', () => {
  it('a token no registration and no parent provides is listed once', () => {
    const graph = graphOf([registration('A', ['Audit']), registration('B', ['Audit', 'A'])]);
    expect(serializeGraph(graph).unresolvedDependencies).toEqual(['Audit']);
  });

  it('a token a parent provides is not listed beside one nobody provides', () => {
    const graph = graphOf([registration('A', ['Pool', 'Audit'])], { parentProvidedTokens: new Set(['Pool']) });
    expect(serializeGraph(graph).unresolvedDependencies).toEqual(['Audit']);
  });

  it('a multi token is provided, and what a multi registration asks for is checked', () => {
    const graph = graphOf([registration('A', ['Hook'])], { multiNodes: new Map([['Hook', [registration('Hook', ['Audit'])]]]) });
    expect(serializeGraph(graph).unresolvedDependencies).toEqual(['Audit']);
  });

  it('an optional dependency nobody provides is listed', () => {
    expect(serializeGraph(graphOf([registration('A', ['Audit'], ['Audit'])])).unresolvedDependencies).toEqual(['Audit']);
  });

  it('a container that resolves everything lists nothing', () => {
    expect(serializeGraph(graphOf([])).unresolvedDependencies).toEqual([]);
    expect(serializeGraph(graphOf([registration('A', ['B']), registration('B')])).unresolvedDependencies).toEqual([]);
  });
});

/** An element of the page as far as the script uses one. */
function element() {
  const classes = new Set<string>();
  return {
    innerHTML: '',
    textContent: '',
    className: '',
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
  };
}

interface Drawn {
  cy: Core;
  text(id: string): string;
}

/** Runs the page script over the page data with the real graph library, without a screen. `host` holds what a VS Code webview adds. */
function draw(graph: SerializableGraph, host: Record<string, unknown> = {}): Drawn {
  const html = buildProjectHtml([{ projectName: 'App', graphs: [graph] }], 'n', undefined, 'webview.js', 'cytoscape.js');
  const data = html.match(/id="neosyringe-data">([\s\S]*?)<\/script>/)?.[1];
  if (data === undefined) throw new Error('missing neosyringe-data');
  const elements = new Map<string, ReturnType<typeof element>>();
  const byId = (id: string) => {
    const known = elements.get(id) ?? element();
    elements.set(id, known);
    return known;
  };
  byId('neosyringe-data').textContent = data;
  const drawn: Core[] = [];
  const sandbox: Record<string, unknown> = {
    document: { getElementById: byId, addEventListener: () => undefined },
    addEventListener: () => undefined,
    setTimeout,
    clearTimeout,
    structuredClone,
    console,
    ...host,
  };
  sandbox.window = sandbox;
  const context = createContext(sandbox);
  runInContext(readFileSync(new URL('../dist/graph-library.js', import.meta.url), 'utf8'), context);
  sandbox.report = (cy: Core) => drawn.push(cy);
  // Wrapped inside the context: the library only takes an options object of its own realm.
  runInContext(`{
    const library = window.cytoscape;
    window.cytoscape = (options) => {
      const cy = library({ ...options, container: undefined, headless: true, styleEnabled: true });
      report(cy);
      return cy;
    };
  }`, context);
  runInContext(buildWebviewScript(), context);
  const cy = drawn[0];
  if (cy === undefined) throw new Error(`nothing drawn: ${byId('graph-area').innerHTML}`);
  return { cy, text: (id) => byId(id).textContent || byId(id).innerHTML };
}

function container(fields: Partial<SerializableGraph>): SerializableGraph {
  return { containerId: 'App', roots: [], nodes: [], ...fields };
}

const auditor = {
  tokenId: 'AppAuditor',
  lifecycle: 'singleton' as const,
  type: 'explicit' as const,
  dependencies: ['Pool_d6f15683', 'Audit_a1b2c3d4'],
  optionalDependencies: [] as string[],
};

describe('the graph draws a dependency nobody provides', () => {
  it('a missing dependency is outside the parent container and says it is not registered', () => {
    const { cy, text } = draw(container({ nodes: [auditor], unresolvedDependencies: ['Audit_a1b2c3d4'] }));
    try {
      expect(cy.getElementById('Pool_d6f15683').parent().map((group) => group.id())).toEqual(['__parent_container__']);
      const missing = cy.getElementById('Audit_a1b2c3d4');
      expect(missing.parent()).toHaveLength(0);
      expect(missing.style('label')).toBe('Audit\nnot registered');
      expect(missing.style('border-color')).toBe('rgb(243,139,168)');
      expect(text('statsbar')).toContain('Not registered: <b>1</b>');
      expect(text('statsbar')).toContain('From parent: <b style="color:#a6adc8">1</b>');
    } finally {
      cy.destroy();
    }
  });

  it('a container with no parent draws no parent container for its missing dependency', () => {
    const { cy, text } = draw(container({ nodes: [{ ...auditor, dependencies: ['Audit_a1b2c3d4'] }], unresolvedDependencies: ['Audit_a1b2c3d4'] }));
    try {
      expect(cy.nodes().map((node) => node.id())).toEqual(['AppAuditor', 'Audit_a1b2c3d4']);
      expect(text('statsbar')).not.toContain('From parent');
    } finally {
      cy.destroy();
    }
  });

  it('the detail of a missing dependency names no lifecycle and no dependency count', () => {
    const { cy, text } = draw(container({ nodes: [auditor], unresolvedDependencies: ['Audit_a1b2c3d4'] }));
    try {
      cy.getElementById('Audit_a1b2c3d4').emit('tap');
      expect(text('d-name')).toBe('Audit');
      expect(text('d-badge')).toBe('not registered');
      expect(text('d-deps')).toBe('required by 1');
    } finally {
      cy.destroy();
    }
  });

  it('an optional dependency nobody provides is not counted as an error', () => {
    const { cy, text } = draw(container({
      nodes: [{ ...auditor, dependencies: ['Audit_a1b2c3d4'], optionalDependencies: ['Audit_a1b2c3d4'] }],
      unresolvedDependencies: ['Audit_a1b2c3d4'],
    }));
    try {
      const absent = cy.getElementById('Audit_a1b2c3d4');
      expect(absent.parent()).toHaveLength(0);
      expect(absent.style('label')).toBe('Audit\noptional, not registered');
      expect(text('statsbar')).not.toContain('Not registered');
    } finally {
      cy.destroy();
    }
  });

  it('a dependency one service requires and another makes optional is missing', () => {
    const { cy } = draw(container({
      nodes: [
        { ...auditor, dependencies: ['Audit_a1b2c3d4'], optionalDependencies: ['Audit_a1b2c3d4'] },
        { ...auditor, tokenId: 'Strict', dependencies: ['Audit_a1b2c3d4'] },
      ],
      unresolvedDependencies: ['Audit_a1b2c3d4'],
    }));
    try {
      expect(cy.getElementById('Audit_a1b2c3d4').style('label')).toBe('Audit\nnot registered');
    } finally {
      cy.destroy();
    }
  });
});

describe('the source file above the graph', () => {
  const graph = container({ nodes: [auditor], sourceFileName: 'src/container.ts' });

  it('is plain text in a browser, which cannot open it', () => {
    const { cy, text } = draw(graph);
    try {
      expect(text('graph-area')).toContain('<span class="file-path">src/container.ts</span>');
      expect(text('graph-area')).not.toContain('data-action="openFile"');
    } finally {
      cy.destroy();
    }
  });

  it('opens the file in a VS Code webview', () => {
    const { cy, text } = draw(graph, { acquireVsCodeApi: () => ({ postMessage: () => undefined }) });
    try {
      expect(text('graph-area')).toContain('data-path="src/container.ts" data-action="openFile"');
    } finally {
      cy.destroy();
    }
  });
});
