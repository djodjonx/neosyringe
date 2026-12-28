import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';

// #182: the In depth group lists eleven pages. Part 1 wrote Parent containers, Scopes, Container lifecycle and Testing
// (they replace Scoped Injections, States, Scopes and Ownership and Async factories in depth). Part 2 rewrote Aliases,
// Multi registration, Several containers per file, Profiles and closed mode, Observability, Monorepos and How it works
// (Profiles replaces From Open to Closed, How it works replaces Generated Code).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The eleven pages, in sidebar order: file, H1 and sidebar label, link, prose word limit (at most). */
const ELEVEN = [
  { name: 'parent-container', title: 'Parent containers', link: '/guide/parent-container', words: 600 },
  { name: 'scopes', title: 'Scopes', link: '/guide/scopes', words: 500 },
  { name: 'container-states', title: 'Container lifecycle', link: '/guide/container-states', words: 700 },
  { name: 'aliases', title: 'Aliases', link: '/guide/aliases', words: 300 },
  { name: 'multi', title: 'Multi registration', link: '/guide/multi', words: 300 },
  { name: 'multi-containers', title: 'Several containers per file', link: '/guide/multi-containers', words: 400 },
  { name: 'profiles', title: 'Profiles and closed mode', link: '/guide/profiles', words: 600 },
  { name: 'observability', title: 'Observability', link: '/guide/observability', words: 500 },
  { name: 'testing', title: 'Testing', link: '/guide/testing', words: 500 },
  { name: 'monorepos', title: 'Monorepos', link: '/guide/monorepos', words: 500 },
  { name: 'how-it-works', title: 'How it works', link: '/guide/how-it-works', words: 500 },
] as const;
/** The seven pages of part 2: the first code block, the examples-only rule and the no-Overview rule apply to them. */
const SEVEN = ['aliases', 'multi', 'multi-containers', 'profiles', 'observability', 'monorepos', 'how-it-works'] as const;
const REMOVED = ['scoped-injections', 'states-and-ownership', 'async-factories', 'closed-mode', 'generated-code'] as const;
const NINE = ['concepts', 'registering', 'factories', 'resolving', 'lifecycle', 'partials', 'async', 'disposable', 'errors'];
/** The calls of the test API. A line that holds one must await it. */
const TEST_CALL = /\.(override|overrideMany|clearOverrides)\(/;
/** The grep of the issue: the prose of a page, outside Testing, may not match it. */
const ISSUE_GREP = /\.override\(|overrideMany\(|clearOverrides\(/;
/** Upgrading (#183) includes the two executed files `migration-before.ts` and `migration-after.ts`: both call the test API, and the page shows the change itself. */
const OVERRIDE_EXEMPT = ['upgrading', 'testing'] as const;
const BENCHMARKS = 'https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/';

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

interface SidebarGroup {
  text: string;
  items: { text: string; link: string }[];
}

/** The sidebar of the site by tree (`/guide/`, `/tools/`, `/recipes/`, `/api/`), read from the config that VitePress loads. */
async function sidebarTrees(): Promise<Record<string, SidebarGroup[]>> {
  const { default: config } = await import('../../docs/.vitepress/config');
  return (config as unknown as { themeConfig: { sidebar: Record<string, SidebarGroup[]> } }).themeConfig.sidebar;
}

/** The `[text, link]` pairs of the group `name` of one tree; a missing group fails the test. */
function groupItems(tree: SidebarGroup[] | undefined, name: string): [string, string][] {
  const found = (tree ?? []).find((entry) => entry.text === name);
  expect(found, `the tree has a group "${name}"`).toBeDefined();
  return (found?.items ?? []).map((item) => [item.text, item.link]);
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

/** The `<<< @/../examples/setup/vitest/<file>` lines of a page. */
function vitestIncludesOf(markdown: string): { file: string; line: number }[] {
  return markdown.split('\n').flatMap((text, index) => {
    const match = /^<<< @\/\.\.\/examples\/setup\/vitest\/([\w./-]+?)(?:[\s{]|$)/.exec(text);
    return match ? [{ file: match[1] ?? '', line: index + 1 }] : [];
  });
}

/** What a reader sees as code on a page: its fences, then every included file or region. */
function blocksOf(markdown: string): string[] {
  return [
    ...fencedBlocks(markdown).map((block) => block.text),
    ...includesOf(markdown).map((entry) => regionText(entry.file, entry.region)),
    ...vitestIncludesOf(markdown).map((entry) => read(`examples/setup/vitest/${entry.file}`)),
  ];
}

/** The slug VitePress gives a heading: no Badge, no code marks, lower case, words joined by `-`. */
function slugOf(heading: string): string {
  return plainHeading(heading)
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** The tables of a page outside its fences, as the lines of their header row. */
function tableHeaders(markdown: string): string[] {
  const lines = proseLines(markdown).map((entry: { text: string }) => entry.text);
  return lines.filter((text, index) => text.trimStart().startsWith('|') && /^\s*\|[\s:|-]+\|\s*$/.test(lines[index + 1] ?? '') );
}

describe('In depth pages (#182)', () => {
  it('the eleven pages exist, Tools keeps 3 pages', async () => {
    for (const { name, title } of ELEVEN) {
      const h1 = headings(page(name)).find(([level]) => level === 1);
      expect(plainHeading(h1?.[1] ?? ''), `${name}: H1`).toBe(title);
    }
    expect(REMOVED.filter((name) => existsSync(path.join(root, `docs/guide/${name}.md`)))).toEqual([]);
    const config = read('docs/.vitepress/config.ts');
    const bar = await sidebarTrees();
    const guide = bar['/guide/'];
    expect(groupItems(guide, 'In depth')).toEqual(ELEVEN.map(({ title, link }) => [title, link]));
    // The group sits between Essentials and Migrating.
    const order = (guide ?? []).map((entry) => entry.text);
    expect(order.indexOf('In depth')).toBe(order.indexOf('Essentials') + 1);
    expect(order.indexOf('Migrating')).toBe(order.indexOf('In depth') + 1);
    expect(groupItems(guide, 'Essentials').map(([, link]) => link)).toEqual(NINE.map((name) => `/guide/${name}`));
    // The eleven pages are in no other group: Migrating, Recipes and Tools keep the other items.
    const others = [
      ...groupItems(guide, 'Migrating'),
      ...groupItems(bar['/recipes/'], 'Recipes'),
      ...groupItems(bar['/tools/'], 'Tools'),
    ].map(([, link]) => link);
    for (const { link } of ELEVEN) expect(others, link).not.toContain(link);
    for (const gone of ['closed-mode', 'generated-code']) expect(config, gone).not.toContain(`/guide/${gone}'`);
    expect(others).toEqual(expect.arrayContaining(['/guide/migrate-from-other-di', '/guide/upgrading', '/recipes/node-http', '/recipes/nestjs', '/recipes/nuxt', '/recipes/production', '/tools/editor', '/tools/cli', '/tools/graph']));
    expect(groupItems(bar['/tools/'], 'Tools').map(([, link]) => link)).toEqual(['/tools/editor', '/tools/cli', '/tools/graph']);
    // The page that the nav item "Parent Container" linked is an In depth item.
    expect(groupItems(guide, 'In depth')).toContainEqual(['Parent containers', '/guide/parent-container']);
  });

  it('the eleven pages stay under their word limits', () => {
    for (const { name, words } of ELEVEN) expect(proseWords(page(name)), name).toBeLessThanOrEqual(words);
  });

  it('each first code block of the seven pages is at or before line 12', () => {
    for (const name of SEVEN) expect(firstCodeBlockLine(page(name)), name).toBeLessThanOrEqual(12);
  });

  it('override calls and the mock include live on testing.md only', () => {
    // Upgrading is exempt: it includes the executed before and after files, which call the test API.
    const files = ['docs/guide', 'docs/tools', 'docs/recipes'].flatMap((dir) =>
      readdirSync(path.join(root, dir)).filter((file) => file.endsWith('.md') && !OVERRIDE_EXEMPT.some((name) => file === `${name}.md`)).map((file) => `${dir}/${file}`));
    expect(files.length, 'the scan reads the guide pages and the Tools pages').toBeGreaterThan(28);
    expect(files.filter((file) => file.startsWith('docs/tools/')), 'the scan reads the Tools pages').toHaveLength(3);
    expect(files.filter((file) => file.startsWith('docs/recipes/')), 'the scan reads the Recipes pages').toHaveLength(4);
    for (const file of files) {
      const text = read(file);
      const offenders = blocksOf(text).flatMap((block) => block.split('\n').filter((line) => TEST_CALL.test(line)));
      expect(offenders, `${file}: a block calls the test API`).toEqual([]);
      expect(includesOf(text).filter((entry) => entry.file === 'mock.ts'), `${file}: includes mock.ts`).toEqual([]);
      const prose = proseLines(text).filter((entry: { text: string }) => ISSUE_GREP.test(entry.text)).map((entry: { line: number }) => entry.line);
      expect(prose, `${file}: a prose line matches the grep of the issue`).toEqual([]);
    }
    const testing = page('testing');
    expect(includesOf(testing).map((entry) => entry.file), 'testing.md includes mock.ts').toContain('mock.ts');
    const calls = blocksOf(testing).join('\n');
    for (const call of ['override', 'overrideMany', 'clearOverrides']) expect(calls, `testing.md shows ${call}`).toContain(`.${call}(`);
    expect(includesOf(testing).map((entry) => entry.file), 'testing.md shows the override of an alias').toContain('alias-override.ts');
    expect(REMOVED.filter((name) => existsSync(path.join(root, `docs/guide/${name}.md`))), 'a removed page still holds override blocks').toEqual([]);
  });

  it('Testing opens with the Vitest config and says the option beside it', () => {
    for (const file of ['vitest.config.ts', 'container.ts', 'service.test.ts']) {
      expect(read(`examples/setup/vitest/${file}`), `examples/setup/vitest/${file} exists`).not.toBe('');
    }
    const text = page('testing');
    const lines = text.split('\n');
    // The config, the container, then the first test: the first code of the page.
    const includes = vitestIncludesOf(text);
    expect(includes.map((entry) => entry.file)).toEqual(['vitest.config.ts', 'tsconfig.json', 'container.ts', 'service.test.ts']);
    const [config, , container, test] = includes;
    expect(config?.line, 'the config is at or before line 12').toBeLessThanOrEqual(12);
    expect(firstCodeBlockLine(text), 'the config is the first block').toBe(config?.line);
    expect(includesOf(text).filter((entry) => entry.line < (test?.line ?? 0)), 'no other include before the first test').toEqual([]);
    // The option is explained beside the config, before the container.
    const beside = lines.slice(0, (container?.line ?? 1) - 1).join('\n');
    for (const word of ['`testOverrides: true`', '`NEO_TEST_API_DISABLED`', '`project`', 'tsconfig']) expect(beside, `beside the config: ${word}`).toContain(word);
    // The first test awaits its override and its reset.
    const opening = read(`examples/setup/vitest/${test?.file}`);
    expect(opening, 'the first test awaits an override').toMatch(/\bawait\b[^\n]*\.override\(/);
    expect(opening, 'the first test awaits the reset').toMatch(/\bawait\b[^\n]*\.clearOverrides\(/);

    // The smallest test of testing.ts left the page: the reset block says what its names are.
    expect(includesOf(text).filter((entry) => entry.region === 'smallest'), 'the include of #smallest').toEqual([]);
    const reset = includesOf(text).find((entry) => entry.region === 'reset');
    expect(reset, 'the page includes testing.ts#reset').toBeDefined();
    const above = lines.slice(0, (reset?.line ?? 1) - 1).join('\n');
    const intro = above.slice(above.lastIndexOf('\n## '));
    for (const word of ['`mailer`', '`sms`', '`container`', 'interface tokens']) expect(intro, `before #reset: ${word}`).toContain(word);
  });

  it('Testing says Jest is not supported and names Vitest', () => {
    expect(page('testing')).toMatch(/Jest is not supported\b[^\n]*\bVitest\b/);
  });

  it('Testing shows disposable, async service, awaited overrides', () => {
    const text = page('testing');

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
    for (const word of ['testOverrides: true', 'overrideMany', 'clearOverrides', 'NEO_TEST_API_DISABLED', 'NEO_OVERRIDE_DUPLICATE', 'NEO_OVERRIDE_MULTI_UNSUPPORTED', 'NEO_OVERRIDE_ALIAS_UNSUPPORTED', 'NEO_CONTAINER_BUSY']) {
      expect(text, `testing.md names ${word}`).toContain(word);
    }
  });

  it('five redirects, 88 paths in public-urls, new and old paths', () => {
    expect(REDIRECTS['/guide/scoped-injections']).toBe('/guide/parent-container');
    expect(REDIRECTS['/guide/states-and-ownership']).toBe('/guide/container-states');
    expect(REDIRECTS['/guide/async-factories']).toBe('/guide/container-states');
    expect(REDIRECTS['/guide/closed-mode']).toBe('/guide/profiles');
    expect(REDIRECTS['/guide/generated-code']).toBe('/guide/how-it-works');
    // The old paths stay public through the redirects, the new ones are sources: 66 + 3 + 2, Upgrading (#183) is one more, Migrate and Comparison (#183) two more, the Tools pages (#184) four more, and the Recipes pages (#184) four more, and the Container API page one more, and the Plugin options and Compatibility pages two more, and the Bun and Deno setup pages two more, and the Development tools page one more.
    expect(PUBLIC_URLS.filter((url) => !url.includes('#'))).toHaveLength(88);
    for (const url of ['/guide/scopes', '/guide/container-states', '/guide/testing', '/guide/multi', '/guide/how-it-works']) expect(PUBLIC_URLS, url).toContain(url);
    for (const url of ['/guide/scoped-injections', '/guide/states-and-ownership', '/guide/async-factories', '/guide/closed-mode', '/guide/generated-code']) {
      expect(PUBLIC_URLS, url).toContain(url);
    }
  });

  it('no scanned file links a removed page or a removed anchor', () => {
    const removed = /(scoped-injections|states-and-ownership|async-factories|guide\/closed-mode|guide\/generated-code|closed-mode\.md|generated-code\.md)/;
    const offenders: string[] = [];
    const pages = new Map<string, Set<string>>();
    for (const { name } of ELEVEN) pages.set(name, new Set(headings(read(`docs/guide/${name}.md`)).filter(([level]) => level >= 2).map(([, text]) => slugOf(text))));
    const scan = (file: string, only?: RegExp): void => {
      read(file)
        .split('\n')
        .forEach((line, index) => {
          const hits = only === undefined ? (removed.test(line) ? [line] : []) : [...line.matchAll(only)].map((match) => match[1] ?? '').filter((target) => removed.test(target));
          if (hits.length > 0) offenders.push(`${file}:${index + 1}`);
          if (only === undefined) return;
          // An anchor of one of the eleven pages must be a heading of that page as it is now.
          for (const match of line.matchAll(only)) {
            const [target = '', anchor] = (match[1] ?? '').split('#');
            if (anchor === undefined || /^[a-z]+:/.test(target)) continue;
            const name = target === '' ? path.basename(file, '.md') : path.basename(target.replace(/\.md$/, ''));
            const known = pages.get(name);
            if (known !== undefined && /^(|.*\/guide\/|\.\/|\.\.\/guide\/)[\w-]*(\.md)?$/.test(target) && !known.has(anchor)) offenders.push(`${file}:${index + 1} #${anchor}`);
          }
        });
    };
    const docs = [...markdownFiles(path.join(root, 'docs/guide')), ...markdownFiles(path.join(root, 'docs/api')), ...markdownFiles(path.join(root, 'docs/tools')), ...markdownFiles(path.join(root, 'docs/recipes')), path.join(root, 'docs/index.md'), ...markdownFiles(path.join(root, 'contributing'))];
    for (const file of docs) scan(path.relative(root, file), /\]\(([^)]*)\)/g);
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

  it('the seven pages: no Overview, no inline ts, examples includes only', () => {
    for (const name of SEVEN) {
      const text = page(name);
      expect(headings(text).filter(([level, heading]) => level === 2 && plainHeading(heading) === 'Overview'), `${name}: H2 Overview`).toEqual([]);
      const includes = text.split('\n').filter((line) => line.startsWith('<<<'));
      expect(includes.filter((line) => !line.startsWith('<<< @/../examples/')), `${name}: an include outside examples/`).toEqual([]);
      const inline = fencedBlocks(text).filter((block) => ['ts', 'typescript', 'tsx'].includes(block.info.split(/\s/)[0]?.toLowerCase() ?? ''));
      expect(inline.map((block) => block.text.split('\n')[0]), `${name}: an inline TypeScript fence`).toEqual([]);
    }
    // Part 1: the CLI test reads the Error Messages section of Parent containers: its first fence is the quoted message.
    const parent = page('parent-container');
    expect(parent).toMatch(/^## Error Messages$/m);
    const section = parent.slice(parent.indexOf('\n## Error Messages\n'));
    expect(fencedBlocks(section)[0]?.info).toBe('text');
  });

  it('Profiles has no size table and one benchmarks link', () => {
    const text = page('profiles');
    expect(tableHeaders(text).filter((header) => /bytes|\bsize\b|\braw\b|gzip|brotli|minified/i.test(header)), 'a table of sizes').toEqual([]);
    expect(tableHeaders(text).length, 'the profiles table stays').toBeGreaterThan(0);
    const links = [...text.matchAll(/\]\(([^)]*)\)/g)].map((match) => match[1] ?? '').filter((target) => target.startsWith(BENCHMARKS));
    expect(links, 'one link to the benchmarks').toHaveLength(1);
  });

  it('Profiles holds the closed mode rules and no measurement prose', () => {
    const text = page('profiles');
    expect(text).toContain('An open container keeps every registration');
    expect(text).toContain('<<< @/../examples/new-api/closed.ts');
    expect(text).toContain('<<< @/../examples/new-api/closed-parent.ts');
    expect(text).toContain('<<< @/../examples/new-api/profiles.ts');
    for (const gone of ['measure-t17-size', '2026-11-06', 'measure-chunk-split']) expect(text, `profiles.md names ${gone}`).not.toContain(gone);
    expect(text).not.toMatch(/different feature set/i);
    // The measurement text lives on the benchmark page, which the page links.
    expect(read('contributing/benchmarks/chunk-split-size.md')).toContain('node scripts/measure-t17-size.mjs');
  });
});
