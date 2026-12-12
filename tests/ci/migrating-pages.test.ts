import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #183 part 2: "Migrate from another DI library" and "Comparison" replace Legacy Migration and Alternatives.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATE = 'docs/guide/migrate-from-other-di.md';
const COMPARISON = 'docs/guide/comparison.md';
const REMOVED = ['docs/guide/legacy-migration.md', 'docs/guide/alternatives.md'] as const;
/** The three files that may still name a removed page: the redirect map, the URL list, and the home page (#187). */
const MAY_NAME_REMOVED = new Set(['docs/.vitepress/redirects.ts', 'docs/.vitepress/public-urls.ts', 'docs/index.md']);
const TEXT = new Set(['.md', '.ts', '.mts', '.js', '.mjs', '.json', '.vue', '.css', '.txt']);
const SKIPPED = new Set(['node_modules', 'dist', 'cache']);

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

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

/** The items `{ text, link }` between the group `from` and the group `to` of the sidebar. */
function sidebarItems(config: string, from: string, to: string): [string, string][] {
  const start = config.indexOf(`text: '${from}'`);
  const end = config.indexOf(`text: '${to}'`, start + 1);
  expect(start, `the sidebar has a group "${from}"`).toBeGreaterThanOrEqual(0);
  expect(end, `the sidebar has a group "${to}" after "${from}"`).toBeGreaterThan(start);
  return [...config.slice(start, end).matchAll(/\{ text: '([^']+)', link: '([^']+)' \}/g)].map((match) => [match[1] ?? '', match[2] ?? '']);
}

describe('Migrating pages (#183 part 2)', () => {
  it('every code block of the migrate page is an include under examples/migrate, no H2 Overview', () => {
    const text = read(MIGRATE);
    expect(text, `missing ${MIGRATE}`).not.toBe('');
    const lines = text.split('\n');
    expect(lines.filter((line) => /^\s*(`{3,}|~{3,})/.test(line)), 'no inline fence').toEqual([]);
    const includes = lines.filter((line) => line.startsWith('<<<'));
    expect(includes.length, 'the page includes code').toBeGreaterThan(0);
    for (const line of includes) {
      const match = /^<<< @\/\.\.\/examples\/migrate\/([\w./-]+?)(?:#([\w-]+))?(?:[\s{]|$)/.exec(line);
      expect(match, `an include under examples/migrate: ${line}`).not.toBeNull();
      const file = match?.[1] ?? '';
      const source = read(`examples/migrate/${file}`);
      expect(source, `examples/migrate/${file} exists`).not.toBe('');
      const region = match?.[2];
      if (region !== undefined) {
        expect(source, `${file} has the region ${region}`).toContain(`// #region ${region}`);
        expect(source, `${file} closes the region ${region}`).toContain(`// #endregion ${region}`);
      }
    }
    const first = lines.findIndex((line) => line.startsWith('<<<')) + 1;
    expect(first, 'first code block at or before line 12').toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(12);
    // The page teaches what runs: no token id, and no direct injection of a declared token.
    expect(text).not.toMatch(/\b\w+_[0-9a-f]{8}\b/);
    for (const page of [MIGRATE, COMPARISON]) {
      expect(read(page), `${page}: no H2 Overview`).not.toMatch(/^## Overview\s*$/m);
    }
    expect(read(COMPARISON), `missing ${COMPARISON}`).not.toBe('');
  });

  it('the migrate page has no Awilix section and no package.json gains awilix', () => {
    const text = read(MIGRATE);
    expect(text, `missing ${MIGRATE}`).not.toBe('');
    expect(text).not.toMatch(/awilix/i);
    const listed = spawnSync('git', ['ls-files', '-z', '--', '*package.json'], { cwd: root, encoding: 'utf8' });
    expect(listed.status, listed.stderr).toBe(0);
    const manifests = listed.stdout.split('\0').filter((file) => file !== '');
    expect(manifests.length, 'the walk finds the manifests').toBeGreaterThan(3);
    const offenders = manifests.filter((file) => {
      const manifest = JSON.parse(read(file)) as Record<string, Record<string, string> | undefined>;
      return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].some((key) => manifest[key] !== undefined && 'awilix' in (manifest[key] ?? {}));
    });
    expect(offenders).toEqual([]);
  });

  it('prose words stay within 600 and 400', () => {
    const migrate = read(MIGRATE);
    const comparison = read(COMPARISON);
    expect(migrate, `missing ${MIGRATE}`).not.toBe('');
    expect(comparison, `missing ${COMPARISON}`).not.toBe('');
    expect(proseWords(migrate), MIGRATE).toBeLessThanOrEqual(600);
    expect(proseWords(comparison), COMPARISON).toBeLessThanOrEqual(400);
  });

  it('the two old pages redirect to the new pages', () => {
    expect(REDIRECTS['/guide/legacy-migration']).toBe('/guide/migrate-from-other-di');
    expect(REDIRECTS['/guide/alternatives']).toBe('/guide/comparison');
    expect(REDIRECTS['/guide/migration']).toBe('/guide/upgrading');
    expect(PUBLIC_URLS).toEqual(expect.arrayContaining(['/guide/legacy-migration', '/guide/alternatives', '/guide/migrate-from-other-di', '/guide/comparison']));
    // A redirect value is a page, never another redirect.
    for (const target of ['/guide/migrate-from-other-di', '/guide/comparison']) expect(target in REDIRECTS, target).toBe(false);
  });

  it('the Migrating group lists the two pages and Introduction ends with comparison', () => {
    const config = read('docs/.vitepress/config.ts');
    expect(sidebarItems(config, 'Migrating', 'Recipes')).toEqual([
      ['Migrate from another DI library', '/guide/migrate-from-other-di'],
      ['Upgrading', '/guide/upgrading'],
    ]);
    // Order of the groups: In depth, Migrating, Recipes, Tools.
    const at = (group: string): number => config.indexOf(`text: '${group}'`);
    expect(at('In depth')).toBeGreaterThan(0);
    expect(at('Migrating')).toBeGreaterThan(at('In depth'));
    expect(at('Recipes')).toBeGreaterThan(at('Migrating'));
    expect(at('Tools')).toBeGreaterThan(at('Recipes'));
    const introduction = sidebarItems(config, 'Introduction', 'Set up by toolchain');
    expect(introduction.at(-1)).toEqual(['Comparison', '/guide/comparison']);
    expect(sidebarItems(config, 'Recipes', 'Tools').map(([, link]) => link)).toEqual(['/recipes/node-http', '/recipes/nestjs', '/recipes/nuxt', '/recipes/production']);
    // The nav item Examples follows the new URL.
    expect(config).toContain("{ text: 'Migrate from another DI library', link: '/guide/migrate-from-other-di' }");
    expect(config).not.toContain('Legacy Migration');
  });

  it('the removed pages are gone and nothing links them', () => {
    expect(REMOVED.filter((file) => existsSync(path.join(root, file)))).toEqual([]);
    const files = [...textFiles('docs'), ...textFiles('contributing')].filter((file) => !MAY_NAME_REMOVED.has(file));
    expect(files.length, 'the walk reads docs and contributing').toBeGreaterThan(100);
    // Relative `.md` link, `/guide/` path, absolute site URL, reference definition: with or without an anchor.
    const link = /legacy-migration|alternatives\.md|\/guide\/alternatives\b|^\[[^\]]+\]:\s*\S*alternatives\b/m;
    const offenders = files.filter((file) => link.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it('the comparison page keeps its sourced table and the boundary sentence', () => {
    const text = read(COMPARISON);
    expect(text, `missing ${COMPARISON}`).not.toBe('');
    expect(text).toMatch(/^# Comparison$/m);
    expect(text).toContain('| Capability | NeoSyringe | tsyringe | Awilix | InversifyJS |');
    const rows = text.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Capability') && !/^\|[\s|:-]+\|$/.test(line));
    expect(rows, 'seven capabilities').toHaveLength(7);
    // Every claim about another library keeps its source and its access date.
    expect(text.match(/accessed 2026-11-06/g) ?? []).toHaveLength(3);
    for (const source of ['https://github.com/microsoft/tsyringe', 'https://github.com/jeffijoe/awilix', 'https://inversify.io/docs/introduction/getting-started/']) {
      expect(text, source).toContain(source);
    }
    expect(text).toContain('an undeclared boundary is reported with `NEO_TOKEN_BOUNDARY_UNSUPPORTED`');
    expect(text).not.toContain('packages/core/');
  });
});
