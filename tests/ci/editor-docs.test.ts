import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

// A6: on TypeScript 7 the tsserver plugin does not load; the page says so and sends the reader to the VS Code extension.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

it('the editor page says the tsserver plugin does not load on TypeScript 7', () => {
  const page = readFileSync(path.join(root, 'docs/tools/editor.md'), 'utf8');
  expect(page).toMatch(/tsserver plugin does not load on TypeScript 7/);
  expect(page).toContain('](/tools/graph#vs-code-extension)');
  const sentence = page.split('\n').find((line) => line.includes('does not load on TypeScript 7')) ?? '';
  expect(sentence).toContain('](/tools/graph#vs-code-extension)');
});
