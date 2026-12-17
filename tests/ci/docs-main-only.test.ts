import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// #186 part 1: npm serves the APIs that the docs once marked `main only`. No page names a branch any more: no Badge, no legend.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** The folders that are not sources: dependencies, and the output and the cache of the site build. */
const SKIPPED = new Set(['node_modules', 'dist', 'cache']);

/** Every file under `dir` (relative to the repository root), `.vitepress` included, build output and dependencies left out. */
function files(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) found.push(...files(relative));
    } else {
      found.push(relative);
    }
  }
  return found;
}

const pages = () => files('docs').filter((file) => file.endsWith('.md'));
const text = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('the docs name no branch', () => {
  it('no file under docs holds main only', () => {
    const all = files('docs');
    expect(all.length, 'the walk reads the docs tree').toBeGreaterThan(40);
    const needle = Buffer.from('main only');
    expect(all.filter((file) => readFileSync(path.join(root, file)).includes(needle))).toEqual([]);
  });

  it('no docs page holds a Badge', () => {
    const all = pages();
    expect(all.length, 'the walk reads the pages').toBeGreaterThan(30);
    expect(all.filter((file) => text(file).includes('<Badge'))).toEqual([]);
  });

  it('no docs page holds a Version markers heading', () => {
    const all = pages();
    expect(all.length, 'the walk reads the pages').toBeGreaterThan(30);
    expect(all.filter((file) => /^#{1,6}[ \t]+Version markers\b/m.test(text(file)))).toEqual([]);
  });

  it('no docs page says on main or next release', () => {
    const all = pages();
    expect(all.length, 'the walk reads the pages').toBeGreaterThan(30);
    const found = all.flatMap((file) => text(file).split('\n').flatMap((line, index) => (/\bon main\b|\bnext release\b/i.test(line) ? [`${file}:${index + 1}`] : [])));
    expect(found).toEqual([]);
  });
});
