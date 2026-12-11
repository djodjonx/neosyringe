import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #181 part 1: the Essentials pages Core concepts, Registering services, Factories, Resolving and Splitting the config
// replace Basic Usage and Injection Types.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const PAGES = ['concepts', 'registering', 'factories', 'resolving', 'partials'] as const;
const REMOVED = ['basic-usage', 'injection-types'] as const;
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

/** The `link: '...'` values of the sidebar group that starts at `from` and stops at `to` in the VitePress config. */
function sidebarLinks(config: string, from: string, to: string): string[] {
  const start = config.indexOf(`text: '${from}'`);
  const end = config.indexOf(`text: '${to}'`, start + 1);
  expect(start, `the sidebar has a group "${from}"`).toBeGreaterThanOrEqual(0);
  expect(end, `the sidebar has a group "${to}" after "${from}"`).toBeGreaterThan(start);
  return [...config.slice(start, end).matchAll(/link: '([^']+)'/g)].map((match) => match[1] ?? '');
}

describe('Essentials pages (#181)', () => {
  it('the five pages exist and the two old pages do not', () => {
    expect(PAGES.filter((name) => !existsSync(path.join(root, `docs/guide/${name}.md`)))).toEqual([]);
    expect(REMOVED.filter((name) => existsSync(path.join(root, `docs/guide/${name}.md`)))).toEqual([]);
  });

  it('each page stays under its word limit', () => {
    for (const name of PAGES) expect(proseWords(page(name)), name).toBeLessThanOrEqual(MAX_WORDS[name]);
    // resolving.md: 300 words outside the receiver section, 450 with it.
    const { before, section } = h2Section(page('resolving'), `## ${RECEIVER_TITLE}`);
    expect(section, 'resolving.md holds the receiver section').not.toBe('');
    expect(proseWords(before), 'resolving.md without its receiver section').toBeLessThanOrEqual(RESOLVING_WITHOUT_RECEIVER);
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

  it('sidebar, Advanced and nav hold the new order', () => {
    const config = read('docs/.vitepress/config.ts');
    expect(sidebarLinks(config, 'Essentials', 'Advanced')).toEqual([
      '/guide/concepts',
      '/guide/registering',
      '/guide/factories',
      '/guide/resolving',
      '/guide/lifecycle',
      '/guide/partials',
    ]);
    expect(sidebarLinks(config, 'Advanced', 'Tools').slice(0, 4)).toEqual([
      '/guide/aliases',
      '/guide/scoped-injections',
      '/guide/states-and-ownership',
      '/guide/parent-container',
    ]);
    expect(config).not.toContain("text: 'Core Concepts'");
    for (const old of REMOVED) expect(config, old).not.toContain(`/guide/${old}'`);
    expect(config).toContain("{ text: 'Basic Usage', link: '/guide/registering' }");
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
