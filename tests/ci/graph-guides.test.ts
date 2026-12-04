import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const guides = [
  'docs/guide/graph-visualization.md',
  'docs/guide/cli.md',
  'packages/vscode-extension/README.md',
];

const mermaidPage = /rendered with \[Mermaid\]|interactive Mermaid diagram|with a Mermaid diagram/;

describe('graph guides', () => {
  it('guides name Cytoscape, not Mermaid, for the page', () => {
    for (const file of guides) {
      const text = readFileSync(path.join(root, file), 'utf8');
      expect(text, file).not.toMatch(mermaidPage);
      expect(text, file).toContain('Cytoscape');
    }
  });
});
