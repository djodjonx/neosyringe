import { describe, expect, it } from 'vitest';
import { buildStandaloneHtml } from '../src/index';
import type { SerializableDiagnostic, SerializableGraph } from '../src/types';

const node = { tokenId: 'Service', lifecycle: 'singleton' as const, type: 'explicit' as const, dependencies: [], optionalDependencies: [] };

const diagnostic = (message: string, severity: 'error' | 'warning' = 'error'): SerializableDiagnostic =>
  ({ severity, message, file: 'bad.ts', line: 3, column: 1, type: 'unsupported' });

function dataOf(html: string, id: string): unknown {
  return JSON.parse(new RegExp(`id="${id}">([^<]*)</script>`).exec(html)?.[1] ?? 'null');
}

describe('the live page', () => {
  it('tabs the containers that draw and lists each error once, no warning', () => {
    const graphs: SerializableGraph[] = [
      { containerId: 'good', exportedVariableName: 'good', nodes: [node], roots: [], diagnostics: [diagnostic('</script> twice'), diagnostic('a warning', 'warning')] },
      { containerId: 'many', exportedVariableName: 'many', nodes: [], roots: [], multiNodes: [{ tokenId: 'Plugin', lifecycle: 'singleton', type: 'explicit', dependencies: [], optionalDependencies: [] }] },
      { containerId: 'diagnostics', nodes: [], roots: [], diagnostics: [diagnostic('</script> twice')] },
    ];

    const html = buildStandaloneHtml(graphs, { live: true });

    const projects = dataOf(html, 'neosyringe-data') as { containers: { name: string }[] }[];
    expect(projects.map((project) => project.containers.map((one) => one.name))).toEqual([['good', 'many']]);
    expect((dataOf(html, 'neosyringe-errors') as SerializableDiagnostic[]).map((error) => error.message)).toEqual(['</script> twice']);
    expect(html).toContain('<div id="live-errors"></div>');
  });

  it('has no project when nothing draws', () => {
    const html = buildStandaloneHtml([{ containerId: 'diagnostics', nodes: [], roots: [] }], { live: true });

    expect(dataOf(html, 'neosyringe-data')).toEqual([]);
    expect(dataOf(html, 'neosyringe-errors')).toEqual([]);
  });

  it('alone opens a connection: the page of a file does not', () => {
    const graphs: SerializableGraph[] = [{ containerId: 'good', nodes: [node], roots: [] }];

    for (const file of [buildStandaloneHtml(graphs), buildStandaloneHtml(graphs, { live: false })]) {
      expect(file).not.toContain('connect-src');
      expect(file).not.toContain("new EventSource('");
      expect(file).not.toContain('live-errors');
    }
    const live = buildStandaloneHtml(graphs, { live: true });
    expect(live).toContain("img-src data: blob:; connect-src 'self';");
    expect(live).toContain("new EventSource('/__neosyringe/events')");
  });
});
