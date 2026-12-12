import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { writeRedirectStubs } from '../../docs/.vitepress/redirect-stubs';
import { proseWords } from '../../scripts/docs/prose-words.mjs';
import { REDIRECTS } from '../../docs/.vitepress/redirects';

// #180: Introduction (guide/index.md), Quick start and Installation replace what-is, why and getting-started.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const NEW = ['docs/guide/index.md', 'docs/guide/quick-start.md', 'docs/guide/installation.md'] as const;
const OLD = ['docs/guide/what-is-neo-syringe.md', 'docs/guide/why-neo-syringe.md', 'docs/guide/getting-started.md'] as const;
const SETUP = ['vite', 'rollup', 'webpack', 'esbuild', 'tsc'] as const;
const MAX_WORDS: Record<(typeof NEW)[number], number> = {
  'docs/guide/index.md': 300,
  'docs/guide/quick-start.md': 300,
  'docs/guide/installation.md': 500,
};

function read(file: string): string {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The 1-based line of the first line that opens a fence or starts with `<<<`, counted from line 1 with the frontmatter. */
function firstCodeBlockLine(markdown: string): number {
  const at = markdown.split('\n').findIndex((text) => /^\s*(`{3,}|~{3,})/.test(text) || text.startsWith('<<<'));
  return at === -1 ? Number.POSITIVE_INFINITY : at + 1;
}

/** The text of one page before its `## Next` heading. */
function beforeNext(markdown: string): string {
  const at = markdown.search(/^## Next\b/m);
  return at === -1 ? markdown : markdown.slice(0, at);
}

describe('entry pages (#180)', () => {
  it('pages exist, old ones gone', () => {
    expect(NEW.filter((file) => !existsSync(path.join(root, file)))).toEqual([]);
    expect(OLD.filter((file) => existsSync(path.join(root, file)))).toEqual([]);
  });

  it('prose words', () => {
    for (const file of NEW) {
      const text = read(file);
      expect(text, `${file} is missing`).not.toBe('');
      expect(proseWords(text), file).toBeLessThanOrEqual(MAX_WORDS[file]);
    }
  });

  it('first code block', () => {
    for (const file of ['docs/guide/index.md', 'docs/guide/quick-start.md']) {
      const text = read(file);
      expect(text, `${file} is missing`).not.toBe('');
      expect(firstCodeBlockLine(text), file).toBeLessThanOrEqual(12);
    }
  });

  it('Quick start', () => {
    const page = read('docs/guide/quick-start.md');
    expect(page, 'quick-start.md is missing').not.toBe('');
    const headings = [...page.matchAll(/^## (.+)$/gm)].map((match) => match[1] ?? '');
    const next = headings.indexOf('Next');
    expect(next, 'no ## Next').toBeGreaterThanOrEqual(0);
    expect(headings.slice(0, next).map((heading) => /^(\d+)\. /.exec(heading)?.[1])).toEqual(['1', '2', '3']);

    const body = beforeNext(page);
    const fences = [...body.matchAll(/^```(\S*)\n[\s\S]*?^```$/gm)].map((match) => match[1] ?? '');
    expect(fences.filter((info) => !['bash', 'sh', 'shell', 'console'].includes(info)), 'a fenced block that is not a shell command').toEqual([]);
    const includes = [...body.matchAll(/^<<< (\S+)/gm)].map((match) => match[1] ?? '');
    expect(includes.filter((target) => !target.startsWith('@/../examples/')), 'an include outside examples/').toEqual([]);
    for (const region of ['logger', 'user-service', 'container', 'main']) {
      expect(includes.some((target) => target.startsWith('@/../examples/getting-started/') && target.endsWith(`#${region}`)), region).toBe(true);
    }
    expect(includes).toContain('@/../examples/setup/vite/vite.config.ts');
    expect(page).toContain('(/guide/resolving#where-the-build-checks-resolve)');
  });

  it('Installation', () => {
    const page = read('docs/guide/installation.md');
    expect(page, 'installation.md is missing').not.toBe('');
    const count = (needle: string): number => page.split(needle).length - 1;
    expect(count('~5.9.3 || ~6.0.3'), 'TypeScript range').toBe(1);
    expect(count('TypeScript 7 is not supported'), 'TypeScript 7 instruction').toBe(1);
    expect(count('[NeoSyringe] Could not find tsconfig.json in <project root>. Pass project to select a tsconfig.'), 'tsconfig message').toBe(1);
    for (const name of SETUP) expect(count(`](/guide/setup/${name})`), name).toBeGreaterThanOrEqual(1);
    expect(SETUP.filter((name) => page.includes(`](/guide/setup/${name})`))).toHaveLength(5);
    expect(page).not.toContain('neoSyringePlugin.');
  });

  it('redirects, nav, sidebar', async () => {
    expect(REDIRECTS['/guide/what-is-neo-syringe']).toBe('/guide/');
    expect(REDIRECTS['/guide/why-neo-syringe']).toBe('/guide/');
    expect(REDIRECTS['/guide/getting-started']).toBe('/guide/quick-start');

    const config = read('docs/.vitepress/config.ts');
    const { default: site } = await import('../../docs/.vitepress/config');
    const theme = (site as unknown as { themeConfig: { nav: { text: string; link?: string }[]; sidebar: Record<string, { text: string; items: { text: string; link: string }[] }[]> } }).themeConfig;
    // The first nav entry is the Guide, and it opens the Introduction.
    expect(theme.nav[0]).toEqual({ text: 'Guide', link: '/guide/' });
    const first = theme.sidebar['/guide/']?.[0];
    expect(first?.text).toBe('Getting started');
    expect(first?.items.map((item) => item.link)).toEqual(['/guide/', '/guide/quick-start', '/guide/installation']);
    for (const old of ['what-is-neo-syringe', 'why-neo-syringe', 'getting-started']) expect(config, old).not.toContain(`/guide/${old}'`);
  });

  it('legend and badges', () => {
    const legend = [
      '## Version markers',
      '',
      '<Badge type="tip" text="main only" /> marks a heading, a line or a code block that describes an API on the `main` branch that the published npm versions do not have yet. A page or section without it describes what the published versions do.',
      '',
      'The published versions are listed on npm (`npm view @djodjonx/neosyringe versions`). What each version changed is in the `CHANGELOG.md` of its package.',
    ].join('\n');
    expect(read('docs/recipes/production.md')).toContain(`\n${legend}\n`);
    for (const file of NEW) {
      const page = read(file);
      expect(page, `${file} is missing`).not.toBe('');
      expect(page, file).not.toContain('<Badge');
      expect(page, file).not.toContain('## Version markers');
    }
  });

  it('setup links', () => {
    for (const name of SETUP) {
      const page = read(`docs/guide/setup/${name}.md`);
      expect(page.split('](/guide/installation)').length - 1, name).toBe(2);
      expect(page, name).not.toContain('/guide/getting-started');
    }
  });

  it('RELEASE.md', () => {
    const release = read('RELEASE.md');
    expect(release).toContain('docs/guide/installation.md');
    expect(release).toContain('docs/guide/quick-start.md');
    expect(release).not.toContain('docs/guide/getting-started.md');
  });

  it('stub and client redirect to /neosyringe/guide/', () => {
    const SITE = '/neosyringe/guide/';
    const dir = mkdtempSync(path.join(tmpdir(), 'entry-pages-stubs-'));
    try {
      writeRedirectStubs(dir, REDIRECTS);
      for (const old of ['what-is-neo-syringe', 'why-neo-syringe']) {
        const stub = readFileSync(path.join(dir, `guide/${old}.html`), 'utf8');
        expect(stub, old).toContain(`location.replace(${JSON.stringify(SITE)} + location.hash)`);
        expect(stub, old).toContain(`<link rel="canonical" href="https://djodjonx.github.io${SITE}">`);
        expect(stub, old).toContain(`url=https://djodjonx.github.io${SITE}">`);
      }
      const quick = readFileSync(path.join(dir, 'guide/getting-started.html'), 'utf8');
      expect(quick).toContain('location.replace("/neosyringe/guide/quick-start.html" + location.hash)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    // The click inside the site: `redirectFor` of the theme, read from its source (the theme imports vitepress and css).
    const source = read('docs/.vitepress/theme/index.ts');
    const body = /function redirectFor\([\s\S]*?\n}\n/.exec(source)?.[0] ?? '';
    expect(body, 'redirectFor is in the theme').not.toBe('');
    const js = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const redirectFor = new Function('REDIRECTS', `${js}\nreturn redirectFor;`)(REDIRECTS) as (to: string, base: string) => string | undefined;
    expect(redirectFor('/neosyringe/guide/why-neo-syringe.html', '/neosyringe/')).toBe(SITE);
    expect(redirectFor('/neosyringe/guide/what-is-neo-syringe', '/neosyringe/')).toBe(SITE);
    expect(redirectFor('/neosyringe/guide/getting-started.html#x', '/neosyringe/')).toBe('/neosyringe/guide/quick-start.html#x');
  });
});
