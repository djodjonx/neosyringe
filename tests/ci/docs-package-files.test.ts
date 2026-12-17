import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { citationMisses, publishedPackages, shippedFiles } from './helpers/docs-package-files';

// #299: each `node_modules/<published package>/<file>` a user page cites must exist in the packed archive of that package,
// packed from the build on disk (`pnpm build` first).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Packing six packages runs `pnpm pack` six times: slower than the default 5 s.
const PACK_TIMEOUT = 180_000;

const scratches: string[] = [];
let roots: string[] = [];
let shipped = new Map<string, Set<string>>();

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-package-files-'));
  scratches.push(dir);
  return dir;
}

function tempRoot(files: Readonly<Record<string, string>>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-package-files-pages-'));
  roots.push(dir);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

beforeAll(() => {
  const archives = scratch();
  placeArchives(archives, undefined, root, publishedPackages(root).map((entry) => entry.dir));
  shipped = shippedFiles(archives, scratch());
}, PACK_TIMEOUT);

afterEach(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
  roots = [];
});

afterAll(() => {
  for (const dir of scratches) rmSync(dir, { recursive: true, force: true });
});

describe('files that user pages cite from node_modules (#299)', () => {
  it('a citation of a file the package does not ship is reported with page and line', () => {
    const pages = tempRoot({
      'docs/tools/editor.md': [
        'Neovim:',
        '',
        '```lua',
        'location = "./node_modules/@djodjonx/neosyringe/dist/lsp"',
        '```',
        'The manifest is `node_modules/@djodjonx/neosyringe/package.json`.',
      ].join('\n'),
    });
    expect(citationMisses(pages, shipped)).toEqual(['docs/tools/editor.md:4 @djodjonx/neosyringe dist/lsp']);
  });

  it('a page citing USAGE.md and a missing file reports only the missing one', () => {
    const pages = tempRoot({
      'docs/guide/a.md': ['Read node_modules/@djodjonx/neosyringe/USAGE.md.', 'Not this: node_modules/@djodjonx/neosyringe/NOPE.md.'].join('\n'),
    });
    expect(citationMisses(pages, shipped)).toEqual(['docs/guide/a.md:2 @djodjonx/neosyringe NOPE.md']);
  });

  it('a page with no citation adds nothing, and typescript and .pnpm paths are ignored', () => {
    const pages = tempRoot({
      'docs/guide/plain.md': 'No citation here.\n',
      'docs/guide/other.md': [
        'Point to `node_modules/typescript/lib/tsserver.js`.',
        'Or `node_modules/.pnpm/@djodjonx+neosyringe@0.4.0/node_modules/x/none.js`.',
        'A second package: node_modules/@djodjonx/neosyringe-ui/nope.js',
        'A shipped file: node_modules/@djodjonx/neosyringe-core/package.json',
      ].join('\n'),
    });
    expect(citationMisses(pages, shipped)).toEqual(['docs/guide/other.md:3 @djodjonx/neosyringe-ui nope.js']);
  });

  it('two citations on one page are both checked', () => {
    const pages = tempRoot({
      'docs/api/b.md': [
        'First:',
        '    node_modules/@djodjonx/neosyringe-core/missing-a.js',
        '',
        'node_modules/@djodjonx/neosyringe-lsp/package.json is shipped.',
        'Second: node_modules/@djodjonx/neosyringe-cli/missing-b.js',
      ].join('\n'),
    });
    expect(citationMisses(pages, shipped)).toEqual([
      'docs/api/b.md:2 @djodjonx/neosyringe-core missing-a.js',
      'docs/api/b.md:5 @djodjonx/neosyringe-cli missing-b.js',
    ]);
  });

  it('the real pages cite only files their packed package ships', () => {
    expect(citationMisses(root, shipped)).toEqual([]);
  });
});
