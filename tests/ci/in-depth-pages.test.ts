import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #182 part 1: the In depth pages Parent containers, Scopes, Container lifecycle and Testing replace
// Scoped Injections, States, Scopes and Ownership and Async factories in depth.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The four pages, in sidebar order: file, H1, sidebar label, prose word limit (at most). */
const FOUR = [
  { name: 'parent-container', title: 'Parent containers', words: 600 },
  { name: 'scopes', title: 'Scopes', words: 500 },
  { name: 'container-states', title: 'Container lifecycle', words: 700 },
  { name: 'testing', title: 'Testing', words: 500 },
] as const;
const REMOVED = ['scoped-injections', 'states-and-ownership', 'async-factories'] as const;
const NINE = ['concepts', 'registering', 'factories', 'resolving', 'lifecycle', 'partials', 'async', 'disposable', 'errors'];
/** The pages that may not call `.override(` or include `mock.ts`: the three that are not Testing. */
const NOT_TESTING = ['parent-container', 'scopes', 'container-states'] as const;
/** The calls of the test API. A line that holds one must await it. */
const TEST_CALL = /\.(override|overrideMany|clearOverrides)\(/;

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

function page(name: string): string {
  const text = read(`docs/guide/${name}.md`);
  expect(text, `docs/guide/${name}.md is missing`).not.toBe('');
  return text;
}

/** The 1-based line of the first line that opens a fence or starts with `<<<`, counted from line 1. */
function firstCodeBlockLine(markdown: string): number {
  const at = markdown.split('\n').findIndex((text) => /^\s*(`{3,}|~{3,})/.test(text) || text.startsWith('<<<'));
  return at === -1 ? Number.POSITIVE_INFINITY : at + 1;
}

function markdownFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.vitepress' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...markdownFiles(full));
    else if (entry.name.endsWith('.md')) found.push(full);
  }
  return found;
}

/** The `[text, link]` pairs of the sidebar group that starts at `from` and stops at `to`. */
function sidebarItems(config: string, from: string, to: string): [string, string][] {
  const start = config.indexOf(`text: '${from}'`);
  const end = config.indexOf(`text: '${to}'`, start + 1);
  expect(start, `the sidebar has a group "${from}"`).toBeGreaterThanOrEqual(0);
  expect(end, `the sidebar has a group "${to}" after "${from}"`).toBeGreaterThan(start);
  return [...config.slice(start, end).matchAll(/\{ text: '([^']+)', link: '([^']+)' \}/g)].map((match) => [match[1] ?? '', match[2] ?? '']);
}

/** The headings of a page outside its fences, as `[level, text]`. */
function headings(markdown: string): [number, string][] {
  const found: [number, string][] = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^(#{1,6}) (.*)$/.exec(line);
    if (match) found.push([(match[1] ?? '').length, (match[2] ?? '').trim()]);
  }
  return found;
}

/** The text of a heading as a reader sees it: no Badge, no backticks. */
function plainHeading(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/`/g, '').trim();
}

/** The `<<< @/../examples/new-api/<file>[#region]` lines of a page. */
function includesOf(markdown: string): { file: string; region: string | undefined; line: number }[] {
  return markdown.split('\n').flatMap((text, index) => {
    const match = /^<<< @\/\.\.\/examples\/new-api\/([\w./-]+?)(?:#([\w-]+))?(?:[\s{]|$)/.exec(text);
    return match ? [{ file: match[1] ?? '', region: match[2], line: index + 1 }] : [];
  });
}

/** The lines between `// #region name` and `// #endregion name` of an example, or the whole file without a region. */
function regionText(file: string, region: string | undefined): string {
  const text = read(`examples/new-api/${file}`);
  expect(text, `examples/new-api/${file} is missing`).not.toBe('');
  if (region === undefined) return text;
  const lines = text.split('\n');
  const from = lines.findIndex((line) => line.trim() === `// #region ${region}`);
  const to = lines.findIndex((line) => line.trim() === `// #endregion ${region}`);
  expect(from, `examples/new-api/${file} has the region ${region}`).toBeGreaterThanOrEqual(0);
  expect(to, `examples/new-api/${file} closes the region ${region}`).toBeGreaterThan(from);
  return lines.slice(from + 1, to).join('\n');
}

function fencedBlocks(markdown: string): { info: string; text: string }[] {
  return [...markdown.matchAll(/^```([^\n]*)\n([\s\S]*?)^```/gm)].map((match) => ({ info: (match[1] ?? '').trim(), text: match[2] ?? '' }));
}

/** What a reader sees as code on a page: its fences, then every included file or region. */
function blocksOf(markdown: string): string[] {
  return [...fencedBlocks(markdown).map((block) => block.text), ...includesOf(markdown).map((entry) => regionText(entry.file, entry.region))];
}

describe('In depth pages (#182 part 1)', () => {
  it('the four pages exist, the group In depth lists them', () => {
    for (const { name, title } of FOUR) {
      const h1 = headings(page(name)).find(([level]) => level === 1);
      expect(plainHeading(h1?.[1] ?? ''), `${name}: H1`).toBe(title);
    }
    expect(REMOVED.filter((name) => existsSync(path.join(root, `docs/guide/${name}.md`)))).toEqual([]);
    const config = read('docs/.vitepress/config.ts');
    expect(sidebarItems(config, 'In depth', 'Advanced')).toEqual([
      ['Parent containers', '/guide/parent-container'],
      ['Scopes', '/guide/scopes'],
      ['Container lifecycle', '/guide/container-states'],
      ['Testing', '/guide/testing'],
    ]);
    // The group sits between Essentials and Advanced.
    expect(sidebarItems(config, 'Essentials', 'In depth').map(([, link]) => link)).toEqual(NINE.map((name) => `/guide/${name}`));
    const advanced = sidebarItems(config, 'Advanced', 'Tools').map(([, link]) => link);
    for (const gone of ['scoped-injections', 'states-and-ownership', 'async-factories', 'parent-container']) {
      expect(advanced, gone).not.toContain(`/guide/${gone}`);
    }
    expect(advanced.slice(0, 2)).toEqual(['/guide/aliases', '/guide/multi-containers']);
    // The nav item keeps its link.
    expect(config).toContain("{ text: 'Parent Container', link: '/guide/parent-container' }");
  });

  it('the four pages stay under their word limits', () => {
    for (const { name, words } of FOUR) expect(proseWords(page(name)), name).toBeLessThanOrEqual(words);
  });

  it('each first code block is at or before line 12', () => {
    for (const { name } of FOUR) expect(firstCodeBlockLine(page(name)), name).toBeLessThanOrEqual(12);
  });

  it('override blocks live only on testing.md', () => {
    for (const name of NOT_TESTING) {
      const text = page(name);
      const offenders = blocksOf(text).flatMap((block) => block.split('\n').filter((line) => TEST_CALL.test(line)));
      expect(offenders, `${name}: a block calls the test API`).toEqual([]);
      expect(includesOf(text).filter((entry) => entry.file === 'mock.ts'), `${name}: includes mock.ts`).toEqual([]);
    }
    const testing = page('testing');
    expect(includesOf(testing).map((entry) => entry.file), 'testing.md includes mock.ts').toContain('mock.ts');
    const calls = blocksOf(testing).join('\n');
    for (const call of ['override', 'overrideMany', 'clearOverrides']) expect(calls, `testing.md shows ${call}`).toContain(`.${call}(`);
    expect(REMOVED.filter((name) => existsSync(path.join(root, `docs/guide/${name}.md`))), 'a removed page still holds override blocks').toEqual([]);
  });

  it('Testing shows disposable, async service, awaited overrides', () => {
    const text = page('testing');
    const includes = includesOf(text);
    // It opens with an included example: a testOverrides build, one awaited override.
    const first = includes[0];
    expect(first?.line, 'the first include of testing.md is at or before line 12').toBeLessThanOrEqual(12);
    expect(firstCodeBlockLine(text), 'testing.md opens with an include').toBe(first?.line);
    const opening = regionText(first?.file ?? '', first?.region);
    expect(opening, 'the opening example awaits').toMatch(/\bawait\b/);
    expect(opening, 'the opening example overrides').toMatch(/\.override\(/);

    const blocks = blocksOf(text);
    // Every call of the test API in a fence or an included region (a file without a region counts whole) is awaited.
    const unawaited = blocks.flatMap((block) => block.split('\n').filter((line) => TEST_CALL.test(line) && !/\bawait\b[^\n]*\.(override|overrideMany|clearOverrides)\(/.test(line)));
    expect(unawaited).toEqual([]);
    for (const call of ['override', 'overrideMany', 'clearOverrides']) {
      expect(blocks.some((block) => new RegExp(`\\bawait\\b[^\\n]*\\.${call}\\(`).test(block)), `an awaited ${call}`).toBe(true);
    }
    // A disposable block and, in another block, an async service block.
    const disposable = blocks.findIndex((block) => /Symbol\.asyncDispose|await using|\.dispose\(/.test(block));
    const asyncService = blocks.findIndex((block, index) => index !== disposable && /\.initialize\(/.test(block));
    expect(disposable, 'a block tests a disposable').toBeGreaterThanOrEqual(0);
    expect(asyncService, 'another block tests an async service').toBeGreaterThanOrEqual(0);
    for (const word of ['testOverrides: true', 'overrideMany', 'clearOverrides', 'NEO_TEST_API_DISABLED']) {
      expect(text, `testing.md names ${word}`).toContain(word);
    }
  });

  it('three redirects, public-urls new and old paths', () => {
    expect(REDIRECTS['/guide/scoped-injections']).toBe('/guide/parent-container');
    expect(REDIRECTS['/guide/states-and-ownership']).toBe('/guide/container-states');
    expect(REDIRECTS['/guide/async-factories']).toBe('/guide/container-states');
    // The old paths stay public through the redirects, the new ones are sources: 66 + 3.
    expect(PUBLIC_URLS).toHaveLength(69);
    for (const url of ['/guide/scopes', '/guide/container-states', '/guide/testing']) expect(PUBLIC_URLS, url).toContain(url);
    for (const url of ['/guide/scoped-injections', '/guide/states-and-ownership', '/guide/async-factories']) expect(PUBLIC_URLS, url).toContain(url);
  });

  it('no scanned file links a removed page', () => {
    const removed = /(scoped-injections|states-and-ownership|async-factories)/;
    const offenders: string[] = [];
    const scan = (file: string, only?: RegExp): void => {
      read(file)
        .split('\n')
        .forEach((line, index) => {
          const hits = only === undefined ? (removed.test(line) ? [line] : []) : [...line.matchAll(only)].map((match) => match[1] ?? '').filter((target) => removed.test(target));
          if (hits.length > 0) offenders.push(`${file}:${index + 1}`);
        });
    };
    for (const file of [...markdownFiles(path.join(root, 'docs/guide')), ...markdownFiles(path.join(root, 'docs/api'))]) {
      scan(path.relative(root, file), /\]\(([^)]*)\)/g);
    }
    // Everything else that cites a removed page names it by path or URL: any mention counts.
    for (const file of [
      'contributing/release/qualification.md',
      'packages/core/tests/generator/f-composition-runtime.test.ts',
      'packages/core/tests/helpers/f-composition-model.ts',
      'tests/e2e/t12-integration-composition.test.ts',
    ]) {
      scan(file);
    }
    expect(offenders).toEqual([]);
  });

  it('no Overview, no inline ts, examples includes only', () => {
    for (const { name } of FOUR) {
      const text = page(name);
      expect(headings(text).filter(([level, heading]) => level === 2 && plainHeading(heading) === 'Overview'), `${name}: H2 Overview`).toEqual([]);
      const includes = text.split('\n').filter((line) => line.startsWith('<<<'));
      expect(includes.filter((line) => !line.startsWith('<<< @/../examples/')), `${name}: an include outside examples/`).toEqual([]);
      // The only ts fences: the two blocks the CLI test runs (`// Duplicate!` and `scoped: true  // ✅`) on parent-container.
      const inline = fencedBlocks(text).filter((block) => ['ts', 'typescript', 'tsx'].includes(block.info.split(/\s/)[0]?.toLowerCase() ?? ''));
      const allowed = name === 'parent-container' ? inline.filter((block) => block.text.includes('// Duplicate!') || block.text.includes('scoped: true  // ✅')) : [];
      expect(inline.filter((block) => !allowed.includes(block)).map((block) => block.text.split('\n')[0]), `${name}: an inline TypeScript fence`).toEqual([]);
    }
    // The CLI test reads the Error Messages section: its first fence is the quoted message, a text fence.
    const parent = page('parent-container');
    expect(parent).toMatch(/^## Error Messages$/m);
    const section = parent.slice(parent.indexOf('\n## Error Messages\n'));
    expect(fencedBlocks(section)[0]?.info).toBe('text');
    expect(fencedBlocks(parent).filter((block) => block.text.includes('// Duplicate!'))).toHaveLength(1);
    expect(fencedBlocks(parent).filter((block) => block.text.includes('scoped: true  // ✅'))).toHaveLength(1);
  });
});
