import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { EDITOR_PAGE, neovimBlocks, readPage, referencesSentences } from './helpers/docs-settings';

// A6: on TypeScript 7 the tsserver plugin does not load; the page says so and sends the reader to the VS Code extension.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

it('the editor page says the tsserver plugin does not load on TypeScript 7', () => {
  const page = readFileSync(path.join(root, 'docs/tools/editor.md'), 'utf8');
  expect(page).toMatch(/tsserver plugin does not load on TypeScript 7/);
  expect(page).toContain('](/tools/graph#vs-code-extension)');
  const sentence = page.split('\n').find((line) => line.includes('does not load on TypeScript 7')) ?? '';
  expect(sentence).toContain('](/tools/graph#vs-code-extension)');
});

// #587: the Neovim setting, and where the entry goes behind a root that only lists references.

it('the editor page starts Neovim with vim.lsp.enable', () => {
  const page = readPage(EDITOR_PAGE);
  expect(neovimBlocks(page)).toEqual(["vim.lsp.enable('ts_ls')"]);
  for (const old of ['init_options', "require('lspconfig')", 'tsserver.setup']) expect(page).not.toContain(old);
  for (const named of ['nvim-lspconfig', '0.11.3 or later', 'typescript-language-server']) expect(page).toContain(named);
});

it('the editor page sends a references root to tsconfig.app.json', () => {
  const page = readPage(EDITOR_PAGE);
  const sentences = referencesSentences(page);
  expect(sentences).toHaveLength(1);
  for (const file of ['`tsconfig.json`', '`tsconfig.app.json`']) expect(sentences[0]).toContain(file);
  expect(page).not.toMatch(/every Vite template/i);
});
