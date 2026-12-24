import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// What a reader of a package page on npm gets: links that open, the limit of the editor plugin and one Node minimum.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPOSITORY_FILE = 'https://github.com/djodjonx/neosyringe/blob/main/';

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

interface Manifest {
  name: string;
  private?: boolean;
  files?: string[];
  engines?: { node?: string };
}

/** The packages that go to npm, with their folder under `packages/`. */
function published(): { folder: string; manifest: Manifest }[] {
  return readdirSync(path.join(root, 'packages'))
    .filter((folder) => existsSync(path.join(root, 'packages', folder, 'package.json')))
    .map((folder) => ({ folder, manifest: JSON.parse(read(`packages/${folder}/package.json`)) as Manifest }))
    .filter(({ manifest }) => manifest.private !== true);
}

/** Every link of `markdown` outside code: Markdown links, reference definitions and HTML `href` and `src`. */
function linksOf(markdown: string): string[] {
  const prose = markdown.replace(/^[ \t]*(```|~~~)[\s\S]*?^[ \t]*\1/gm, '').replace(/`[^`\n]*`/g, '');
  const forms = [/\]\(\s*<?([^)\s>]*)/g, /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm, /\b(?:href|src)\s*=\s*["']([^"']*)["']/g];
  return forms.flatMap((form) => [...prose.matchAll(form)].map((match) => match[1] ?? ''));
}

/** True when `link` opens from the npm page of the package in `folder`. */
function opens(link: string, folder: string, files: readonly string[]): boolean {
  if (link.startsWith(REPOSITORY_FILE)) return existsSync(path.join(root, link.slice(REPOSITORY_FILE.length).replace(/[#?].*$/, '')));
  if (link.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(link)) return true;
  const target = path.posix.normalize(link.replace(/[#?].*$/, ''));
  // npm ships these three whatever `files` says.
  const shipped = [...files, 'README.md', 'LICENSE', 'package.json'];
  return shipped.some((entry) => target === entry || target.startsWith(`${entry}/`)) && existsSync(path.join(root, 'packages', folder, target));
}

/** A cell list of a Markdown table row. */
function cellsOf(line: string): string[] {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
}

describe('the pages of the published packages', () => {
  it('every link of a published README opens from its npm page', () => {
    const broken: string[] = [];
    let count = 0;
    for (const { folder, manifest } of published()) {
      const files = manifest.files ?? [];
      // `pnpm sync-readme` copies the root README into the runtime package before it is packed.
      const readme = folder === 'neosyringe' ? 'README.md' : `packages/${folder}/README.md`;
      const pages = [readme, ...files.filter((file) => file.endsWith('.md')).map((file) => `packages/${folder}/${file}`)];
      for (const page of pages) {
        const links = linksOf(read(page));
        count += links.length;
        broken.push(...links.filter((link) => !opens(link, folder, files)).map((link) => `${page}: ${link}`));
      }
    }
    expect(count, 'links read').toBeGreaterThan(20);
    expect(broken).toEqual([]);
  });

  it('every README that names the editor plugin states its TypeScript 7 limit', () => {
    const limit = read('docs/tools/editor.md')
      .split('\n')
      .find((line) => line.startsWith('The tsserver plugin does not load on TypeScript 7.')) ?? '';
    const absolute = limit.replace('](/tools/graph#vs-code-extension)', '](https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension)');
    expect(absolute, 'the sentence of the editor page, with its link').not.toBe(limit);

    const tracked = spawnSync('git', ['ls-files', '-z', '--', '*README.md', '*USAGE.md'], { cwd: root, encoding: 'utf8' });
    expect(tracked.status, tracked.stderr).toBe(0);
    const naming = tracked.stdout
      .split('\0')
      .filter((file) => file !== '' && /"name"\s*:\s*"@djodjonx\/neosyringe-lsp"/.test(read(file)));
    expect(naming).toEqual(expect.arrayContaining(['README.md', 'packages/lsp/README.md']));
    expect(naming.filter((file) => !read(file).includes(absolute))).toEqual([]);
  });

  it('the README topic table links each page once', () => {
    const lines = read('README.md').split('\n');
    const header = lines.findIndex((line) => cellsOf(line)[0] === 'Topic');
    expect(header, 'the table with a Topic column').toBeGreaterThanOrEqual(0);
    const rows = lines.slice(header + 2);
    const table = rows.slice(0, rows.findIndex((line) => !line.startsWith('|')));
    // The page of each row: the target of its link, without the anchor.
    const pages = table.map((row) => /\]\(([^)#\s]+)/.exec(cellsOf(row)[0] ?? '')?.[1] ?? '');
    expect(pages.length, 'rows read').toBeGreaterThan(10);
    expect(pages, 'every row links a page').not.toContain('');
    expect(pages.filter((page, at) => pages.indexOf(page) !== at)).toEqual([]);
  });

  it('the published packages and the docs state one Node minimum', () => {
    const packages = published();
    expect(packages.map(({ folder }) => folder).sort()).toEqual(['cli', 'core', 'lsp', 'neosyringe', 'ui', 'unplugin']);
    expect(Object.fromEntries(packages.map(({ manifest }) => [manifest.name, manifest.engines?.node]))).toEqual(
      Object.fromEntries(packages.map(({ manifest }) => [manifest.name, '>=22.12.0'])),
    );

    const rows = read('docs/api/compatibility.md').split('\n').map(cellsOf).filter((cells) => cells[0] === 'Node.js');
    expect(rows.map((cells) => cells[1]), 'one Node.js row').toEqual(['`>=22.12.0`']);
    const named = [...(rows[0]?.[2] ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    expect(named.sort()).toEqual(packages.map(({ manifest }) => manifest.name).sort());

    expect(read('README.md')).toContain('Requires Node.js 22.12 or later.');
    expect(read('docs/guide/quick-start.md')).toContain('You need Node.js 22.12 or later.');
    const release = read('RELEASE.md').split('\n').find((line) => line.startsWith('- Chaque paquet publié déclare `engines.node`')) ?? '';
    expect(release).toContain('`>=22.12.0`');
    expect(release).not.toContain('`>=22`');
  });
});
