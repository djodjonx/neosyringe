import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseLines, proseWords } from '../../scripts/docs/prose-words.mjs';

// #184 part 3: the Recipes pages replace the production guides.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const NODE_HTTP = 'docs/recipes/node-http.md';
const NESTJS = 'docs/recipes/nestjs.md';
const NUXT = 'docs/recipes/nuxt.md';
const PRODUCTION = 'docs/recipes/production.md';
const OLD_PAGES = ['docs/guide/production-http.md', 'docs/guide/production-support.md'];
const NEW_URLS = ['/recipes/node-http', '/recipes/nestjs', '/recipes/nuxt', '/recipes/production'];

/** The three recipes that build on an example: file, H1, example folder. */
const EXAMPLE_RECIPES = [
  { file: NODE_HTTP, title: 'Node HTTP server', example: 'production-http' },
  { file: NESTJS, title: 'Use NeoSyringe in a NestJS app', example: 'nestjs' },
  { file: NUXT, title: 'Use NeoSyringe in a Nuxt app', example: 'nuxt' },
] as const;

/** The text of a file of the repository. A missing file fails the test that reads it. */
function read(file: string): string {
  expect(existsSync(path.join(root, file)), `${file} is missing`).toBe(true);
  return readFileSync(path.join(root, file), 'utf8');
}

/** The headings of a page outside fenced code blocks: level, text, line (1-based). */
function headings(markdown: string): { level: number; text: string; line: number }[] {
  const found: { level: number; text: string; line: number }[] = [];
  let fenced = false;
  markdown.split('\n').forEach((line, index) => {
    if (line.startsWith('```')) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,6}) (.*)$/.exec(line);
    if (heading) found.push({ level: (heading[1] ?? '').length, text: (heading[2] ?? '').trim(), line: index + 1 });
  });
  return found;
}

/** The text from the line of `heading` (exclusive) to the next heading of level 1 or 2, fences included. */
function sectionAfter(markdown: string, line: number): string {
  const lines = markdown.split('\n').slice(line);
  const next = headings(markdown).find((entry) => entry.line > line && entry.level <= 2);
  return (next === undefined ? lines : lines.slice(0, next.line - line - 1)).join('\n');
}

/** The opening fences of a page: their language (empty when there is none). */
function fenceLanguages(markdown: string): string[] {
  const found: string[] = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('```')) continue;
    if (!fenced) found.push(line.slice(3).trim().split(/[\s{]/)[0] ?? '');
    fenced = !fenced;
  }
  return found;
}

/** The `<<<` includes of a page: the file (relative to the repository root) and the region, if any. */
function includes(markdown: string): { file: string; region: string | undefined; line: string }[] {
  return markdown
    .split('\n')
    .filter((text) => text.startsWith('<<<'))
    .map((text) => {
      const [file, region] = (/^<<<\s+(\S+)/.exec(text)?.[1] ?? '').split('#');
      return { file: path.posix.normalize(path.posix.join('docs', (file ?? '').replace(/^@\//, ''))), region, line: text };
    });
}

/** The `// #region <name>` names of a source file. */
function regionsOf(file: string): string[] {
  return [...read(file).matchAll(/^\s*\/\/ #region (\S+)\s*$/gm)].map((match) => match[1] ?? '');
}

/** The text of `region` in `file`. */
function regionText(file: string, region: string): string {
  const lines = read(file).split('\n');
  const start = lines.findIndex((line) => line.trim() === `// #region ${region}`);
  const end = lines.findIndex((line, index) => index > start && line.trim() === `// #endregion ${region}`);
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n');
}

interface SidebarGroup {
  text: string;
  items: { text: string; link: string }[];
}

async function sidebar(): Promise<Record<string, SidebarGroup[]>> {
  const { default: config } = await import('../../docs/.vitepress/config');
  return (config as unknown as { themeConfig: { sidebar: Record<string, SidebarGroup[]> } }).themeConfig.sidebar;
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

describe('Recipes pages (#184)', () => {
  it('the four recipes are in the Recipes group', async () => {
    const bar = await sidebar();
    // The guide tree holds the five guide groups: Recipes and Tools have a tree of their own.
    const names = (bar['/guide/'] ?? []).map((entry) => entry.text);
    expect(names).toEqual(['Getting started', 'Set up by toolchain', 'Essentials', 'In depth', 'Migrating']);
    expect(names).not.toContain('Advanced');
    const groups = bar['/recipes/'] ?? [];
    expect(groups.map((entry) => entry.text)).toEqual(['Recipes']);
    expect(groups[0]?.items.map((item) => [item.text, item.link])).toEqual([
      ['Node HTTP server', '/recipes/node-http'],
      ['NestJS', '/recipes/nestjs'],
      ['Nuxt', '/recipes/nuxt'],
      ['Going to production', '/recipes/production'],
    ]);
    expect(bar['/recipes/']).not.toEqual(bar['/guide/']);
  });

  it('the recipes stay within their prose words', () => {
    const limits: [string, number][] = [[NODE_HTTP, 600], [NESTJS, 400], [NUXT, 300], [PRODUCTION, 400]];
    for (const [file, limit] of limits) {
      const words = proseWords(read(file));
      expect(words, file).toBeGreaterThan(40);
      expect(words, file).toBeLessThanOrEqual(limit);
    }
  });

  it('each recipe follows the template', () => {
    for (const { file, title, example } of EXAMPLE_RECIPES) {
      const page = read(file);
      const all = headings(page);
      const h1 = all.filter((entry) => entry.level === 1);
      expect(h1.map((entry) => entry.text), `${file}: one H1`).toEqual([title]);
      expect(all[0]?.level, `${file}: the H1 comes first`).toBe(1);

      const h2 = all.filter((entry) => entry.level === 2);
      expect(h2.length, `${file}: steps and a full example`).toBeGreaterThanOrEqual(3);
      // A list of requirements sits between the H1 and the first H2.
      const intro = page.split('\n').slice(h1[0]!.line, h2[0]!.line - 1);
      expect(intro.filter((line) => /^[-*] \S/.test(line)).length, `${file}: requirements before the first H2`).toBeGreaterThan(0);

      const steps = h2.slice(0, -1);
      expect(steps.map((entry) => entry.text.replace(/^(\d+)\. .*/, '$1')), `${file}: numbered steps`).toEqual(steps.map((_, index) => String(index + 1)));
      for (const step of steps) {
        expect(/^\d+\. \S/.test(step.text), `${file}: "${step.text}" is numbered`).toBe(true);
        expect(/^```|^<<< /m.test(sectionAfter(page, step.line)), `${file}: "${step.text}" has a code block`).toBe(true);
      }
      const last = h2[h2.length - 1]!;
      expect(last.text, `${file}: the last H2`).toBe('Full example');
      expect(new RegExp(`\\]\\([^)]*/examples/${example}/?\\)`).test(sectionAfter(page, last.line)), `${file}: links examples/${example}`).toBe(true);
    }

    const production = read(PRODUCTION);
    expect(headings(production).filter((entry) => entry.level === 1).map((entry) => entry.text)).toEqual(['Going to production']);
    for (const name of ['node-http', 'nestjs', 'nuxt']) {
      expect(new RegExp(`\\]\\(/recipes/${name}[)#]`).test(production), `production.md links /recipes/${name}`).toBe(true);
    }
  });

  it('every include of a recipe points to an example region', () => {
    for (const { file } of EXAMPLE_RECIPES) {
      const page = read(file);
      const found = includes(page);
      expect(found.length, `${file}: includes code from an example`).toBeGreaterThan(0);
      for (const entry of found) {
        expect(entry.file.startsWith('examples/'), `${file}: ${entry.line}`).toBe(true);
        expect(existsSync(path.join(root, entry.file)), `${file}: ${entry.file} exists`).toBe(true);
        if (entry.region !== undefined) expect(regionsOf(entry.file), `${file}: ${entry.line}`).toContain(entry.region);
      }
      // The only code written in the page is a shell command.
      expect(fenceLanguages(page).filter((language) => !['sh', 'bash', 'shell'].includes(language)), `${file}: fenced blocks`).toEqual([]);
    }
  });

  it('node-http keeps its run commands', () => {
    const page = read(NODE_HTTP);
    expect(headings(page).filter((entry) => /what the tests prove/i.test(entry.text))).toEqual([]);
    expect(page).toMatch(/npm install -D [^\n]*esbuild[^\n]*@djodjonx\/neosyringe-plugin/);
    expect(page).toContain('node build.mjs');
    expect(page).toContain('node serve.mjs');
  });

  it('node-http installs the npm packages and names no unpublished API', () => {
    const page = read(NODE_HTTP);
    expect(page).toMatch(/^npm install [^\n]*@djodjonx\/neosyringe @djodjonx\/neosyringe-plugin$/m);
    const requirements = page.slice(0, page.indexOf('\n## ')).split('\n').filter((line) => line.startsWith('- '));
    const packages = requirements.filter((line) => line.includes('`@djodjonx/neosyringe`') && line.includes('`@djodjonx/neosyringe-plugin`'));
    expect(packages, 'one requirement names both packages').toHaveLength(1);
    expect(packages[0]).toMatch(/\bnpm\b/);
    expect(page).not.toMatch(/published version|packages of this repository/i);
  });

  it('production holds no audit word in any case', () => {
    expect(read(PRODUCTION)).not.toMatch(/cite|run id|qualification|candidate/i);
  });

  it('nestjs names the build command, ts-patch and versions', () => {
    const page = read(NESTJS);
    const pkg = JSON.parse(read('examples/nestjs/package.json')) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const plain = page.replace(/`/g, '');
    expect(pkg.scripts.build).toBe('neosyringe-tsc-guard && nest build');
    expect(plain).toContain(pkg.scripts.build);
    expect(pkg.scripts.prepare).toBe('ts-patch install -s');
    expect(plain).toContain(pkg.scripts.prepare);
    expect(pkg.devDependencies['ts-patch']).toBeDefined();
    expect(plain).toContain('ts-patch');
    expect(plain).toContain(`NestJS ${pkg.dependencies['@nestjs/core']?.replace(/^\^(\d+)\.\d+\.\d+$/, '$1')}`);
    expect(plain).toContain(`TypeScript ${pkg.devDependencies.typescript?.replace(/^~(\d+\.\d+)\.\d+$/, '$1')}`);
    expect(page).toMatch(/\]\((?:\.\.\/|\/)guide\/setup\/tsc(?:\.md)?[)#]/);
    expect(headings(page).filter((entry) => /rspack/i.test(entry.text))).toEqual([]);
  });

  it('nestjs page and example run NestJS 12', () => {
    const pkg = JSON.parse(read('examples/nestjs/package.json')) as {
      type: string;
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const majorOf = (range: string | undefined): string | undefined => /^[~^]?(\d+)\./.exec(range ?? '')?.[1];
    expect(pkg.type, 'the example is an ES module').toBe('module');
    for (const name of ['@nestjs/common', '@nestjs/core', '@nestjs/platform-express']) {
      expect(majorOf(pkg.dependencies[name]), name).toBe('12');
    }
    for (const name of ['@nestjs/cli', '@nestjs/schematics']) expect(majorOf(pkg.devDependencies[name]), name).toBe('12');
    expect(pkg.devDependencies.typescript).toMatch(/^~6\.0\.\d+$/);
    expect(majorOf(pkg.devDependencies['ts-patch'])).toBe('4');
    expect(pkg.scripts.build).toBe('neosyringe-tsc-guard && nest build');

    const plain = read(NESTJS).replace(/`/g, '');
    expect(plain).toContain('NestJS 12');
    expect(plain).toContain('TypeScript 6.0');
    expect(plain).toContain(`typescript@${pkg.devDependencies.typescript} ts-patch@4`);
    expect(plain).toContain(`scripts.build="${pkg.scripts.build}"`);
  });

  it('the old guide pages are gone, unlinked and redirected', () => {
    expect(OLD_PAGES.filter((file) => existsSync(path.join(root, file)))).toEqual([]);
    // A Markdown link to a removed page: `/guide/production-http`, `./production-support.md`, a full URL. Fences are skipped.
    const removed = /^(?:(?:\.{1,2}\/)*|.*\/guide\/)(?:production-http|production-support)(?:\.md)?(?:[#?].*)?$/;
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

    expect(REDIRECTS['/guide/production-http']).toBe('/recipes/node-http');
    expect(REDIRECTS['/guide/production-support']).toBe('/recipes/production');
    for (const url of ['/guide/production-http', '/guide/production-support', ...NEW_URLS]) expect(PUBLIC_URLS, url).toContain(url);
  });

  it('the recipes carry no legend and no Badge, and the sidebar lists the production page', () => {
    // No page of the site holds the legend of the old Badge, and no recipe holds a Badge.
    expect(markdownFiles('docs').filter((file) => /^#{1,6}[ \t]+Version markers\b/m.test(readFileSync(path.join(root, file), 'utf8')))).toEqual([]);
    for (const file of [NODE_HTTP, NESTJS, NUXT, PRODUCTION]) expect(read(file), file).not.toContain('<Badge');
    expect(read(NODE_HTTP).split('\n')[(headings(read(NODE_HTTP)).find((entry) => entry.level === 1)?.line ?? 1) - 1]).toBe('# Node HTTP server');

    // The sidebar keeps the production page (the pin of the deleted marker test).
    expect(read('docs/.vitepress/config.ts')).toContain("link: '/recipes/production'");
    expect(read('tests/ci/entry-pages.test.ts')).toContain("read('docs/recipes/production.md')");
  });

  it('the walkers read docs/recipes', () => {
    const walkers: [string, RegExp][] = [
      ['tests/ci/in-depth-pages.test.ts', /docs\/recipes/],
      ['tests/ci/docs-urls.test.ts', /'docs\/recipes'/],
      ['tests/ci/docs-style.test.ts', /'tools', 'recipes'/],
      ['tests/ci/prose-words.test.ts', /'docs\/recipes'/],
      ['tests/ci/workflows.test.ts', /docs\/recipes/],
      ['tests/e2e/getting-started.test.ts', /docs\/recipes/],
    ];
    expect(walkers.filter(([file, pattern]) => !pattern.test(readFileSync(path.join(root, file), 'utf8'))).map(([file]) => file)).toEqual([]);
    // The sidebar pins of the other groups follow the new links.
    const groups = ['tests/ci/essentials-pages.test.ts', 'tests/ci/migrating-pages.test.ts', 'tests/ci/in-depth-pages.test.ts'];
    for (const file of groups) {
      const text = readFileSync(path.join(root, file), 'utf8');
      expect(text, file).not.toContain("'/guide/production-http'");
      expect(text, file).not.toContain("'/guide/production-support'");
    }
    // The e2e test of the pilot reads the new page.
    expect(readFileSync(path.join(root, 'tests/e2e/production-http.test.ts'), 'utf8')).toContain("'docs/recipes/node-http.md'");
  });

  it('nuxt shows the project option and the Vite link', () => {
    const page = read(NUXT);
    const config = read('examples/nuxt/nuxt.config.ts');
    const option = /project: '([^']+)'/.exec(config)?.[0];
    expect(option, 'the example passes a project').toBeDefined();
    // The config is shown through an include whose region holds the option.
    const shown = includes(page).filter((entry) => entry.file === 'examples/nuxt/nuxt.config.ts');
    expect(shown.length, 'nuxt.config.ts is included').toBeGreaterThan(0);
    expect(shown.some((entry) => entry.region !== undefined && regionText(entry.file, entry.region).includes(option!))).toBe(true);
    // One sentence says why the option is there.
    const reasons = proseLines(page).filter(({ text }) => /\bproject\b/.test(text) && /tsconfig/.test(text) && !text.startsWith('#'));
    expect(reasons.length, 'a sentence names the project option and the tsconfig').toBeGreaterThan(0);
    expect(page).toMatch(/\]\((?:\.\.\/|\/)guide\/setup\/vite(?:\.md)?[)#]/);
  });

  it('nuxt shows the plugin and a container for server/', () => {
    const page = read(NUXT);
    const shown = includes(page).map((entry) => (entry.region === undefined ? '' : regionText(entry.file, entry.region))).join('\n');
    // Nitro builds server/, not Vite: without its own plugin a container there builds and then throws in the route.
    expect(shown).toMatch(/rollupConfig:[\s\S]*neoSyringePlugin\.rollup\(\{ project: '\.nuxt\/tsconfig\.server\.json' \}\)/);
    const files = includes(page).map((entry) => entry.file);
    expect(files).toEqual(expect.arrayContaining(['examples/nuxt/server/di/container.ts', 'examples/nuxt/server/api/time.get.ts']));
    expect(proseLines(page).some(({ text }) => text.includes('`server/`') && /Nitro/.test(text)), 'a sentence says who builds server/').toBe(true);
  });

  it('production holds the checklist items', () => {
    const page = read(PRODUCTION);
    const prose = proseLines(page).map(({ text }) => text).join('\n');
    expect(prose).toMatch(/\binitialize\b/);
    expect(prose).toMatch(/\bdestroy\b/);
    expect(prose).toMatch(/one scope per request/i);
    expect(prose).toContain('preserveSymlinks');
    expect(prose).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
  });

  it('where a component is checked', () => {
    const sentence = 'The production build checks a resolve call in a component; the dev server and the CLI do not. Put the call in a TypeScript module.';
    for (const file of ['docs/guide/setup/vite.md', NUXT]) {
      expect(proseLines(read(file)).map(({ text }) => text).join('\n'), file).toContain(sentence);
    }
  });
});
