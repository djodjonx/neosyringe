import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #183 part 1: the page "Upgrading NeoSyringe" holds what a user does. The table of the breaking changes, with its ids, its
// stages and its historical output, is `contributing/release/breaking-changes.md`, which the site does not build.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const UPGRADING = 'docs/guide/upgrading.md';
const OLD_PAGE = 'docs/guide/migration.md';
const TEXT = new Set(['.md', '.ts', '.mts', '.js', '.mjs', '.json', '.vue', '.css', '.txt', '.log']);
/** The folders that are not sources: dependencies, and the output and the cache of the site build. */
const SKIPPED = new Set(['node_modules', 'dist', 'cache']);

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The text files under `dir` (relative to the repository root), `.vitepress` included, build output and dependencies left out. */
function textFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) found.push(...textFiles(relative));
    } else if (TEXT.has(path.extname(entry.name)) && statSync(path.join(root, relative)).size < 8_000_000) {
      found.push(relative);
    }
  }
  return found;
}

describe('the Upgrading page and the breaking changes table', () => {
  it('no docs page holds an MG id', () => {
    const files = textFiles('docs');
    expect(files.length, 'the walk reads the docs tree').toBeGreaterThan(40);
    const offenders = files.filter((file) => /MG-\d+/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it('upgrading.md shape', () => {
    const text = read(UPGRADING);
    expect(text, `missing ${UPGRADING}`).not.toBe('');
    expect(text).toMatch(/^# Upgrading NeoSyringe$/m);
    expect(text).toMatch(/^## 0\.3 → 0\.4$/m);
    // One table, with exactly these columns.
    const lines = text.split('\n');
    const headers = lines.filter((line, index) => line.startsWith('|') && /^\|[\s|:-]+\|$/.test(lines[index + 1] ?? ''));
    expect(headers.map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))).toEqual([['Before', 'After', 'What you do']]);
    expect(text).not.toMatch(/MG-\d+/);
    expect(text).not.toMatch(/Badge/);
    expect(text).not.toMatch(/candidate|stage|qualification/i);
    const hex = (text.match(/\b[0-9a-f]{7,40}\b/gi) ?? []).filter((token) => /\d/.test(token));
    expect(hex, 'no commit id').toEqual([]);
    expect(text).toMatch(/https:\/\/github\.com\/djodjonx\/neosyringe\/blob\/main\/packages\/[a-z-]+\/CHANGELOG\.md/);
    expect(proseWords(text), 'prose words').toBeLessThanOrEqual(600);
    expect(text).toContain('<<< @/../examples/new-api/migration-before.ts');
    expect(text).toContain('<<< @/../examples/new-api/migration-after.ts');
  });

  it('upgrading.md keeps the guidance that the MG-46 note must not displace', () => {
    // The note of MG-46 fits in the word cap without cutting a line a user relied on.
    const text = read(UPGRADING);
    for (const kept of [
      'Drop objects resolved before the call.',
      'with or without a symbol disposer',
      'Add `dependencies` first: the old shape accepts it.',
      'They give the same values.',
      'keep the previous archives and the lockfile, and restore one consistent set of packages',
      'in this release, and what you do',
    ]) {
      expect(text, kept).toContain(kept);
    }
  });

  it('upgrading.md shows the old and the new Generator call', () => {
    const text = read(UPGRADING);
    // The note sits in the fenced "Core API callers" block, and nowhere else on the page.
    const block = text.split('Core API callers:')[1]?.split('```')[1] ?? '';
    expect(block, 'the Core API callers block').not.toBe('');
    expect(block).toContain('new Generator(graph, false, outputDir, true)');
    expect(block).toContain('new Generator(graph, { outputDir, debugHelpers: true })');
    expect(text.split('new Generator(').length - 1, 'the call is written in that block only').toBe(2);
  });

  it('upgrading.md names the five name-version pairs and fixes no version later', () => {
    const text = read(UPGRADING);
    expect(text).not.toMatch(/No version number is fixed yet/);
    const pairs: ReadonlyArray<readonly [string, string]> = [
      ['neosyringe', '0.4.0'],
      ['core', '4.0.0'],
      ['plugin', '0.7.0'],
      ['CLI', '0.5.0'],
      ['LSP', '0.5.0'],
    ];
    const missing = pairs.filter(([name, version]) => !new RegExp(`\\b${name}\\W+${version.replaceAll('.', '\\.')}\\b`).test(text));
    expect(missing).toEqual([]);
  });

  it('the upgrading heading is 0.3 to 0.4', () => {
    const headings = read(UPGRADING).split('\n').filter((line) => line.startsWith('## '));
    expect(headings).toEqual(['## 0.3 → 0.4', '## Before and after', '## Steps']);
  });

  it('the sidebar links Upgrading', async () => {
    const config = read('docs/.vitepress/config.ts');
    const { default: site } = await import('../../docs/.vitepress/config');
    const theme = (site as unknown as { themeConfig: { nav: unknown; sidebar: unknown } }).themeConfig;
    const entry = '{"text":"Upgrading","link":"/guide/upgrading"}';
    // One entry in the sidebar, none in the nav.
    expect(JSON.stringify(theme.sidebar).split(entry).length - 1, 'the sidebar').toBe(1);
    expect(JSON.stringify(theme.nav).split(entry).length - 1, 'the nav').toBe(0);
    expect(config).not.toContain('/guide/migration');
    expect(config).not.toContain('Migrating to Strict Contracts');
  });

  it('nothing names docs/guide/migration.md', () => {
    expect(existsSync(path.join(root, OLD_PAGE)), `${OLD_PAGE} is gone`).toBe(false);
    const files = [...textFiles('docs'), ...textFiles('contributing'), 'RELEASE.md'];
    expect(files.length).toBeGreaterThan(300);
    expect(files.filter((file) => read(file).includes(OLD_PAGE))).toEqual([]);
    // The script names the old path once: the fallback of the base. Its header comment names the new file.
    const script = read('scripts/ci/pr-title.mjs').split('\n');
    expect(script.filter((line) => line.includes(OLD_PAGE))).toHaveLength(1);
    expect(script.filter((line) => line.startsWith('//')).join('\n')).toContain('contributing/release/breaking-changes.md');
    expect(script.filter((line) => line.startsWith('//')).join('\n')).not.toContain(OLD_PAGE);
  });
});
