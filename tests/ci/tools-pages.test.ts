import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarkdownRenderer } from 'vitepress';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';

// #184 part 1: the CLI, IDE and graph guides became the Tools pages and the CLI reference.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const EDITOR = 'docs/tools/editor.md';
const CLI = 'docs/tools/cli.md';
const GRAPH = 'docs/tools/graph.md';
const REFERENCE = 'docs/api/cli.md';
const OLD_PAGES = ['docs/guide/cli.md', 'docs/guide/ide-plugin.md', 'docs/guide/graph-visualization.md'];

// The install steps of the VS Code extension (#473): a file in VS Code, the name in the editors that use Open VSX.
const README = 'packages/vscode-extension/README.md';
const EXTENSION = JSON.parse(readFileSync(path.join(root, 'packages/vscode-extension/package.json'), 'utf8')) as {
  publisher: string;
  name: string;
};
const ID = `${EXTENSION.publisher}.${EXTENSION.name}`;
const OPEN_VSX_PAGE = `https://open-vsx.org/extension/${EXTENSION.publisher}/${EXTENSION.name}`;
/** VS Code asks the Marketplace for this name, and does not find it. */
const BY_NAME = `code --install-extension ${ID}`;
const VS_CODE = '### VS Code';
const OPEN_VSX_EDITORS = '### Editors that use Open VSX';
const VERSION = /\d+\.\d+/;

const subheadings = (markdown: string): string[] => markdown.split('\n').filter((line) => line.startsWith('### '));
const links = (markdown: string): string[] => markdown.match(/https?:\/\/[^\s)>`"]+/g) ?? [];
/** The lines of the fenced code blocks. */
const commands = (markdown: string): string[] =>
  [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].flatMap((match) => (match[1] ?? '').trim().split('\n'));

/** The text of a page. A missing page fails the test that reads it. */
function read(file: string): string {
  expect(existsSync(path.join(root, file)), `${file} is missing`).toBe(true);
  return readFileSync(path.join(root, file), 'utf8');
}

/** The text of the first heading of level 1. */
function h1(markdown: string): string {
  return /^# (.*)$/m.exec(markdown)?.[1]?.trim() ?? '';
}

/** The text of `markdown` from `heading` to the next heading of the same or a higher level. */
function sectionOf(markdown: string, heading: string): string {
  const start = markdown.indexOf(`${heading}\n`);
  expect(start, `missing ${heading}`).toBeGreaterThanOrEqual(0);
  const level = /^#+/.exec(heading)?.[0] ?? '#';
  const rest = markdown.slice(start + heading.length);
  const next = rest.search(new RegExp(`\\n#{1,${level.length}} `));
  return next === -1 ? rest : rest.slice(0, next);
}

/** What a reader of rendered Markdown sees: a bare `<word>` is an HTML tag and shows nothing. */
async function readerText(markdown: string): Promise<string> {
  const renderer = await createMarkdownRenderer(path.join(root, 'docs'));
  const html = renderer.render(markdown, { path: '/notes.md', relativePath: 'notes.md', frontmatter: {} } as never);
  return html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

interface SidebarGroup {
  text: string;
  items: { text: string; link: string }[];
}

async function sidebar(): Promise<Record<string, SidebarGroup[]>> {
  const { default: config } = await import('../../docs/.vitepress/config');
  return (config as unknown as { themeConfig: { sidebar: Record<string, SidebarGroup[]> } }).themeConfig.sidebar;
}

function group(groups: SidebarGroup[] | undefined, name: string): [string, string][] {
  const found = (groups ?? []).find((entry) => entry.text === name);
  expect(found, `the sidebar has a group "${name}"`).toBeDefined();
  return (found?.items ?? []).map((item) => [item.text, item.link]);
}

/** The Markdown files under `dir`, as paths relative to the repository root. */
function markdownFiles(dir: string): string[] {
  const full = path.join(root, dir);
  if (!existsSync(full)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (entry.name === '.vitepress' || entry.name === 'node_modules' || entry.name === 'public') continue;
    const relative = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...markdownFiles(relative));
    else if (entry.name.endsWith('.md')) found.push(relative);
  }
  return found;
}

describe('Tools pages (#184)', () => {
  it('the 4 pages exist, sidebar in order', async () => {
    expect([EDITOR, CLI, GRAPH, REFERENCE].filter((file) => !existsSync(path.join(root, file)))).toEqual([]);
    expect([EDITOR, CLI, GRAPH, REFERENCE].map((file) => h1(read(file)))).toEqual(['Editor plugin', 'CLI', 'Graph viewer', 'CLI reference']);

    const bar = await sidebar();
    expect(group(bar['/tools/'], 'Tools')).toEqual([
      ['Editor plugin', '/tools/editor'],
      ['CLI', '/tools/cli'],
      ['Graph viewer', '/tools/graph'],
    ]);
    expect(group(bar['/api/'], 'Reference').at(-1)).toEqual(['Compatibility', '/api/compatibility']);
    // A page under /tools/ has a sidebar of its own: the Tools group is not in the guide tree.
    expect((bar['/guide/'] ?? []).map((entry) => entry.text)).not.toContain('Tools');
    expect(bar['/tools/']).not.toEqual(bar['/guide/']);
  });

  it('Tools pages stay within prose words', () => {
    expect(proseWords(read(EDITOR))).toBeLessThanOrEqual(500);
    expect(proseWords(read(CLI))).toBeLessThanOrEqual(600);
    expect(proseWords(read(GRAPH))).toBeLessThanOrEqual(400);
    // A page with no prose is not a page.
    for (const file of [EDITOR, CLI, GRAPH]) expect(proseWords(read(file)), file).toBeGreaterThan(100);
  });

  it('graph.md gives the Mermaid default limits and names --graph', async () => {
    const { default: mermaid } = await import('mermaid');
    const { maxTextSize, maxEdges } = mermaid.mermaidAPI.defaultConfig;
    const said = proseLines(sectionOf(read(GRAPH), '## Print Mermaid')).map(({ text }) => text).join(' ');

    const limits = /(\d+) characters \(`maxTextSize`\) and (\d+) edges \(`maxEdges`\) per container diagram/.exec(said);

    expect(limits?.slice(1).map(Number), 'the two limits, per container diagram').toEqual([maxTextSize, maxEdges]);
    expect(said, 'the way out for a larger graph').toMatch(/larger graph[^.]*`--graph`/);
  });

  it('graph.md ties each Mermaid edge limit to its versions', () => {
    const said = proseLines(sectionOf(read(GRAPH), '## Print Mermaid')).map(({ text }) => text).join(' ');

    // Each sentence ties the edge limits it gives to the Mermaid versions it names (#640).
    const limits: Record<string, number[]> = {};
    for (const sentence of said.split(/(?<=\.)\s+/)) {
      const edges = [...sentence.matchAll(/(\d+) edges/g)].map((match) => Number(match[1]));
      const versions = [...sentence.matchAll(/Mermaid (\d{2}(?:(?:, | and )\d{2}\b)*)/g)].flatMap(
        (match) => (match[1] ?? '').match(/\d+/g) ?? [],
      );
      for (const version of edges.length > 0 ? versions : []) limits[version] = [...(limits[version] ?? []), ...edges];
    }

    expect(limits).toEqual({ '11': [500], '12': [500], '13': [5000] });
  });

  it('graph.md installs in VS Code from the Open VSX file, first', () => {
    const graph = read(GRAPH);
    expect(graph).not.toContain(BY_NAME);
    const section = sectionOf(graph, '## VS Code extension');
    expect(section.trimStart().split('\n')[0]).toBe(VS_CODE);
    const part = sectionOf(section, VS_CODE);
    expect(links(part)).toEqual([OPEN_VSX_PAGE]);
    expect(commands(part)).toEqual(['code --install-extension <file>.vsix']);
    expect(part.indexOf(OPEN_VSX_PAGE), 'the download comes before the command').toBeLessThan(part.indexOf('code --install-extension'));
    // VS Code finds no name: neither the command nor the Extensions panel installs by name here.
    expect(part).not.toContain(ID);
    expect(part).not.toContain('Extensions panel');
  });

  it('graph.md installs by name in the Open VSX editors', () => {
    const graph = read(GRAPH);
    expect(graph).not.toContain(BY_NAME);
    expect(read(README)).not.toContain(BY_NAME);
    const section = sectionOf(graph, '## VS Code extension');
    expect(subheadings(section).slice(0, 2)).toEqual([VS_CODE, OPEN_VSX_EDITORS]);
    const part = sectionOf(section, OPEN_VSX_EDITORS);
    expect(part).toContain(`\`${ID}\``);
    expect(part).toContain('Extensions panel');
    expect(commands(part)).toEqual([`codium --install-extension ${ID}`]);
  });

  it('the extension README gives the install steps of graph.md', () => {
    const readme = read(README);
    expect(readme).not.toContain(BY_NAME);
    const install = sectionOf(readme, '## Installation');
    const graph = sectionOf(read(GRAPH), '## VS Code extension');
    expect(subheadings(install)).toEqual([VS_CODE, OPEN_VSX_EDITORS]);
    for (const heading of [VS_CODE, OPEN_VSX_EDITORS]) {
      const [here, there] = [sectionOf(install, heading), sectionOf(graph, heading)];
      expect(commands(here), heading).toEqual(commands(there));
      expect(links(here), heading).toEqual(links(there));
      for (const part of [here, there]) expect(part, heading).not.toMatch(VERSION);
    }
    expect(commands(sectionOf(install, VS_CODE))).toEqual(['code --install-extension <file>.vsix']);
    expect(links(sectionOf(install, VS_CODE))).toEqual([OPEN_VSX_PAGE]);
    expect(sectionOf(install, VS_CODE)).not.toContain(ID);
    expect(commands(sectionOf(install, OPEN_VSX_EDITORS))).toEqual([`codium --install-extension ${ID}`]);
    expect(sectionOf(install, OPEN_VSX_EDITORS)).toContain('Extensions panel');
  });

  it('graph.md says the errors show in the Problems panel', () => {
    const section = sectionOf(read(GRAPH), '## VS Code extension');
    expect(subheadings(section)).toEqual([VS_CODE, OPEN_VSX_EDITORS, '### Use it']);
    const use = sectionOf(section, '### Use it');
    expect(use).toMatch(/errors[^.\n]*Problems panel/i);
    // The rest of the section is here, and none of it is a step of an install part.
    const rest = ['Show Dependency Graph', '**Generated code**', '**Path to…**', 'side bar', 'status bar', 'The analysis starts when', '`^1.85.0`'];
    expect(rest.filter((text) => !use.includes(text))).toEqual([]);
  });

  it('the release notes give both install cases', async () => {
    const notes = /--notes "([^"]*)"/.exec(read('.github/workflows/vscode-release.yml'))?.[1] ?? '';
    // bash runs a backtick and reads `$` inside these double quotes.
    expect(notes).not.toMatch(/[`$]/);
    expect(notes).not.toMatch(VERSION);
    expect(notes).not.toContain(BY_NAME);
    const vsCode = notes.indexOf('VS Code:');
    const openVsx = notes.indexOf('Editors that use Open VSX:');
    expect(vsCode, 'the notes give the VS Code case').toBeGreaterThanOrEqual(0);
    expect(openVsx, 'then the Open VSX case').toBeGreaterThan(vsCode);
    const first = notes.slice(vsCode, openVsx);
    expect(first).toContain(`${OPEN_VSX_PAGE} `);
    expect(await readerText(first)).toContain('code --install-extension <file>.vsix .');
    expect(first).toContain('code --install-extension \\<file>.vsix');
    expect(first).not.toContain(ID);
    const second = notes.slice(openVsx);
    expect(second).toContain('Extensions panel');
    expect(second).toContain(`codium --install-extension ${ID}`);
    expect(second).not.toContain('.vsix');
  });

  it('the editor page and the LSP README install the package they set up', () => {
    const { name } = JSON.parse(read('packages/lsp/package.json')) as { name: string };
    for (const [file, heading] of [[EDITOR, '## Set up'], ['packages/lsp/README.md', '## Setup']] as const) {
      const setUp = commands(sectionOf(read(file), heading));
      const installed = setUp.indexOf(`npm install -D ${name}`);
      expect(installed, `${file} installs ${name}`).toBeGreaterThanOrEqual(0);
      expect(setUp.findIndex((line) => line.includes(`{ "name": "${name}" }`)), `${file} names it after`).toBeGreaterThan(installed);
    }
  });

  it('Installation lists the packages of the CLI and the editor, with their page', () => {
    const packages = sectionOf(read('docs/guide/installation.md'), '## Packages');
    for (const [folder, link] of [['cli', '/tools/cli'], ['lsp', '/tools/editor']] as const) {
      const { name } = JSON.parse(read(`packages/${folder}/package.json`)) as { name: string };
      const rows = packages.split('\n').filter((line) => line.startsWith(`| \`${name}\` |`));
      expect(rows, name).toHaveLength(1);
      expect(rows[0], name).toContain(`](${link})`);
    }
  });

  it('the editor plugin and the extension say to keep one of them', () => {
    for (const [file, other] of [[EDITOR, '/tools/graph#vs-code-extension'], [README, 'tools/editor']] as const) {
      const said = read(file).split('\n').filter((line) => line.includes('twice'));
      expect(said, file).toHaveLength(1);
      expect(said[0], file).toContain(other);
      expect(said[0], file).toMatch(/one of them/i);
    }
  });

  it('tools/cli lists no flag in a table', () => {
    const rows = proseLines(read(CLI)).filter((entry: { text: string }) => entry.text.trimStart().startsWith('|'));
    expect(rows.filter((entry: { text: string }) => /(?<![\w-])--[a-z]/.test(entry.text))).toEqual([]);
    // The page sends the reader to the reference for the flags.
    expect(read(CLI)).toMatch(/\]\(\/api\/cli[)#]/);
  });

  it('graph and mermaid are explained on tools/graph only', () => {
    const graph = read(GRAPH);
    const prose = proseLines(graph).map((entry: { text: string }) => entry.text).join('\n');
    const code = [...graph.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1] ?? '').join('\n');
    for (const flag of ['--graph', '--mermaid']) {
      expect(prose, `${flag} in the prose of tools/graph`).toContain(flag);
      expect(code, `${flag} in a code block of tools/graph`).toContain(flag);
    }
    // tools/cli.md links the graph page and names neither flag outside a link to it.
    const cli = read(CLI);
    expect(cli).toMatch(/\]\(\/tools\/graph[)#]/);
    const outside = cli.replace(/\[[^\]]*\]\(\/tools\/graph[^)]*\)/g, '');
    expect(outside).not.toMatch(/--graph|--mermaid/);
  });

  it('the old guide URLs redirect to the Tools pages', () => {
    expect(REDIRECTS['/guide/cli']).toBe('/tools/cli');
    expect(REDIRECTS['/guide/ide-plugin']).toBe('/tools/editor');
    expect(REDIRECTS['/guide/graph-visualization']).toBe('/tools/graph');
    // The old paths stay public, the four new ones join them, and a target is a page, not a redirect.
    expect(PUBLIC_URLS).toEqual(expect.arrayContaining(['/guide/cli', '/guide/ide-plugin', '/guide/graph-visualization']));
    expect(PUBLIC_URLS).toEqual(expect.arrayContaining(['/tools/editor', '/tools/cli', '/tools/graph', '/api/cli']));
    for (const target of ['/tools/editor', '/tools/cli', '/tools/graph']) expect(target in REDIRECTS, target).toBe(false);
  });

  it('the doctor heading of tools/cli carries no Badge', () => {
    const doctor = read(CLI)
      .split('\n')
      .find((line) => /^#{1,6} .*doctor/.test(line));
    expect(doctor, 'tools/cli has a doctor heading').toBe('## `doctor` — check the environment');
  });

  it('api/cli holds the output, exit codes and JSON schema', () => {
    const reference = read(REFERENCE);
    expect(reference).toMatch(/^## Options$/m);
    expect(reference).toMatch(/^## Output$/m);
    expect(reference).toMatch(/^## Exit codes$/m);
    expect(reference).toMatch(/^## JSON schema$/m);
    const codes = sectionOf(reference, '## Exit codes');
    for (const code of ['0', '1', '2']) expect(codes, `exit code ${code}`).toMatch(new RegExp(`^\\|\\s*${code}\\s*\\|`, 'm'));
    const schema = sectionOf(reference, '## JSON schema');
    for (const key of ['schemaVersion', 'ok', 'errorCount', 'errors']) expect(schema, key).toContain(key);
    expect(sectionOf(reference, '## Output')).toContain('NEO_MISSING_PROVIDER');
  });

  it('the old guide pages are gone and unlinked', () => {
    expect(OLD_PAGES.filter((file) => existsSync(path.join(root, file)))).toEqual([]);
    // A Markdown link to a removed page: `/guide/cli`, `./cli.md`, `../guide/cli.md`, a full URL. Fences are skipped.
    const removed = /^(?:(?:\.{1,2}\/)*|.*\/guide\/)(?:cli|ide-plugin|graph-visualization)(?:\.md)?(?:[#?].*)?$/;
    const files = [...markdownFiles('docs').filter((file) => file !== 'docs/index.md'), ...markdownFiles('contributing')];
    expect(files.length, 'the scan reads the pages').toBeGreaterThan(40);
    const offenders: string[] = [];
    for (const file of files) {
      for (const { line, text } of proseLines(readFileSync(path.join(root, file), 'utf8'))) {
        for (const match of text.matchAll(/\]\(([^)\s]*)/g)) {
          if (removed.test(match[1] ?? '')) offenders.push(`${file}:${line} ${match[1]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the walkers read docs/tools', () => {
    const walkers: [string, RegExp][] = [
      ['tests/ci/in-depth-pages.test.ts', /docs\/tools/],
      ['tests/ci/docs-urls.test.ts', /'docs\/tools'/],
      ['tests/ci/docs-style.test.ts', /'api', 'tools'/],
      ['tests/ci/prose-words.test.ts', /'docs\/tools'/],
      ['tests/e2e/getting-started.test.ts', /docs\/tools/],
      ['tests/ci/workflows.test.ts', /docs\/tools/],
      // The Recipes pages (#184 part 3) join the same walkers.
      ['tests/ci/workflows.test.ts', /docs\/recipes/],
      ['tests/ci/docs-urls.test.ts', /'docs\/recipes'/],
    ];
    expect(walkers.filter(([file, pattern]) => !pattern.test(readFileSync(path.join(root, file), 'utf8'))).map(([file]) => file)).toEqual([]);
    // The sidebar pin of In depth follows the new links.
    const pin = readFileSync(path.join(root, 'tests/ci/in-depth-pages.test.ts'), 'utf8');
    expect(pin).toContain("'/tools/editor', '/tools/cli', '/tools/graph'");
    expect(pin).not.toContain("'/guide/cli'");
  });
});
