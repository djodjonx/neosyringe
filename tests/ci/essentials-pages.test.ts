import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #181 part 1: the Essentials pages Core concepts, Registering services, Factories, Resolving and Splitting the config
// replace Basic Usage and Injection Types.
// #181 part 2: Lifecycles, Async services, Cleaning up and Build-time errors complete the nine Essentials pages.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const PAGES = ['concepts', 'registering', 'factories', 'resolving', 'partials'] as const;
const REMOVED = ['basic-usage', 'injection-types'] as const;

/** The nine Essentials pages, in sidebar order, with the label the sidebar shows. */
const NINE = [
  ['concepts', 'Core concepts'],
  ['registering', 'Registering services'],
  ['factories', 'Factories'],
  ['resolving', 'Resolving'],
  ['lifecycle', 'Lifecycles'],
  ['partials', 'Splitting the config'],
  ['async', 'Async services'],
  ['disposable', 'Cleaning up'],
  ['errors', 'Build-time errors'],
] as const;

/** The four pages of part 2: H1, prose word limit. */
const FOUR = {
  lifecycle: { title: 'Lifecycles', words: 400 },
  async: { title: 'Async services', words: 500 },
  disposable: { title: 'Cleaning up', words: 400 },
  errors: { title: 'Build-time errors', words: 300 },
} as const;
const MAX_WORDS: Record<(typeof PAGES)[number], number> = {
  concepts: 400,
  registering: 600,
  factories: 400,
  resolving: 450,
  partials: 400,
};
/** resolving.md holds at most 300 words outside its receiver section. */
const RESOLVING_WITHOUT_RECEIVER = 300;
const RECEIVER_TITLE = 'Where the build checks `resolve`';

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

function page(name: string): string {
  const text = read(`docs/guide/${name}.md`);
  expect(text, `docs/guide/${name}.md is missing`).not.toBe('');
  return text;
}

/** The 1-based line of the first line that opens a fence or starts with `<<<`, counted from line 1 with the frontmatter. */
function firstCodeBlockLine(markdown: string): number {
  const at = markdown.split('\n').findIndex((text) => /^\s*(`{3,}|~{3,})/.test(text) || text.startsWith('<<<'));
  return at === -1 ? Number.POSITIVE_INFINITY : at + 1;
}

/** The text of the section that starts at the H2 `heading`: up to the next H2, or the end of the page when it is the last. */
function h2Section(markdown: string, heading: string): { before: string; section: string } {
  const start = markdown.indexOf(`\n${heading}`) + 1;
  if (start === 0) return { before: markdown, section: '' };
  const next = markdown.indexOf('\n## ', start + heading.length);
  const end = next === -1 ? markdown.length : next + 1;
  return { before: markdown.slice(0, start) + markdown.slice(end), section: markdown.slice(start, end) };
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

/** The headings of a page outside its fences, as `[level, text]` with the Badge and the backticks kept. */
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

/** The anchor VitePress gives a heading (its `slugify`). */
function slugOf(text: string): string {
  return plainHeading(text)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|;:"'“”‘’<>,.?/]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

/** The H2 and H3 anchors of the page `file` (a path from the repository root). */
function anchorsOf(file: string): string[] {
  return headings(read(file))
    .filter(([level]) => level === 2 || level === 3)
    .map(([, text]) => slugOf(text));
}

/** The `<<< @/../examples/new-api/<file>[#region]` lines of a page. */
function includesOf(markdown: string): { file: string; region: string | undefined }[] {
  return [...markdown.matchAll(/^<<< @\/\.\.\/examples\/new-api\/([\w./-]+?)(?:#([\w-]+))?(?:[\s{]|$)/gm)].map((match) => ({
    file: match[1] ?? '',
    region: match[2],
  }));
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

/** The prose of a page: no frontmatter, no fence, no include line. */
function proseOf(markdown: string): string {
  return markdown.replace(/^```[^\n]*\n[\s\S]*?^```/gm, '').split('\n').filter((line) => !line.startsWith('<<<')).join('\n');
}

describe('Essentials pages (#181)', () => {
  it('each page stays under its word limit', () => {
    for (const name of PAGES) expect(proseWords(page(name)), name).toBeLessThanOrEqual(MAX_WORDS[name]);
    // resolving.md: 300 words outside the receiver section, 450 with it.
    const { before, section } = h2Section(page('resolving'), `## ${RECEIVER_TITLE}`);
    expect(section, 'resolving.md holds the receiver section').not.toBe('');
    expect(proseWords(before), 'resolving.md without its receiver section').toBeLessThanOrEqual(RESOLVING_WITHOUT_RECEIVER);
  });

  it('Registering services shows an abstract class token', () => {
    const shown = includesOf(page('registering'))
      .map((entry) => regionText(entry.file, entry.region))
      .filter((region) => {
        const name = /\babstract class (\w+)/.exec(region)?.[1];
        return name !== undefined && new RegExp(`\\{ token: ${name}, provider: \\w+ \\}`).test(region);
      });
    expect(shown, 'an included region that registers an abstract class as a token').toHaveLength(1);
  });

  it('the type reference shows the Constructor and Token of the source', () => {
    const source = read('packages/neosyringe/src/types.ts');
    const shown = fencedBlocks(read('docs/api/types.md')).map((block) => block.text.trim());
    for (const name of ['Constructor', 'Token']) {
      const declared = new RegExp(`^export (type ${name}<.*;)$`, 'm').exec(source)?.[1];
      expect(declared, `types.ts declares ${name} on one line`).toBeDefined();
      expect(shown, `types.md shows ${name}`).toContain(declared);
    }
  });

  it('first code block at or before line 12', () => {
    for (const name of PAGES) expect(firstCodeBlockLine(page(name)), name).toBeLessThanOrEqual(12);
    // A Mermaid fence counts as a code block: concepts.md opens with its diagram.
    expect(page('concepts')).toMatch(/^```mermaid$/m);
  });

  it('no inline ts fence, includes under examples', () => {
    for (const name of PAGES) {
      const text = page(name);
      const fences = [...text.matchAll(/^\s*(?:`{3,}|~{3,})([^\s`~]*)/gm)].map((match) => (match[1] ?? '').toLowerCase());
      expect(fences.filter((info) => ['ts', 'typescript', 'tsx'].includes(info)), `${name}: an inline TypeScript fence`).toEqual([]);
      const includes = text.split('\n').filter((line) => line.startsWith('<<<'));
      expect(includes.filter((line) => !line.startsWith('<<< @/../examples/')), `${name}: an include outside examples/`).toEqual([]);
    }
  });

  it('one H2 per type and useFactory only in factories', () => {
    const HEADINGS: Record<string, string> = {
      Class: 'registering',
      Interface: 'registering',
      'Explicit provider': 'registering',
      Value: 'registering',
      'Property token': 'registering',
      Factory: 'factories',
    };
    const h2 = (name: string): string[] =>
      page(name).split('\n').filter((line) => line.startsWith('## ')).map((line) => line.slice(3).replace(/ <Badge[^>]*\/>$/, '').trim());
    const found = Object.fromEntries(PAGES.map((name) => [name, h2(name)]));
    for (const [title, home] of Object.entries(HEADINGS)) {
      const where = PAGES.filter((name) => found[name]?.includes(title));
      expect(where, `H2 ${title}`).toEqual([home]);
      expect(found[home]?.filter((entry) => entry === title), `H2 ${title} once`).toHaveLength(1);
    }
    for (const name of PAGES) {
      expect(page(name).includes('useFactory'), `useFactory in ${name}.md`).toBe(name === 'factories');
    }
  });

  it('sidebar lists the nine pages in order', async () => {
    expect(NINE.filter(([name]) => !existsSync(path.join(root, `docs/guide/${name}.md`)))).toEqual([]);
    expect(REMOVED.filter((name) => existsSync(path.join(root, `docs/guide/${name}.md`)))).toEqual([]);
    const config = read('docs/.vitepress/config.ts');
    const bar = await sidebarTrees();
    const guide = bar['/guide/'];
    // The In depth group follows Essentials (#182), Migrating follows In depth (#183).
    const order = (guide ?? []).map((entry) => entry.text);
    expect(order.indexOf('Migrating')).toBe(order.indexOf('In depth') + 1);
    expect(order.indexOf('In depth')).toBe(order.indexOf('Essentials') + 1);
    expect(groupItems(guide, 'Essentials')).toEqual(NINE.map(([name, label]) => [label, `/guide/${name}`]));
    expect(groupItems(guide, 'Migrating').map(([, link]) => link)).toEqual(['/guide/migrate-from-other-di', '/guide/upgrading', '/guide/comparison']);
    // The recipes have a tree of their own (#184), no longer a group of the guide tree.
    const recipes = groupItems(bar['/recipes/'], 'Recipes');
    expect(recipes.map(([, link]) => link)).toEqual(['/recipes/node-http', '/recipes/nestjs', '/recipes/nuxt', '/recipes/production']);
    expect(recipes.map(([, link]) => link)).not.toContain('/guide/disposable');
    expect(config).not.toContain("text: 'Core Concepts'");
    for (const old of REMOVED) expect(config, old).not.toContain(`/guide/${old}'`);
    // The page that the nav item "Basic Usage" linked is an Essentials item.
    expect(groupItems(guide, 'Essentials')).toContainEqual(['Registering services', '/guide/registering']);
    expect(PUBLIC_URLS).toContain('/guide/async');
    expect(PUBLIC_URLS).toContain('/guide/errors');
  });

  it('four pages hold title, limit, early code', () => {
    for (const [name, { title, words }] of Object.entries(FOUR)) {
      const text = page(name);
      expect(/^# (.+)$/m.exec(text)?.[1]?.trim(), `${name}: H1`).toBe(title);
      expect(proseWords(text), `${name}: words`).toBeLessThanOrEqual(words);
      expect(firstCodeBlockLine(text), `${name}: first code block`).toBeLessThanOrEqual(12);
      const fences = fencedBlocks(text).map((block) => block.info.split(/\s/)[0]?.toLowerCase() ?? '');
      expect(fences.filter((info) => ['ts', 'typescript', 'tsx'].includes(info)), `${name}: an inline TypeScript fence`).toEqual([]);
      const includes = text.split('\n').filter((line) => line.startsWith('<<<'));
      expect(includes.filter((line) => !line.startsWith('<<< @/../examples/')), `${name}: an include outside examples/`).toEqual([]);
      expect(headings(text).filter(([level, heading]) => level === 2 && plainHeading(heading) === 'Overview'), `${name}: H2 Overview`).toEqual([]);
      expect(text.includes('useFactory'), `${name}: useFactory`).toBe(false);
    }
    const lifecycle = headings(page('lifecycle')).map(([, heading]) => plainHeading(heading));
    for (const gone of ['Generated Code', 'Scoped Lifecycle with Parent Containers', 'Cancelling an initialization']) {
      expect(lifecycle, `lifecycle.md still has ${gone}`).not.toContain(gone);
    }
    // #182: the section moved from scoped-injections.md into Parent containers.
    const scoped = headings(page('parent-container')).map(([, heading]) => plainHeading(heading));
    expect(scoped, 'the scoped lifecycle section has a home').toContain('Scoped Lifecycle with Parent Containers');
  });

  it('Async services initializes before resolve', () => {
    const text = page('async');
    const includes = includesOf(text);
    expect(includes.map((entry) => entry.file), 'async.md includes async.ts').toContain('async.ts');
    const blocks = [...fencedBlocks(text).map((block) => block.text), ...includes.map((entry) => regionText(entry.file, entry.region))].filter(
      (block) => /\.initialize\(/.test(block) && /\.resolve\(/.test(block),
    );
    expect(blocks.length, 'a block or region that holds initialize and resolve').toBeGreaterThan(0);
    expect(blocks.filter((block) => block.search(/\.resolve\(/) < block.search(/\.initialize\(/))).toEqual([]);
    expect(text).toContain('NEO_NOT_INITIALIZED');
  });

  it('Cleaning up has no Migration, includes using', () => {
    const text = page('disposable');
    expect(headings(text).filter(([, heading]) => plainHeading(heading).startsWith('Migration'))).toEqual([]);
    const regions = includesOf(text).filter((entry) => entry.file === 'disposal.ts').map((entry) => entry.region);
    expect(regions).toContain('using');
    expect(regions).toContain('destroy');
    expect(regionText('disposal.ts', 'using')).toContain('await using');
    expect(text).toContain('`repo, connection`');
    expect(headings(text).map(([, heading]) => plainHeading(heading))).toContain('await using');
  });

  it('Build-time errors names three places and links codes', () => {
    const text = page('errors');
    expect(includesOf(text).map((entry) => `${entry.file}${entry.region === undefined ? '' : `#${entry.region}`}`)).toContain('errors/factory-dependencies.ts');
    expect(fencedBlocks(text).filter((block) => block.info === 'text')).toHaveLength(3);
    const prose = proseOf(text);
    expect(prose).toMatch(/\beditor\b/i);
    expect(prose).toMatch(/\bbuild\b/i);
    expect(prose).toContain('`neosyringe-check`');
    const linked = [...prose.matchAll(/\[[^\]]*(NEO_[A-Z_]+)[^\]]*\]\(\/api\/errors(#[^)]*)?\)/g)].map((match) => match[1]);
    expect(linked.length, 'a NEO code that links /api/errors').toBeGreaterThan(0);
    const bare = prose.replace(/\[[^\]]*\]\(\/api\/errors(#[^)]*)?\)/g, '');
    expect(bare.match(/NEO_[A-Z_]+/g) ?? [], 'a NEO code outside a link to /api/errors').toEqual([]);
    expect(prose).toContain('](/api/errors)');
  });

  it('guide links keep a valid anchor', () => {
    const targets = new Map<string, string[]>(
      [
        'docs/guide/lifecycle.md',
        'docs/guide/disposable.md',
        'docs/guide/async.md',
        'docs/guide/errors.md',
        // #182: the pages that replace async-factories, scoped-injections and states-and-ownership, and the API pages that took their rules.
        'docs/guide/parent-container.md',
        'docs/guide/scopes.md',
        'docs/guide/container-states.md',
        'docs/guide/testing.md',
        'docs/api/errors.md',
        'docs/api/types.md',
        'docs/api/functions.md',
        'docs/api/container.md',
        'docs/api/configuration.md',
        'docs/api/plugin-options.md',
      ].map((file) => [file, anchorsOf(file)]),
    );
    const perTarget = new Map<string, number>();
    const offenders: string[] = [];
    let checked = 0;
    for (const file of markdownFiles(path.join(root, 'docs'))) {
      const relative = path.relative(root, file).split(path.sep).join('/');
      read(relative)
        .split('\n')
        .forEach((line, index) => {
          for (const match of line.matchAll(/\]\(([^)\s]+)\)/g)) {
            const [target = '', fragment] = (match[1] ?? '').split('#');
            if (/^[a-z]+:/.test(target) || target === '') continue;
            const resolved = target.startsWith('/')
              ? path.posix.join('docs', target)
              : path.posix.join(path.posix.dirname(relative), target);
            const withExtension = resolved.endsWith('.md') ? resolved : `${resolved}.md`;
            const anchors = targets.get(withExtension);
            if (anchors === undefined || fragment === undefined) continue;
            checked += 1;
            perTarget.set(withExtension, (perTarget.get(withExtension) ?? 0) + 1);
            if (!anchors.includes(fragment)) offenders.push(`${relative}:${index + 1} ${match[1]}`);
          }
        });
    }
    expect(checked, 'links with a fragment to the pages').toBeGreaterThan(5);
    // Each In depth page is the target of a repointed link with a fragment, and the fragment exists.
    for (const file of ['parent-container', 'scopes', 'container-states', 'testing']) {
      expect(perTarget.get(`docs/guide/${file}.md`) ?? 0, `a link with a fragment to ${file}.md`).toBeGreaterThan(0);
    }
    expect(offenders).toEqual([]);
    // The text of the old Migration section of disposable.md lives in upgrading.md (#183), and the link of disposable.md follows it.
    const upgrading = read('docs/guide/upgrading.md');
    expect(upgrading).not.toBe('');
    expect(upgrading).not.toContain('disposable.md#migration');
    for (const word of ['Symbol.asyncDispose', 'NEO_CONTAINER_BUSY', 'NEO_DISPOSABLE_TRANSIENT_CAPTURED']) expect(upgrading, word).toContain(word);
    expect(read('docs/guide/disposable.md')).toContain('(./upgrading.md)');
    expect(read('docs/guide/disposable.md')).not.toContain('./migration.md');
  });

  it('the two old pages redirect to registering', () => {
    expect(REDIRECTS['/guide/basic-usage']).toBe('/guide/registering');
    expect(REDIRECTS['/guide/injection-types']).toBe('/guide/registering');
  });

  it('no docs page links a removed page', () => {
    const offenders: string[] = [];
    for (const file of markdownFiles(path.join(root, 'docs'))) {
      read(path.relative(root, file))
        .split('\n')
        .forEach((line, index) => {
          for (const match of line.matchAll(/\]\(([^)]*)\)/g)) {
            if (/(^|\/)(basic-usage|injection-types)(\.md)?(#|$)/.test(match[1] ?? '')) offenders.push(`${path.relative(root, file)}:${index + 1} ${match[1]}`);
          }
        });
    }
    expect(offenders).toEqual([]);

    const quickStart = read('docs/guide/quick-start.md');
    expect(quickStart).toContain('(/guide/resolving#where-the-build-checks-resolve)');
    expect(quickStart).toContain('(/guide/registering)');
    const multi = read('docs/guide/multi-containers.md');
    expect(multi).toContain('(./registering.md)');
    expect(multi).toContain('(./partials.md)');
    // The anchor `property-token` comes from the H2 `Property token` of registering.md.
    expect(read('docs/api/errors.md')).toContain('(../guide/registering#property-token)');
    expect(page('registering')).toMatch(/^## Property token$/m);
  });
});
