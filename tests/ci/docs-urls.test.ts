import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { writeRedirectStubs } from '../../docs/.vitepress/redirect-stubs';
import { checkUrls } from '../../scripts/docs/check-urls.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(repo, 'scripts/docs/check-urls.mjs');
const SITE = 'https://djodjonx.github.io/neosyringe';

// The lines of a problem list are `<kind> <path> [<file:line>]`; chain and missing target are `<kind> <from> -> <to>`.

let roots: string[] = [];

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

/** A fixture repository root with an empty built site. */
function fixture(): { root: string; dist: string } {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-urls-'));
  roots.push(root);
  const dist = path.join(root, 'docs/.vitepress/dist');
  mkdirSync(dist, { recursive: true });
  return { root, dist };
}

function put(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A built page for the site path `/guide/cli` is `<dist>/guide/cli.html`, with one `id` for each anchor. */
function page(dist: string, sitePath: string, ids: readonly string[] = []): void {
  put(`${path.join(dist, sitePath)}.html`, `<html><body>${ids.map((id) => `<h2 id="${id}">${id}</h2>`).join('')}</body></html>`);
}

/** A README whose line `n` (1-based) holds `lines[n - 1]`. */
function readme(root: string, file: string, lines: readonly string[]): void {
  put(path.join(root, file), `${lines.join('\n')}\n`);
}

function sorted(lines: readonly string[]): string[] {
  return [...lines].sort();
}

function docsSources(): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(path.join(repo, 'docs', dir), { withFileTypes: true })) {
      if (entry.name === '.vitepress' || entry.name === 'node_modules' || entry.name === 'public') continue;
      const relative = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) walk(relative);
      else if (entry.name.endsWith('.md')) found.push(relative);
    }
  };
  walk('');
  return found;
}

describe('PUBLIC_URLS', () => {
  it('PUBLIC_URLS lists 51 paths', () => {
    expect(PUBLIC_URLS).toHaveLength(51);
    expect(new Set(PUBLIC_URLS).size).toBe(51);
  });

  it('PUBLIC_URLS matches the docs sources one to one', () => {
    const fromSources = docsSources().map((file) => {
      const withoutExtension = file.slice(0, -'.md'.length);
      return withoutExtension === 'index' ? '/' : `/${withoutExtension}`;
    });
    expect(sorted(PUBLIC_URLS.map((url) => url.split('#')[0]!))).toEqual(sorted(fromSources));
  });
});

describe('checkUrls', () => {
  it('redirect key absent from publicUrls is reported', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/cli');
    page(dist, '/guide/old');
    const problems = checkUrls({ dist, root, publicUrls: ['/guide/cli'], redirects: { '/guide/old': '/guide/cli' } });
    expect(problems).toEqual(['redirect-unlisted /guide/old']);
  });

  it('missing page names /guide/cli and each README file:line', () => {
    const { root, dist } = fixture();
    readme(root, 'README.md', ['# Title', `See ${SITE}/guide/cli.`, '', '', '', '', `[CLI](${SITE}/guide/cli)`]);
    readme(root, 'packages/cli/README.md', ['', `[docs](${SITE}/guide/cli)`]);
    const problems = checkUrls({ dist, root, publicUrls: ['/guide/cli'], redirects: {} });
    expect(sorted(problems)).toEqual(
      sorted([
        'missing-page /guide/cli',
        'readme-link /guide/cli README.md:2',
        'readme-link /guide/cli README.md:7',
        'readme-link /guide/cli packages/cli/README.md:2',
      ]),
    );
  });

  it('README link to a missing page names file and line', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/cli', ['install']);
    // A page that is built but not in publicUrls is no problem, with or without `.html`, an anchor or a trailing slash.
    readme(root, 'README.md', [`${SITE}/guide/nope`, `${SITE}/guide/cli.html#install`, `<${SITE}/guide/cli>`, `(${SITE}/)`]);
    put(path.join(dist, 'index.html'), '<html></html>');
    const problems = checkUrls({ dist, root, publicUrls: [], redirects: {} });
    expect(problems).toEqual(['readme-link /guide/nope README.md:1']);
  });

  it('redirect chain names both paths', () => {
    const { root, dist } = fixture();
    for (const sitePath of ['/a', '/b', '/guide/cli']) page(dist, sitePath);
    const problems = checkUrls({
      dist,
      root,
      publicUrls: ['/a', '/b', '/guide/cli'],
      redirects: { '/a': '/b', '/b': '/guide/cli' },
    });
    expect(problems).toEqual(['redirect-chain /a -> /b']);
  });

  it('redirect to a missing page names both paths', () => {
    const { root, dist } = fixture();
    for (const sitePath of ['/a', '/guide/cli']) page(dist, sitePath);
    const problems = checkUrls({ dist, root, publicUrls: ['/a', '/guide/cli'], redirects: { '/a': '/gone' } });
    expect(problems).toEqual(['redirect-target-missing /a -> /gone']);
  });

  it('missing anchor names the anchor', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/cli', ['ok']);
    page(dist, '/guide/old');
    // The anchor of a listed URL and the anchor of a redirect target are both read from the built target page.
    const listed = checkUrls({ dist, root, publicUrls: ['/guide/cli#ok', '/guide/cli#nope'], redirects: {} });
    expect(listed).toEqual(['anchor-missing /guide/cli#nope']);
    const target = checkUrls({
      dist,
      root,
      publicUrls: ['/guide/cli', '/guide/old'],
      redirects: { '/guide/old': '/guide/cli#nope' },
    });
    expect(target).toEqual(['anchor-missing /guide/cli#nope']);
  });

  it('map key without stub is stub-missing', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/cli');
    const problems = checkUrls({
      dist,
      root,
      publicUrls: ['/guide/cli', '/guide/old'],
      redirects: { '/guide/old': '/guide/cli' },
    });
    expect(problems).toEqual(['stub-missing /guide/old']);
  });

  it('map key with a page source is redirect-source-exists', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/cli');
    page(dist, '/guide/old');
    put(path.join(root, 'docs/guide/old.md'), '# Old\n');
    const problems = checkUrls({
      dist,
      root,
      publicUrls: ['/guide/cli', '/guide/old'],
      redirects: { '/guide/old': '/guide/cli' },
    });
    expect(problems).toEqual(['redirect-source-exists /guide/old docs/guide/old.md']);
  });

  it('empty map writes no stub and empty dist reports every page', () => {
    const { root, dist } = fixture();
    writeRedirectStubs(dist, {});
    expect(readdirSync(dist)).toEqual([]);
    const problems = checkUrls({ dist, root, publicUrls: ['/', '/guide/cli'], redirects: {} });
    expect(sorted(problems)).toEqual(['missing-page /', 'missing-page /guide/cli']);
  });

  it('a path served as index.html is a page', () => {
    const { root, dist } = fixture();
    // `/` is index.html, `/api` is api.html or api/index.html, `/guide/` is guide/index.html.
    put(path.join(dist, 'index.html'), '<html></html>');
    put(path.join(dist, 'api/index.html'), '<html></html>');
    put(path.join(dist, 'guide/index.html'), '<html></html>');
    readme(root, 'README.md', [`${SITE}/api`, `${SITE}/guide/`]);
    const problems = checkUrls({ dist, root, publicUrls: ['/', '/api', '/guide/'], redirects: {} });
    expect(problems).toEqual([]);
    // The other side: without `api/index.html` the same URL is a missing page, listed and linked.
    rmSync(path.join(dist, 'api/index.html'));
    const without = checkUrls({ dist, root, publicUrls: ['/', '/api', '/guide/'], redirects: {} });
    expect(sorted(without)).toEqual(['missing-page /api', 'readme-link /api README.md:1']);
  });
});

describe('redirect stubs', () => {
  it('stub holds canonical, noindex and location.replace with location.hash', () => {
    const { dist } = fixture();
    writeRedirectStubs(dist, { '/guide/old': '/guide/cli' });
    const file = path.join(dist, 'guide/old.html');
    expect(existsSync(file), 'dist/guide/old.html is written').toBe(true);
    const html = readFileSync(file, 'utf8');
    expect(html).toContain(`<link rel="canonical" href="${SITE}/guide/cli.html">`);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain(`<meta http-equiv="refresh" content="0; url=${SITE}/guide/cli.html">`);
    expect(html).toContain('location.replace("/neosyringe/guide/cli.html" + location.hash)');
  });

  it('external target stub keeps no hash and is not a missing target', () => {
    const { root, dist } = fixture();
    const target = 'https://github.com/djodjonx/neosyringe/blob/main/CHANGELOG.md';
    writeRedirectStubs(dist, { '/release/old': target });
    const file = path.join(dist, 'release/old.html');
    expect(existsSync(file), 'dist/release/old.html is written').toBe(true);
    const html = readFileSync(file, 'utf8');
    expect(html).toContain(`<link rel="canonical" href="${target}">`);
    expect(html).toContain(`location.replace("${target}")`);
    expect(html).not.toContain('location.hash');
    const problems = checkUrls({ dist, root, publicUrls: ['/release/old'], redirects: { '/release/old': target } });
    expect(problems).toEqual([]);
  });

  it('moved page with a redirect passes the check', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/cli', ['install']);
    readme(root, 'README.md', [`[old](${SITE}/guide/old)`, `[new](${SITE}/guide/cli#install)`]);
    const redirects = { '/guide/old': '/guide/cli#install' };
    writeRedirectStubs(dist, redirects);
    expect(existsSync(path.join(dist, 'guide/old.html')), 'the stub is written').toBe(true);
    const problems = checkUrls({ dist, root, publicUrls: ['/guide/cli', '/guide/old'], redirects });
    expect(problems).toEqual([]);
  });
});

describe('check-urls.mjs as a process', () => {
  /** A fixture root holding the two lists the CLI reads, and a built site that matches them. */
  function cliRoot(): { root: string; dist: string } {
    const { root, dist } = fixture();
    put(path.join(root, 'package.json'), '{"type":"module"}\n');
    put(path.join(root, 'docs/.vitepress/public-urls.ts'), "export const PUBLIC_URLS: readonly string[] = ['/', '/guide/cli']\n");
    put(path.join(root, 'docs/.vitepress/redirects.ts'), 'export const REDIRECTS: Readonly<Record<string, string>> = {}\n');
    put(path.join(dist, 'index.html'), '<html></html>');
    page(dist, '/guide/cli');
    return { root, dist };
  }

  function run(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  it('CLI exits 0, 1 and 2 as a real process', () => {
    const { root, dist } = cliRoot();
    const ok = run(root, ['docs/.vitepress/dist']);
    expect(ok).toMatchObject({ status: 0, stdout: '' });

    rmSync(path.join(dist, 'guide/cli.html'));
    const broken = run(root, ['docs/.vitepress/dist']);
    expect(broken.status).toBe(1);
    expect(broken.stdout.trim().split('\n')).toEqual(['missing-page /guide/cli']);

    for (const args of [[], ['docs/.vitepress/dist', 'extra'], ['docs/.vitepress/no-such-dist']]) {
      const usage = run(root, args);
      expect(usage.status, `args: ${args.join(' ')}`).toBe(2);
      expect(usage.stdout).toBe('');
      expect(usage.stderr).toContain('usage: node scripts/docs/check-urls.mjs <dist>');
    }
  });
});
