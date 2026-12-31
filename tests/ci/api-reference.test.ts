import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { fixHintOf } from '../../packages/core/src/analyzer/errors/actionableDiagnostic';
import type { DiagnosticCode, DiagnosticReason } from '../../packages/core/src/analyzer/types';
import { SUPPORTED_TYPESCRIPT } from '../../packages/core/src/typescriptSupport';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// Part 1 of 3 of the API reference: every export of the package entry has one entry in `functions.md`, `container.md` or
// `types.md`. Functions and container types follow one template: Type, Details, Example, See also.
// Part 2 of 3: `configuration.md` is the Container config, `plugin-options.md` has one H2 per option of the plugin,
// `compatibility.md` holds the supported versions in one table, and the flag tables of `cli.md` have one shape.
// Part 3 of 3: `errors.md` has one H2 per `NEO_*` code the sources emit, each Fix equals `fixHintOf`, and the sidebar group is `Reference`.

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

const PLUGIN_SOURCE = 'packages/unplugin/src/index.ts';
const PLUGIN_ALLOWED = ['ts-patch transformer', 'TypeScript LSP plugin'];
const FLAG_HEADER = '| Flag | Value | Default | Meaning |';

/** The names of the fields of `NeoSyringePluginOptions` in the plugin source of the repository at `repo`, read by the TypeScript checker. */
function pluginOptionsOf(repo: string): string[] {
  const entry = path.join(repo, PLUGIN_SOURCE);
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
  expect(symbol, 'the plugin entry is a module').toBeDefined();
  const options = checker.getExportsOfModule(symbol!).find((one) => one.getName() === 'NeoSyringePluginOptions');
  expect(options, 'the plugin entry exports NeoSyringePluginOptions').toBeDefined();
  return checker.getDeclaredTypeOfSymbol(options!).getProperties().map((one) => one.getName()).sort();
}

/** One line per option with no H2, or with no Type or Default, and per H2 that is neither an option nor an allowed section. */
function optionProblemsOf(fields: readonly string[], markdown: string): string[] {
  const found = sections(markdown);
  const problems: string[] = [];
  for (const name of fields) {
    const entries = found.filter((entry) => entry.title === name);
    if (entries.length === 0) problems.push(`${name}: no entry`);
    else if (entries.length > 1) problems.push(`${name}: ${entries.length} entries`);
    else {
      const lines = (entries[0]?.body ?? '').split('\n').map((line) => line.trim());
      for (const label of ['**Type**', '**Default**']) if (!lines.includes(label)) problems.push(`${name}: ${label} is missing`);
    }
  }
  for (const { title } of found) {
    if (!fields.includes(title) && !PLUGIN_ALLOWED.includes(title)) problems.push(`${title}: neither an option nor an allowed section`);
  }
  return problems;
}

/** The cells of a table row: split on a pipe that is not escaped, an escaped pipe turned into a pipe, outer backticks removed. */
function cellsOf(row: string): string[] {
  return row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

const unquote = (cell: string): string => cell.replace(/^`|`$/g, '');

/** The names of the packages of the repository that declare `engines.node` and are published, with that range. */
function nodePackages(): { name: string; node: string }[] {
  return readdirSync(path.join(root, 'packages')).flatMap((directory) => {
    const file = path.join(root, 'packages', directory, 'package.json');
    if (!existsSync(file)) return [];
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { name?: string; private?: boolean; engines?: { node?: string } };
    return manifest.name !== undefined && manifest.private !== true && manifest.engines?.node !== undefined ? [{ name: manifest.name, node: manifest.engines.node }] : [];
  });
}

/** What `compatibility.md` gets wrong: the table count, the TypeScript cell, the Node rows against the manifests, the setup pages. */
function compatibilityProblemsOf(markdown: string, packages: readonly { name: string; node: string }[], setupPages: readonly string[]): string[] {
  const problems: string[] = [];
  const lines = markdown.split('\n').filter((line) => line.trim().startsWith('|'));
  const separators = lines.filter((line) => /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(line.trim()));
  if (separators.length !== 1) problems.push(`${separators.length} tables, one wanted`);
  const rows = lines.filter((line) => !separators.includes(line)).map(cellsOf);
  const typescript = rows.filter(([first]) => first === 'TypeScript');
  if (typescript.length !== 1) problems.push(`${typescript.length} TypeScript rows, one wanted`);
  else if (unquote(typescript[0]?.[1] ?? '') !== SUPPORTED_TYPESCRIPT) problems.push(`TypeScript: ${typescript[0]?.[1] ?? ''} is not SUPPORTED_TYPESCRIPT`);
  const node = rows.filter(([first]) => first === 'Node.js');
  const named = new Map<string, string[]>();
  for (const row of node) {
    // A package is a whole name in backticks: `@djodjonx/neosyringe` is not a part of `@djodjonx/neosyringe-core`.
    const names = [...(row[2] ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
    if (names.length === 0) problems.push(`Node.js ${row[1] ?? ''}: names no package`);
    for (const name of names) named.set(name, [...(named.get(name) ?? []), unquote(row[1] ?? '')]);
  }
  for (const { name, node: range } of packages) {
    const ranges = named.get(name) ?? [];
    if (ranges.length === 0) problems.push(`${name}: no Node.js row`);
    else if (ranges.length > 1) problems.push(`${name}: ${ranges.length} Node.js rows`);
    else if (ranges[0] !== range) problems.push(`${name}: the row says ${ranges[0]}, engines.node says ${range}`);
  }
  for (const name of named.keys()) if (!packages.some((one) => one.name === name)) problems.push(`${name}: not a package with engines.node`);
  for (const page of setupPages) if (!markdown.includes(`](/guide/setup/${page})`)) problems.push(`setup page ${page} is not linked`);
  return problems;
}

/** The text files under `dir` that can hold a link of the docs, with their path from the root. */
function linkFiles(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return ['node_modules', 'dist', 'cache'].includes(entry.name) ? [] : linkFiles(relative);
    return /\.(md|ts|vue|json)$/.test(entry.name) ? [relative] : [];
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
    const anchors = new Map(['functions', 'container', 'types', 'configuration', 'plugin-options', 'compatibility', 'errors'].map((page) => [page, anchorsOf(read(`docs/api/${page}.md`))]));
    const offenders: string[] = [];
    const seen: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.md')) {
          const relative = path.relative(root, full).split(path.sep).join('/');
          for (const match of readFileSync(full, 'utf8').matchAll(/https:\/\/djodjonx\.github\.io\/neosyringe\/api\/([a-z-]+)(?:#([\w-]+))?/g)) {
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
  it('the API pages and the partials guide show extends on a partial', () => {
    const section = (file: string, title: string): string => sections(read(file)).find((entry) => entry.title === title)?.body ?? '';
    const fence = (body: string): string => /```typescript\n([\s\S]*?)```/.exec(body)?.[1] ?? '';
    const row = (body: string, first: string): string => body.split('\n').find((line) => line.startsWith(`| \`${first}\` |`)) ?? '';

    const partial = section('docs/api/types.md', 'PartialConfig');
    expect(fence(partial)).toContain('extends?: readonly PartialConfig[];');
    expect(row(partial, 'extends'), 'types.md, PartialConfig').toContain('partials');
    const builder = section('docs/api/types.md', 'BuilderConfig');
    expect(fence(builder)).toContain('extends PartialConfig');
    expect(fence(builder), 'BuilderConfig inherits extends').not.toContain('extends?:');
    expect(row(builder, 'extends'), 'types.md, BuilderConfig').not.toBe('');

    expect(row(section('docs/api/functions.md', 'definePartialConfig'), 'config.extends'), 'functions.md').toContain('partials');

    const option = /^### extends\n([\s\S]*?)(?=^### |(?![\s\S]))/m.exec(section('docs/api/configuration.md', 'PartialConfig Options'))?.[1] ?? '';
    expect(option.split('\n')).toEqual(expect.arrayContaining(['- **Since:** `@djodjonx/neosyringe` 0.9.0', 'Type: `PartialConfig[]`']));

    expect(read('docs/guide/partials.md')).toContain('A partial can list partials in `extends`');
  });

  it('each NeoSyringePluginOptions field has an H2 with Type and Default', () => {
    const fields = pluginOptionsOf(root);
    expect(fields).toEqual(['debug', 'devtools', 'observation', 'project', 'testOverrides', 'validation']);
    expect(optionProblemsOf(fields, read('docs/api/plugin-options.md'))).toEqual([]);
  });

  it('a field without an H2 fails and is named', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'api-reference-'));
    scratch.push(dir);
    mkdirSync(path.join(dir, 'packages/unplugin/src'), { recursive: true });
    const source = read(PLUGIN_SOURCE).replace('export interface NeoSyringePluginOptions {', 'export interface NeoSyringePluginOptions {\n  oneMoreOption?: boolean;');
    writeFileSync(path.join(dir, PLUGIN_SOURCE), source);
    const fields = pluginOptionsOf(dir);
    expect(fields).toContain('oneMoreOption');
    expect(optionProblemsOf(fields, read('docs/api/plugin-options.md'))).toEqual(['oneMoreOption: no entry']);
    const page = read('docs/api/plugin-options.md');
    expect(optionProblemsOf(pluginOptionsOf(root), page.replace('**Default**', '**Defaults**'))).toEqual(expect.arrayContaining([expect.stringMatching(/: \*\*Default\*\* is missing$/)]));
  });

  it('an H2 that is no field or allowed section fails', () => {
    const fields = pluginOptionsOf(root);
    const page = read('docs/api/plugin-options.md');
    expect(page, 'the page exists').not.toBe('');
    expect(optionProblemsOf(fields, `${page}\n## Strict mode\n\n**Type**\n\n**Default**\n`)).toEqual(['Strict mode: neither an option nor an allowed section']);
    const titles = sections(page).map((entry) => entry.title);
    for (const allowed of PLUGIN_ALLOWED) expect(titles, allowed).toContain(allowed);
  });

  it('configuration.md is Container config and holds no bundler call', () => {
    const text = read('docs/api/configuration.md');
    expect(text.split('\n')[0]).toBe('# Container config');
    expect(text.match(/neoSyringePlugin\.(vite|rollup|rolldown|webpack|rspack|esbuild)\(/g) ?? []).toEqual([]);
    expect(text).toContain('](/guide/setup/');
    expect(text).toContain('](/api/plugin-options');
    expect(read('docs/api/plugin-options.md').split('\n')[0]).toBe('# Plugin options');
  });

  it('compatibility.md holds the ranges, the setup pages, 300 prose words', () => {
    const text = read('docs/api/compatibility.md');
    expect(text.split('\n')[0]).toBe('# Compatibility');
    const packages = nodePackages();
    expect(packages.map((one) => one.name).sort()).toEqual(
      ['@djodjonx/neosyringe', '@djodjonx/neosyringe-cli', '@djodjonx/neosyringe-core', '@djodjonx/neosyringe-lsp', '@djodjonx/neosyringe-plugin', '@djodjonx/neosyringe-ui'],
    );
    const setupPages = readdirSync(path.join(root, 'docs/guide/setup')).filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -'.md'.length));
    expect(setupPages.length, 'setup pages').toBeGreaterThanOrEqual(5);
    expect(compatibilityProblemsOf(text, packages, setupPages)).toEqual([]);
    expect(proseWords(text), 'prose words').toBeLessThanOrEqual(300);
    // The check reads whole package names: a row that leaves out `@djodjonx/neosyringe` is not saved by `@djodjonx/neosyringe-core`.
    expect(compatibilityProblemsOf(text.replace('`@djodjonx/neosyringe`, ', ''), packages, setupPages)).toEqual(['@djodjonx/neosyringe: no Node.js row']);
    expect(compatibilityProblemsOf(text.replace('`>=22.12.0`', '`>=22`'), packages, setupPages)).toEqual(packages.map(({ name }) => `${name}: the row says >=22, engines.node says >=22.12.0`));
    expect(compatibilityProblemsOf(text.replace(SUPPORTED_TYPESCRIPT.replaceAll('|', '\\|'), '~5.9.3'), packages, setupPages)).toEqual(['TypeScript: `~5.9.3` is not SUPPORTED_TYPESCRIPT']);
    expect(compatibilityProblemsOf(text.replace(`](/guide/setup/${setupPages[0]})`, ']()'), packages, setupPages)).toEqual([`setup page ${setupPages[0]} is not linked`]);
  });

  it('compatibility.md states the TypeScript of each runtime', () => {
    const page = read('docs/api/compatibility.md');
    const row = cellsOf(page.split('\n').find((line) => line.startsWith('| TypeScript |')) ?? '');
    const node = SUPPORTED_TYPESCRIPT;
    const bunAndDeno = node.split(' || ').filter((part) => !part.startsWith('~7.')).join(' || ');

    expect(unquote(row[1] ?? '')).toBe(node);
    expect(row[2]).toContain(`That is the range on Node.js. Bun and Deno take \`${bunAndDeno}\`.`);
    const seven = sections(page).find((entry) => entry.title === 'TypeScript 7.1')?.body ?? '';
    expect(seven).toContain('What runs on `7.1.2` on Node.js. Bun and Deno refuse TypeScript 7.');
    expect(proseWords(page), 'prose words').toBeLessThanOrEqual(300);
  });

  it('compatibility.md holds the Bun row with the CI versions', () => {
    const workflow: unknown = parse(read('.github/workflows/ci.yml'));
    const versions = (workflow as { jobs: { bun?: { strategy: { matrix: { bun: string[] } } } } }).jobs.bun?.strategy.matrix.bun ?? [];
    const rows = read('docs/api/compatibility.md').split('\n').filter((line) => line.startsWith('| Bun |')).map(cellsOf);
    expect(rows, 'one Bun row').toHaveLength(1);
    const [, supported = '', detail = ''] = rows[0] ?? [];
    expect(unquote(supported)).toBe('>=1.2.22');
    expect(versions).toEqual(['1.2.22', '1.5.0']);
    for (const text of ['`Bun.build` with the plugin', 'TypeScript 5.9 or 6.0', ...versions]) expect(detail).toContain(text);
    const project = /^## `?project`?\s*$([\s\S]*?)(?=^## )/m.exec(read('docs/api/plugin-options.md'))?.[1] ?? '';
    for (const text of ['Bun', '`root`', 'entry points']) expect(project, 'the project option says where the search starts on Bun').toContain(text);
  });

  it('compatibility.md holds the Bun row with the preload minimum', () => {
    const row = read('docs/api/compatibility.md').split('\n').find((line) => line.startsWith('| Bun |')) ?? '';

    expect(cellsOf(row)[2] ?? '').toContain('the preload from 1.5.0');
  });

  it('the plugin README shows the bunfig block of the preload', () => {
    const readme = read('packages/unplugin/README.md');
    const block = /```toml\n([\s\S]*?)```/.exec(readme)?.[1] ?? '';
    const [run = '', test = ''] = block.split('[test]');
    const preload = 'preload = ["@djodjonx/neosyringe-plugin/bun-preload"]';

    expect(run, 'the key of bun run').toContain(preload);
    expect(test, 'the key of bun test').toContain(preload);
    expect(readme).toContain('`bun test` reads `[test]` only');
  });

  it('compatibility.md direct run rows', () => {
    const workflow: unknown = parse(read('.github/workflows/ci.yml'));
    const entries = (workflow as { jobs: { 'direct-run'?: { strategy: { matrix: { include: { runtime: string; versions: string }[] } } } } })
      .jobs['direct-run']?.strategy.matrix.include ?? [];
    const lines = read('docs/api/compatibility.md').split('\n');
    for (const [runtime, item, minimum, command] of [
      ['deno', 'Deno', '>=2.8.3', 'deno run'],
      ['node', 'Node.js without a build', '>=22.18.0', 'node'],
    ] as const) {
      const rows = lines.filter((line) => line.startsWith(`| ${item} |`)).map(cellsOf);
      expect(rows, `one ${item} row`).toHaveLength(1);
      const [, supported = '', detail = ''] = rows[0] ?? [];
      expect(unquote(supported), item).toBe(minimum);
      for (const text of [`\`${command}`, '@djodjonx/neosyringe-plugin/register']) expect(detail, item).toContain(text);
      const versions = entries.find((entry) => entry.runtime === runtime)?.versions.split(' ') ?? [];
      expect(versions.length, `${runtime} versions of CI`).toBe(3);
      for (const version of versions) expect(detail, `${item} names ${version}`).toContain(version);
    }
  });

  it('README shows register commands', () => {
    const readme = read('packages/unplugin/README.md');
    const blocks = [...readme.matchAll(/```bash\n([\s\S]*?)```/g)].map((match) => match[1] ?? '').join('\n').split('\n');

    expect(blocks).toContain('node --import @djodjonx/neosyringe-plugin/register src/main.ts');
    expect(blocks).toContain('deno run --import npm:@djodjonx/neosyringe-plugin/register --allow-read --allow-env src/main.ts');
    for (const text of ['`--allow-read`', '`--allow-env`', '22.18.0', '2.8.3']) expect(readme).toContain(text);
  });

  it('cli.md flag tables have Flag, Value, Default, Meaning', () => {
    const text = read('docs/api/cli.md');
    const options = sections(text).find((entry) => entry.title === 'Options')?.body ?? '';
    // The tables of the section: runs of lines that start with a pipe.
    const flagTables: string[][] = [];
    options.split('\n').forEach((line, index, all) => {
      if (!line.startsWith('|')) return;
      if ((all[index - 1] ?? '').startsWith('|')) flagTables.at(-1)?.push(line);
      else flagTables.push([line]);
    });
    expect(flagTables.length, 'flag tables').toBeGreaterThanOrEqual(3);
    const problems: string[] = [];
    let flags = 0;
    for (const table of flagTables) {
      if (table[0] !== FLAG_HEADER) problems.push(`header is ${table[0] ?? ''}`);
      for (const row of table.slice(2)) {
        flags += 1;
        const [flag = '', value = '', fallback = '', meaning = ''] = cellsOf(row);
        for (const [label, cell] of [['Value', value], ['Default', fallback]] as const) {
          if (cell === '' || /^`?none`?$/i.test(cell)) problems.push(`${flag}: ${label} is "${cell}"`);
        }
        if (!/^[A-Z].*\.$/.test(meaning)) problems.push(`${flag}: Meaning is not a sentence ending in a dot`);
      }
    }
    expect(flags, 'flag rows').toBeGreaterThanOrEqual(11);
    expect(problems).toEqual([]);
    expect(options).toContain('```text\nneosyringe-check [options]');
    expect(options.split(/^### /m).length - 1, 'groups of flags').toBeGreaterThanOrEqual(3);
    const anchors = anchorsOf(text);
    for (const anchor of ['options', 'json-schema', 'neosyringe-check-doctor']) expect(anchors, anchor).toContain(anchor);
  });

  it('the nav and the sidebar consts sit above apiSidebar, which ends the slice before export default', () => {
    const config = read('docs/.vitepress/config.ts');
    const start = config.indexOf('const apiSidebar');
    const block = config.slice(start, config.indexOf('export default', start));
    // The slice that the pins above read holds apiSidebar and nothing else: no other const, no export.
    expect(block.match(/^(?:export )?const \w+/gm)).toEqual(['const apiSidebar']);
    for (const name of ['nav', 'sidebar']) {
      const at = config.indexOf(`export const ${name} `);
      expect(at, `export const ${name} is declared`).toBeGreaterThanOrEqual(0);
      expect(at, `export const ${name} is above apiSidebar`).toBeLessThan(start);
    }
  });

  it('sidebar order and PUBLIC_URLS hold Plugin options and Compatibility', () => {
    const config = read('docs/.vitepress/config.ts');
    const start = config.indexOf('const apiSidebar');
    const items = [...config.slice(start, config.indexOf('export default', start)).matchAll(/\{ text: '([^']+)', link: '([^']+)' \}/g)].map((match) => [match[1], match[2]]);
    const at = items.findIndex(([, link]) => link === '/api/configuration');
    expect(at, 'Configuration is in the API sidebar').toBeGreaterThanOrEqual(0);
    expect(items[at + 1]).toEqual(['Plugin options', '/api/plugin-options']);
    const cli = items.findIndex(([, link]) => link === '/api/cli');
    expect(items[cli - 1]).toEqual(['Plugin options', '/api/plugin-options']);
    expect(items.at(-1)).toEqual(['Compatibility', '/api/compatibility']);
    expect(PUBLIC_URLS).toContain('/api/plugin-options');
    expect(PUBLIC_URLS).toContain('/api/compatibility');
  });

  it('no page links /api/configuration#plugin-options', () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const file of ['docs', 'contributing', 'examples'].flatMap(linkFiles)) {
      checked += 1;
      readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, index) => {
        if (/\/api\/configuration(?:\.html|\.md)?#plugin-options|\]\([^)\s]*configuration(?:\.md)?#plugin-options\)/.test(line)) offenders.push(`${file}:${index + 1}`);
      });
    }
    expect(checked, 'files read').toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });
});

const ERRORS = 'docs/api/errors.md';
const RESERVED = 'NEO_IMPORT_UNRESOLVED';
const TYPES_FILE = 'packages/core/src/model/graph.ts';
const LABELS = ['**Message**', '**Cause**', '**Fix**', '**Example**'] as const;

/** The source files under `src` of each package of the repository at `repo`. */
function sourcesOf(repo: string): string[] {
  const packages = path.join(repo, 'packages');
  if (!existsSync(packages)) return [];
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(full);
      return /\.(?:[cm]?[jt]s|tsx)$/.test(entry.name) ? [full] : [];
    });
  return readdirSync(packages).flatMap((name) => (existsSync(path.join(packages, name, 'src')) ? walk(path.join(packages, name, 'src')) : []));
}

/** The members of a union type `export type <name> = 'a' | 'b';` of `model/graph.ts` in the repository at `repo`. */
function unionOf(repo: string, name: string): string[] {
  const file = path.join(repo, TYPES_FILE);
  if (!existsSync(file)) return [];
  const body = new RegExp(`export type ${name} =([^;]*);`).exec(readFileSync(file, 'utf8'))?.[1] ?? '';
  return [...body.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? '');
}

/**
 * The `NEO_*` codes the sources of the repository at `repo` emit: a member of `DiagnosticCode`, the first literal of a
 * `_neoFail(`, `__neoFail(` or `fail(` call, or a literal that starts `NEO_X:`.
 */
function emittedCodesOf(repo: string): string[] {
  const found = new Set(unionOf(repo, 'DiagnosticCode'));
  for (const file of sourcesOf(repo)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/\b(?:_?_?neoFail|fail)\(\s*['"`](NEO_[A-Z0-9_]+)/g)) found.add(match[1] ?? '');
    for (const match of text.matchAll(/['"`](NEO_[A-Z0-9_]+):/g)) found.add(match[1] ?? '');
  }
  return [...found].sort();
}

/** The text of the entry of a code: from `## code` to the next H2, outside the fences. */
function entryOf(markdown: string, code: string): string | undefined {
  return sections(markdown).find((entry) => entry.title === code)?.body;
}

/** The H2 of the page that are a `NEO_*` code. */
function codeTitlesOf(markdown: string): string[] {
  return sections(markdown).map((entry) => entry.title).filter((title) => /^NEO_[A-Z0-9_]+$/.test(title));
}

/** One line per emitted code with no H2 or with more than one. */
function missingEntriesOf(codes: readonly string[], markdown: string): string[] {
  const titles = codeTitlesOf(markdown);
  return codes.flatMap((code) => {
    const count = titles.filter((title) => title === code).length;
    return count === 1 ? [] : [count === 0 ? `${code}: no H2` : `${code}: ${count} H2`];
  });
}

/** One line per H2 `NEO_*` that no source emits, the reserved code excepted. */
function strayEntriesOf(codes: readonly string[], markdown: string): string[] {
  return codeTitlesOf(markdown).filter((title) => title !== RESERVED && !codes.includes(title)).map((title) => `${title}: no source emits it`);
}

/** The Fix lines of an entry, by reason (`''` for no reason). */
function fixLinesOf(entry: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const line of entry.split('\n')) {
    const match = /^\*\*Fix\*\*(?: \(reason `([a-z-]+)`\))?: (.*)$/.exec(line.trim());
    // A `<` is escaped as `\<` in the page, or the site reads it as a tag: the text is compared as the reader sees it.
    if (match) found.set(match[1] ?? '', (match[2] ?? '').trim().replace(/\\</g, '<'));
  }
  return found;
}

/** The first quoted token of the Message of an entry: the text between `**Message**` and `**Cause**`. */
function tokenOf(entry: string): string | undefined {
  const from = entry.indexOf('**Message**');
  const to = entry.indexOf('**Cause**');
  return /'([^']+)'/.exec(from === -1 || to === -1 ? '' : entry.slice(from, to))?.[1];
}

/**
 * One line per (code, reason) whose Fix line is missing, or differs from the real `fixHintOf`. A reason needs its own
 * line only when its hint differs from the hint with no reason. The test passes no chain.
 */
function fixProblemsOf(markdown: string): string[] {
  const codes = unionOf(root, 'DiagnosticCode') as DiagnosticCode[];
  const reasons = unionOf(root, 'DiagnosticReason') as DiagnosticReason[];
  const problems: string[] = [];
  for (const code of codes) {
    const entry = entryOf(markdown, code);
    if (entry === undefined) {
      problems.push(`${code}: no H2`);
      continue;
    }
    const token = tokenOf(entry);
    const lines = fixLinesOf(entry);
    const base = fixHintOf({ code, ...(token !== undefined ? { token } : {}) }) ?? '';
    const wanted = new Map<string, string>([['', base]]);
    for (const reason of reasons) {
      const hint = fixHintOf({ code, ...(token !== undefined ? { token } : {}), reason }) ?? '';
      if (hint !== base) wanted.set(reason, hint);
    }
    for (const [reason, hint] of wanted) {
      const name = reason === '' ? code : `${code} (reason ${reason})`;
      const written = lines.get(reason);
      if (written === undefined) problems.push(`${name}: no Fix line`);
      else if (written !== hint) problems.push(`${name}: the page says "${written}", fixHintOf says "${hint}"`);
    }
    for (const reason of lines.keys()) if (!wanted.has(reason)) problems.push(`${code} (reason ${reason}): a Fix line the hint does not need`);
  }
  return problems;
}

/** The link targets of one markdown file that resolve to `/api/errors#...`, as `[target, fragment]`. */
function errorsLinksOf(file: string, markdown: string): [string, string][] {
  const found: [string, string][] = [];
  const inDocs = file.startsWith('docs/') ? `/${path.posix.dirname(file.slice('docs/'.length))}` : undefined;
  for (const match of markdown.matchAll(/\]\(([^)\s]*?)#([^)\s]+)\)/g)) {
    const target = (match[1] ?? '').replace('https://djodjonx.github.io/neosyringe', '');
    const resolved = target === '' ? undefined : target.startsWith('/') ? target : inDocs === undefined ? undefined : path.posix.join(inDocs === '/.' ? '/' : inDocs, target);
    const own = target === '' && file === ERRORS;
    if (own || (resolved !== undefined && /^\/api\/errors(?:\.md|\.html)?$/.test(resolved))) found.push([target, match[2] ?? '']);
  }
  return found;
}

function markdownFilesOf(dir: string): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return ['node_modules', 'dist', 'cache', '.vitepress'].includes(entry.name) ? [] : markdownFilesOf(relative);
    return entry.name.endsWith('.md') ? [relative] : [];
  });
}

describe('Error codes (part 3 of 3)', () => {
  it('each emitted NEO code has one H2 in errors.md', () => {
    const codes = emittedCodesOf(root);
    expect(codes.length, 'codes the sources emit').toBeGreaterThan(30);
    expect(codes).toEqual(expect.arrayContaining(['NEO_CYCLE', 'NEO_BUNDLER_UNSUPPORTED', 'NEO_TYPESCRIPT_UNSUPPORTED', 'NEO_CONTAINER_BUSY', 'NEO_INIT_OPTIONS_CONFLICT']));
    for (const name of ['NEO_CONTAINER_NAMES', 'NEO_SYRINGE_LSP_VERBOSE', 'NEO_SYRINGE_SPECIFIER', 'NEO_PAYMENT_REFUSED', RESERVED]) expect(codes, name).not.toContain(name);
    expect(missingEntriesOf(codes, read(ERRORS))).toEqual([]);
  });

  it('a NEO code without an H2 fails and is named, also a new code thrown in unplugin', () => {
    const page = read(ERRORS);
    const without = page.replace(/^## NEO_CYCLE\b.*$/m, '## Cycles');
    expect(missingEntriesOf(['NEO_CYCLE'], without)).toEqual(['NEO_CYCLE: no H2']);
    const dir = mkdtempSync(path.join(tmpdir(), 'api-reference-'));
    scratch.push(dir);
    cpSync(path.join(root, 'packages/unplugin/src'), path.join(dir, 'packages/unplugin/src'), { recursive: true });
    writeFileSync(path.join(dir, 'packages/unplugin/src/oneMoreCode.ts'), "export function oneMoreCode(): never {\n  throw new Error('NEO_NEW_CODE: x');\n}\n");
    const codes = emittedCodesOf(dir);
    expect(codes).toContain('NEO_NEW_CODE');
    expect(missingEntriesOf(codes, page)).toEqual(['NEO_NEW_CODE: no H2']);
  });

  it('an H2 NEO code no source emits fails, the reserved code excepted by name', () => {
    const codes = emittedCodesOf(root);
    const page = read(ERRORS);
    expect(codeTitlesOf(page).length, 'H2 NEO_* of errors.md').toBeGreaterThan(30);
    expect(strayEntriesOf(codes, page)).toEqual([]);
    expect(strayEntriesOf(codes, `${page}\n## NEO_PHANTOM_CODE\n\nText.\n`)).toEqual(['NEO_PHANTOM_CODE: no source emits it']);
    expect(strayEntriesOf(codes, `${page}\n## ${RESERVED}\n\nText.\n`)).toEqual([]);
  });

  it('each code entry holds Message, Cause, Fix, Example in order', () => {
    const problems: string[] = [];
    const titles = codeTitlesOf(read(ERRORS));
    expect(titles.length, 'code entries').toBeGreaterThan(30);
    for (const title of titles) {
      const lines = (entryOf(read(ERRORS), title) ?? '').split('\n').map((line) => line.trim());
      const at = (label: string): number => lines.findIndex((line) => line === label || line.startsWith(`${label}:`) || line.startsWith(`${label} (`));
      const last = (label: string): number => lines.findLastIndex((line) => line === label || line.startsWith(`${label}:`) || line.startsWith(`${label} (`));
      const order = LABELS.map(at);
      if (title === RESERVED) continue;
      if (order.some((index) => index === -1) || order.some((index, i) => i > 0 && index < (order[i - 1] ?? 0)) || last('**Fix**') > (order[3] ?? 0)) {
        problems.push(`${title}: ${LABELS.join(', ')} are not all there in this order`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('each Fix line equals fixHintOf for every code and reason', () => {
    expect(unionOf(root, 'DiagnosticCode').length, 'DiagnosticCode members').toBeGreaterThanOrEqual(17);
    expect(unionOf(root, 'DiagnosticReason').length, 'DiagnosticReason members').toBeGreaterThanOrEqual(14);
    const page = read(ERRORS);
    expect(fixProblemsOf(page)).toEqual([]);
    const real = fixHintOf({ code: 'NEO_CYCLE' }) ?? '';
    expect(page).toContain(`**Fix**: ${real}`);
    expect(fixProblemsOf(page.replace(real, 'Something else.'))).toEqual([`NEO_CYCLE: the page says "Something else.", fixHintOf says "${real}"`]);
  });

  it('a reason with no Fix line fails and is named, so does a code with none', () => {
    const page = read(ERRORS);
    const entry = entryOf(page, 'NEO_CONFIG_UNSUPPORTED') ?? '';
    expect(fixLinesOf(entry).size, 'Fix lines of NEO_CONFIG_UNSUPPORTED').toBeGreaterThanOrEqual(8);
    const without = page.split('\n').filter((line) => !line.startsWith('**Fix** (reason `value-owned`):')).join('\n');
    expect(fixProblemsOf(without)).toEqual(['NEO_CONFIG_UNSUPPORTED (reason value-owned): no Fix line']);
    const bare = page.split('\n').filter((line) => !line.startsWith('**Fix**: Keep one declaration')).join('\n');
    expect(fixProblemsOf(bare).filter((line) => line.startsWith('NEO_DUPLICATE_PROVIDER'))).toEqual(['NEO_DUPLICATE_PROVIDER: no Fix line']);
  });

  it('errors.md tells doctor on a pre-release on Bun and Deno', () => {
    const entry = entryOf(read(ERRORS), 'NEO_TYPESCRIPT_UNSUPPORTED') ?? '';

    expect(entry).toContain('The `typescript` check of `neosyringe-check doctor` still reports any pre-release as `unknown`.');
    expect(entry).toContain('On Bun and Deno, a pre-release of 7 inside the range of Node, such as `7.1.2-beta`, also gets a `binding` error from `doctor`, which then exits 1.');
  });

  it('api/errors links resolve to a heading, PUBLIC_URLS holds one per code and loses none', () => {
    const anchors = anchorsOf(read(ERRORS));
    const offenders: string[] = [];
    let checked = 0;
    for (const file of [...markdownFilesOf('docs'), ...markdownFilesOf('examples'), ...markdownFilesOf('contributing'), 'README.md']) {
      for (const [target, fragment] of errorsLinksOf(file, read(file))) {
        checked += 1;
        if (!anchors.includes(fragment)) offenders.push(`${file} ${target}#${fragment}`);
      }
    }
    expect(checked, 'links with a fragment to errors.md').toBeGreaterThan(5);
    expect(offenders).toEqual([]);
    const codes = emittedCodesOf(root);
    expect(PUBLIC_URLS).toContain('/api/errors');
    expect(codes.filter((code) => !PUBLIC_URLS.includes(`/api/errors#${slugOf(code)}`)).map((code) => `${code}: no /api/errors#${slugOf(code)}`)).toEqual([]);
    expect(codes.filter((code) => !anchors.includes(slugOf(code)))).toEqual([]);
  });

  it('the Reference sidebar lists eight links in order, and the Reference nav links functions', () => {
    const config = read('docs/.vitepress/config.ts');
    const start = config.indexOf('const apiSidebar');
    const block = config.slice(start, config.indexOf('export default', start));
    expect(/text: '([^']+)',\s*items/.exec(block)?.[1]).toBe('Reference');
    expect([...block.matchAll(/\{ text: '([^']+)', link: '([^']+)' \}/g)].map((match) => [match[1], match[2]])).toEqual([
      ['Functions', '/api/functions'],
      ['Container API', '/api/container'],
      ['Types', '/api/types'],
      ['Container config', '/api/configuration'],
      ['Plugin options', '/api/plugin-options'],
      ['CLI', '/api/cli'],
      ['Error codes', '/api/errors'],
      ['Compatibility', '/api/compatibility'],
    ]);
    expect(/\{ text: 'Reference', link: '([^']+)' \}/.exec(config)?.[1]).toBe('/api/functions');
  });
});
