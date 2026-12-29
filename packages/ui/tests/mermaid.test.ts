import { describe, it, expect } from 'vitest';
import { graphToMermaid } from '../src/mermaid';
import type { SerializableGraph } from '../src/types';

function graph(nodes: Array<{ tokenId: string; deps?: string[]; optDeps?: string[]; lifecycle?: 'singleton' | 'transient'; type?: 'explicit' | 'factory' | 'value' | 'autowire' | 'parent' | 'alias' }>): SerializableGraph {
  return {
    containerId: 'Test',
    nodes: nodes.map(n => ({
      tokenId: n.tokenId,
      lifecycle: n.lifecycle ?? 'singleton',
      type: n.type ?? 'explicit',
      dependencies: n.deps ?? [],
      optionalDependencies: n.optDeps ?? [],
    })),
    roots: [],
  };
}

describe('graphToMermaid', () => {
  it('generates valid flowchart header', () => {
    const result = graphToMermaid(graph([]));
    expect(result).toMatch(/^flowchart TD/);
  });

  it('generates a node per service', () => {
    const result = graphToMermaid(graph([{ tokenId: 'AuthService' }]));
    expect(result).toContain('AuthService');
  });

  it('generates arrows for dependencies', () => {
    const result = graphToMermaid(graph([
      { tokenId: 'A', deps: ['B'] },
      { tokenId: 'B' },
    ]));
    expect(result).toContain('-->');
  });

  it('uses dashed arrows for optional dependencies', () => {
    const result = graphToMermaid(graph([
      { tokenId: 'A', deps: ['Logger'], optDeps: ['Logger'] },
      { tokenId: 'Logger' },
    ]));
    expect(result).toContain('-.->' );
  });

  it('sanitizes token IDs with special characters', () => {
    const result = graphToMermaid(graph([{ tokenId: 'my-service/v2' }]));
    // Node ID (before `["..."`) must not contain raw dashes or slashes
    expect(result).not.toMatch(/^\s+my-service/m);
    // Sanitized node ID must appear
    expect(result).toContain('my_service_v2');
  });

  it('applies singleton class to singleton nodes', () => {
    const result = graphToMermaid(graph([{ tokenId: 'S', lifecycle: 'singleton' }]));
    expect(result).toContain(':::singleton');
  });

  it('applies transient class to transient nodes', () => {
    const result = graphToMermaid(graph([{ tokenId: 'T', lifecycle: 'transient' }]));
    expect(result).toContain(':::transient');
  });

  it('applies factory class to factory type nodes', () => {
    const result = graphToMermaid(graph([{ tokenId: 'F', type: 'factory' }]));
    expect(result).toContain(':::factory');
  });

  it('gives a value node the value class and keeps factory and lifecycle classes', () => {
    const result = graphToMermaid(graph([
      { tokenId: 'Config', type: 'value', lifecycle: 'singleton' },
      { tokenId: 'Maker', type: 'factory', lifecycle: 'transient' },
      { tokenId: 'ExplicitSvc', type: 'explicit', lifecycle: 'transient' },
      { tokenId: 'AutoSvc', type: 'autowire', lifecycle: 'singleton' },
    ]));
    expect(result).toContain('  Config["Config\\n[singleton]"]:::value');
    expect(result).toContain('  Maker["Maker\\n[transient]"]:::factory');
    expect(result).toContain('  ExplicitSvc["ExplicitSvc\\n[transient]"]:::transient');
    expect(result).toContain('  AutoSvc["AutoSvc\\n[singleton]"]:::singleton');
  });
  it('E20-F6 an alias is labelled as one and drawn with the lifecycle of its target', () => {
    const result = graphToMermaid(graph([
      { tokenId: 'Engine', lifecycle: 'transient' },
      { tokenId: 'Logger', type: 'alias', lifecycle: 'transient', deps: ['Engine'] },
    ]));
    expect(result).toContain('  Logger["Logger\\n[alias, transient]"]:::transient');
    expect(result).toContain('  Logger --> Engine');
  });

  it('labels show the name of a token, not its id', () => {
    const result = graphToMermaid(graph([
      { tokenId: 'Api_18d87c22', deps: ['HttpClient_9de5c48c', 'PropertyToken:Api.url_ab37608d', 'Missing_bffa64e1'] },
      { tokenId: 'HttpClient_9de5c48c' },
      { tokenId: 'PropertyToken:Api.url_ab37608d', type: 'factory' },
    ]));
    const labels = [...result.matchAll(/\["([^"]*)"\]/g)].map((match) => match[1]);
    // The last box is a dependency this container does not hold: without a label, Mermaid prints its id.
    expect(labels).toEqual(['Api\\n[singleton]', 'HttpClient\\n[singleton]', 'Api.url\\n[singleton]', 'Missing']);
  });

  it('a type label is escaped for Mermaid', () => {
    // `typeLabels` is what `serializeGraph` writes: a `<`, `>` or `"` is HTML or the end of the text for Mermaid.
    const labelled: SerializableGraph & { typeLabels: Record<string, string> } = {
      ...graph([
        { tokenId: 'Repo_00000001', deps: ['Repo_00000003'] },
        { tokenId: 'Repo_00000002' },
      ]),
      typeLabels: { Repo_00000001: 'Repo<Order>', Repo_00000002: 'Repo<"a#1;">', Repo_00000003: "Repo<'a'>" },
    };

    const labels = [...graphToMermaid(labelled).matchAll(/\["([^"]*)"\]/g)].map((match) => match[1]);

    expect(labels).toEqual(['Repo#lt;Order#gt;\\n[singleton]', 'Repo#lt;#quot;a#35;1;#quot;#gt;\\n[singleton]', "Repo#lt;'a'#gt;"]);
  });
});
