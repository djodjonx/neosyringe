import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';

// Part 1 of 3 of the API reference: every export of the package entry has one entry in `functions.md`, `container.md` or
// `types.md`. Functions and container types follow one template: Type, Details, Example, See also.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENTRY = 'packages/neosyringe/src/index.ts';
const PAGES = ['docs/api/functions.md', 'docs/api/container.md', 'docs/api/types.md'] as const;

const SIX = ['defineBuilderConfig', 'definePartialConfig', 'useInterface', 'useProperty', 'declareContainerTokens', 'observationChannel'];
const CONTAINER_TYPES = ['Container', 'CoreContainer', 'AsyncContainer', 'ContainerTemplate', 'BoundContainer', 'InitializeOptions', 'AbortSignalLike'];

let scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
  scratch = [];
});

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The names the entry file of the package at `repo` exports, read by the TypeScript checker. */
function exportsOf(repo: string): string[] {
  const entry = path.join(repo, ENTRY);
  const program = ts.createProgram([entry], {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  expect(symbol, 'the entry file is a module').toBeDefined();
  return checker.getExportsOfModule(symbol!).map((one) => one.getName()).sort();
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

/** The H2 and H3 anchors of a page. */
function anchorsOf(markdown: string): string[] {
  return headings(markdown)
    .filter(([level]) => level === 2 || level === 3)
    .map(([, text]) => slugOf(text));
}

/** The H2 sections of a page outside its fences: the plain heading and the text under it, up to the next H2. */
function sections(markdown: string): { title: string; body: string }[] {
  const found: { title: string; body: string[] }[] = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^## (.*)$/.exec(line);
    if (match) found.push({ title: plainHeading(match[1] ?? ''), body: [] });
    else found.at(-1)?.body.push(line);
  }
  return found.map((entry) => ({ title: entry.title, body: entry.body.join('\n') }));
}

/** Where each export has an entry: an H2 that is its name, or names joined by ` and `, or a row of `## Helper types`. */
function entriesOf(pages: Readonly<Record<string, string>>): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const add = (name: string, place: string): void => {
    found.set(name, [...(found.get(name) ?? []), place]);
  };
  for (const [file, markdown] of Object.entries(pages)) {
    for (const { title, body } of sections(markdown)) {
      if (title === 'Helper types') {
        for (const row of body.matchAll(/^\|\s*`([A-Za-z_$][\w$]*)`\s*\|/gm)) add(row[1] ?? '', `${file} row`);
      } else {
        for (const name of title.split(' and ')) if (/^[A-Za-z_$][\w$]*$/.test(name)) add(name, `${file} ## ${title}`);
      }
    }
  }
  return found;
}

/** One line per export with no entry, or with more than one, naming it. */
function problemsOf(names: readonly string[], pages: Readonly<Record<string, string>>): string[] {
  const entries = entriesOf(pages);
  return names.flatMap((name) => {
    const places = entries.get(name) ?? [];
    if (places.length === 0) return [`${name}: no entry`];
    if (places.length > 1) return [`${name}: ${places.length} entries (${places.join(', ')})`];
    return [];
  });
}

function pages(): Record<string, string> {
  return Object.fromEntries(PAGES.map((file) => [file, read(file)]));
}

function copyOfSources(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'api-reference-'));
  scratch.push(dir);
  cpSync(path.join(root, 'packages/neosyringe/src'), path.join(dir, 'packages/neosyringe/src'), { recursive: true });
  return dir;
}

describe('API reference', () => {
  it('every export of the package entry has one entry in the API pages', () => {
    const names = exportsOf(root);
    expect(names.length, 'exports of the entry file').toBeGreaterThan(40);
    expect(problemsOf(names, pages())).toEqual([]);
  });

  it('an export without an entry fails and is named', () => {
    const dir = copyOfSources();
    writeFileSync(path.join(dir, 'packages/neosyringe/src/types.ts'), `${read('packages/neosyringe/src/types.ts')}\nexport type OneMoreExport = string;\n`);
    expect(problemsOf(exportsOf(dir), pages())).toEqual(['OneMoreExport: no entry']);
  });

  it('an export with two entries fails and is named', () => {
    const twice = { ...pages(), 'docs/api/types.md': `${read('docs/api/types.md')}\n## Lifecycle\n\nAgain.\n` };
    expect(problemsOf(exportsOf(root), twice)).toEqual(['Lifecycle: 2 entries (docs/api/types.md ## Lifecycle, docs/api/types.md ## Lifecycle)']);
    const row = { ...pages(), 'docs/api/types.md': `${read('docs/api/types.md')}\n## Helper types\n\n| Name | Meaning |\n|---|---|\n| \`Lifecycle\` | Again. |\n` };
    expect(problemsOf(exportsOf(root), row)).toEqual(['Lifecycle: 2 entries (docs/api/types.md ## Lifecycle, docs/api/types.md row)']);
  });

  it('functions.md lists the six functions, defineBuilderConfig first', () => {
    const titles = sections(read('docs/api/functions.md')).map((entry) => entry.title);
    expect(titles[0]).toBe('defineBuilderConfig');
    expect([...titles].sort()).toEqual([...SIX].sort());
    expect(read('docs/api/functions.md')).not.toContain('Container.resolve');
  });

  it('each export entry of functions.md and container.md follows the template', () => {
    const names = new Set(exportsOf(root));
    const problems: string[] = [];
    let checked = 0;
    for (const file of ['docs/api/functions.md', 'docs/api/container.md']) {
      for (const { title, body } of sections(read(file))) {
        if (!title.split(' and ').every((name) => names.has(name))) continue;
        checked += 1;
        const lines = body.split('\n');
        const at = (line: string): number => lines.findIndex((text) => text.trim() === line);
        const order = ['**Type**', '**Details**', '**Example**', '**See also**'].map(at);
        if (order.some((index) => index === -1) || order.some((index, i) => i > 0 && index < (order[i - 1] ?? 0))) {
          problems.push(`${file} ## ${title}: **Type**, **Details**, **Example**, **See also** are not all there in this order`);
          continue;
        }
        const fence = lines.slice((order[0] ?? 0) + 1).find((text) => text.trim() !== '');
        if (fence?.trim() !== '```ts') problems.push(`${file} ## ${title}: **Type** is not followed by a \`ts\` fence`);
      }
    }
    expect(checked, 'export entries checked').toBe(10);
    expect(problems).toEqual([]);
  });

  it('container.md is the Container API page with its seven types', () => {
    const text = read('docs/api/container.md');
    expect(text.split('\n')[0]).toBe('# Container API');
    const covered = sections(text).flatMap((entry) => entry.title.split(' and '));
    expect(CONTAINER_TYPES.filter((name) => !covered.includes(name))).toEqual([]);
  });

  it('the sidebar lists Container API after Functions and PUBLIC_URLS holds it', () => {
    const config = read('docs/.vitepress/config.ts');
    const start = config.indexOf('const apiSidebar');
    const items = [...config.slice(start, config.indexOf('export default', start)).matchAll(/\{ text: '([^']+)', link: '([^']+)' \}/g)].map((match) => [match[1], match[2]]);
    const at = items.findIndex(([, link]) => link === '/api/functions');
    expect(at, 'Functions is in the API sidebar').toBeGreaterThanOrEqual(0);
    expect(items[at + 1]).toEqual(['Container API', '/api/container']);
    expect(PUBLIC_URLS).toContain('/api/container');
  });

  it('docs links to the functions and container pages keep a valid anchor', () => {
    const anchors = new Map(['functions', 'container', 'types'].map((page) => [page, anchorsOf(read(`docs/api/${page}.md`))]));
    const offenders: string[] = [];
    const perPage = new Map<string, number>();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.vitepress' || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.md')) {
          const relative = path.relative(root, full).split(path.sep).join('/');
          const inApi = relative.startsWith('docs/api/') ? relative.slice('docs/api/'.length, -'.md'.length) : undefined;
          readFileSync(full, 'utf8').split('\n').forEach((line, index) => {
            for (const match of line.matchAll(/\]\((?:\/api\/|\.\/)?(functions|container|types)?#([^)\s]+)\)/g)) {
              const page = match[1] ?? inApi;
              const fragment = match[2];
              if (page === undefined || fragment === undefined || !anchors.has(page)) continue;
              perPage.set(page, (perPage.get(page) ?? 0) + 1);
              if (!anchors.get(page)!.includes(fragment)) offenders.push(`${relative}:${index + 1} ${page}#${fragment}`);
            }
          });
        }
      }
    };
    walk(path.join(root, 'docs'));
    expect(perPage.get('functions') ?? 0, 'a link with a fragment to functions.md').toBeGreaterThan(0);
    expect(perPage.get('container') ?? 0, 'a link with a fragment to container.md').toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });

  it('the site URLs of contributing resolve to a heading of the API pages', () => {
    const anchors = new Map(['functions', 'container', 'types', 'configuration', 'errors'].map((page) => [page, anchorsOf(read(`docs/api/${page}.md`))]));
    const offenders: string[] = [];
    const seen: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.md')) {
          const relative = path.relative(root, full).split(path.sep).join('/');
          for (const match of readFileSync(full, 'utf8').matchAll(/https:\/\/djodjonx\.github\.io\/neosyringe\/api\/([a-z]+)(?:#([\w-]+))?/g)) {
            seen.push(`${match[1]}`);
            const known = anchors.get(match[1] ?? '');
            if (match[2] !== undefined && !(known ?? []).includes(match[2])) offenders.push(`${relative} ${match[1]}#${match[2]}`);
          }
        }
      }
    };
    walk(path.join(root, 'contributing'));
    expect(seen.length, 'site URLs of the API pages in contributing').toBeGreaterThan(0);
    expect(seen, 'a site URL of the container page in contributing').toContain('container');
    expect(offenders).toEqual([]);
  });

  it('the API links of the examples markdown resolve to a heading', () => {
    const offenders: string[] = [];
    let checked = 0;
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.md')) {
          const relative = path.relative(root, full).split(path.sep).join('/');
          for (const match of readFileSync(full, 'utf8').matchAll(/\]\(([^)\s#]+)#([\w-]+)\)/g)) {
            const target = match[1] ?? '';
            const site = /^https:\/\/djodjonx\.github\.io\/neosyringe\/api\/([a-z]+)$/.exec(target);
            const file = site ? `docs/api/${site[1]}.md` : path.posix.join(path.posix.dirname(relative), target);
            if (!/^docs\/api\/[a-z]+\.md$/.test(file)) continue;
            checked += 1;
            if (!anchorsOf(read(file)).includes(match[2] ?? '')) offenders.push(`${relative} ${target}#${match[2]}`);
          }
        }
      }
    };
    walk(path.join(root, 'examples'));
    expect(checked, 'links with a fragment to the API pages in examples').toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
