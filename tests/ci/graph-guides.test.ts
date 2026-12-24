import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const guides = [
  'docs/tools/graph.md',
  'packages/vscode-extension/README.md',
];

const mermaidPage = /rendered with \[Mermaid\]|interactive Mermaid diagram|with a Mermaid diagram/;

const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

describe('graph guides', () => {
  it('Tools pages name Cytoscape, not Mermaid', () => {
    for (const file of guides) expect(read(file), file).not.toMatch(mermaidPage);
    expect(read('docs/tools/graph.md')).toContain('Cytoscape');
  });

  it('the guides of the extension describe its map, not the page of the CLI', () => {
    const readme = read('packages/vscode-extension/README.md');
    const section = /\n## VS Code extension\n([\s\S]*?)\n## /.exec(read('docs/tools/graph.md'))?.[1] ?? '';
    for (const text of [readme, section]) {
      expect(text).not.toContain('Cytoscape');
      expect(text).toMatch(/\bmap\b/);
      expect(text).toContain('Generated code');
      expect(text).toContain('Path to…');
      // The boxes and the lines of today, not the arcs of the drawing before.
      expect(text).toMatch(/\bbox(es)?\b/);
      expect(text).not.toMatch(/\barcs?\b|\bbands?\b/i);
      expect(text).toMatch(/side bar/);
      expect(text).toMatch(/status bar/);
    }
    expect(read('docs/tools/graph.md')).not.toContain('The three surfaces share');
  });

  it('the guides say when the extension starts its analysis', () => {
    for (const file of guides) expect(read(file), file).toMatch(/starts when you open the panel, the side bar or a file with a `defineBuilderConfig` call/);
  });

  it('the extension credits the icon font it ships', () => {
    expect(read('packages/vscode-extension/README.md')).toMatch(/Codicons.*CC BY 4\.0/);
  });
});
