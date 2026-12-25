import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { writeRedirectStubs } from '../../docs/.vitepress/redirect-stubs';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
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
  it('PUBLIC_URLS lists 88 paths and one anchor of the error reference per code', () => {
    const pages = PUBLIC_URLS.filter((url) => !url.includes('#'));
    expect(pages).toHaveLength(88);
    // One `/api/errors#<code>` anchor for each of the 36 codes of the error reference.
    expect(PUBLIC_URLS.filter((url) => url.startsWith('/api/errors#'))).toHaveLength(36);
    expect(PUBLIC_URLS).toHaveLength(124);
    expect(new Set(PUBLIC_URLS).size).toBe(124);
  });

  it('/guide/migration redirects to /guide/upgrading', () => {
    expect(REDIRECTS['/guide/migration']).toBe('/guide/upgrading');
    expect(PUBLIC_URLS).toContain('/guide/migration');
    expect(PUBLIC_URLS).toContain('/guide/upgrading');
  });

  it('PUBLIC_URLS equals the 50 docs sources plus the REDIRECTS keys, no key a source', () => {
    const fromSources = docsSources().map((file) => {
      const withoutExtension = file.slice(0, -'.md'.length);
      return withoutExtension === 'index' ? '/' : `/${withoutExtension}`;
    });
    expect(fromSources).toHaveLength(50);
    expect(fromSources.filter((url) => url in REDIRECTS)).toEqual([]);
    expect(sorted([...new Set(PUBLIC_URLS.map((url) => url.split('#')[0]!))])).toEqual(sorted([...fromSources, ...Object.keys(REDIRECTS)]));
  });
});

/** The tracked files under `paths`, from the index of the repository. */
function tracked(...paths: string[]): string[] {
  const result = spawnSync('git', ['ls-files', '-z', '--', ...paths], { cwd: repo, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split('\0').filter((file) => file !== '');
}

const MOVED_PAGES = [
  ...['candidate-changelog', 'compatibility', 'exact-archives', 'qualification', 'typescript-7'].map((name) => `release/${name}`),
  ...[
    'G04-incremental-session',
    'G15-light-loading',
    'T18-compilation-cost',
    'chunk-split-size',
    'esbuild-watch-files',
    'runtime-cost',
    'stage-d-fix',
    'stage-f-compile-overhead',
    'stage-h-final',
    'stage-j-final',
    'topic-01-09-14',
    'topic-02-13',
    'topic-16-override-many',
    'topic-20-alias',
  ].map((name) => `benchmarks/${name}`),
  'production-readiness',
];
const GITHUB_COPY = 'https://github.com/djodjonx/neosyringe/blob/main/contributing';
/** The three entry pages replaced by Introduction, Quick start and Installation (#180): they redirect to site pages. */
const ENTRY_REDIRECTS = {
  '/guide/what-is-neo-syringe': '/guide/',
  '/guide/why-neo-syringe': '/guide/',
  '/guide/getting-started': '/guide/quick-start',
  '/guide/basic-usage': '/guide/registering',
  '/guide/injection-types': '/guide/registering',
};
/** The three pages merged into the In depth pages (#182): scoped-injections into Parent containers, the other two into Container lifecycle. */
const IN_DEPTH_REDIRECTS = {
  '/guide/scoped-injections': '/guide/parent-container',
  '/guide/states-and-ownership': '/guide/container-states',
  '/guide/async-factories': '/guide/container-states',
  '/guide/closed-mode': '/guide/profiles',
  '/guide/generated-code': '/guide/how-it-works',
};

/** The guide page that became Upgrading (#183): the table of its breaking changes is a contributor file. */
const UPGRADING_REDIRECTS = { '/guide/migration': '/guide/upgrading' };

/** The two pages replaced by Migrate from another DI library and Comparison (#183). */
const MIGRATING_REDIRECTS = {
  '/guide/legacy-migration': '/guide/migrate-from-other-di',
  '/guide/alternatives': '/guide/comparison',
};

/** The three guides that became the Tools pages (#184). */
const TOOLS_REDIRECTS = {
  '/guide/cli': '/tools/cli',
  '/guide/ide-plugin': '/tools/editor',
  '/guide/graph-visualization': '/tools/graph',
};

/** The two production guides that became the Recipes pages (#184). */
const RECIPES_REDIRECTS = {
  '/guide/production-http': '/recipes/node-http',
  '/guide/production-support': '/recipes/production',
};

describe('the maintainer pages moved to contributing/', () => {
  it('no tracked file is left under the old docs paths and contributing holds the 373 files', () => {
    expect(tracked('docs/release', 'docs/benchmarks', 'docs/production-readiness.md', 'docs/public/.!81356!logo.png')).toEqual([]);
    expect(tracked('contributing')).toHaveLength(373);
  });

  it('REDIRECTS maps the 20 moved pages to their GitHub copy', () => {
    expect(MOVED_PAGES).toHaveLength(20);
    const expected = Object.fromEntries(
      MOVED_PAGES.map((page) => [`/${page}`, `${GITHUB_COPY}/${page === 'production-readiness' ? 'release/production-readiness' : page}.md`]),
    );
    expect(REDIRECTS).toEqual({ ...expected, ...ENTRY_REDIRECTS, ...IN_DEPTH_REDIRECTS, ...UPGRADING_REDIRECTS, ...MIGRATING_REDIRECTS, ...TOOLS_REDIRECTS, ...RECIPES_REDIRECTS });
    const files = new Set(tracked('contributing'));
    for (const target of Object.values(expected)) {
      expect(target.startsWith(`${GITHUB_COPY}/`), target).toBe(true);
      expect(files.has(`contributing/${target.slice(GITHUB_COPY.length + 1)}`), `${target} is a tracked file`).toBe(true);
    }
  });

  it('the stub of /release/qualification canonicals to the GitHub copy', () => {
    const { dist } = fixture();
    writeRedirectStubs(dist, REDIRECTS);
    const file = path.join(dist, 'release/qualification.html');
    expect(existsSync(file), 'dist/release/qualification.html is written').toBe(true);
    expect(readFileSync(file, 'utf8')).toContain(`<link rel="canonical" href="${GITHUB_COPY}/release/qualification.md">`);
  });

  it('docs pages link no moved page', () => {
    const link = /\]\((?:\.\.\/|\/)(?:release|benchmarks|production-readiness)(?=[/#)]|\.md)/;
    const offenders: string[] = [];
    for (const file of docsSources()) {
      readFileSync(path.join(repo, 'docs', file), 'utf8').split('\n').forEach((line, index) => {
        if (link.test(line)) offenders.push(`docs/${file}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it('no reader names a moved docs path', () => {
    const moved = /docs\/(?:release|benchmarks|production-readiness)/;
    const readers = tracked('tests', 'scripts', 'packages', '.github', 'README.md', 'RELEASE.md', 'docs/guide', 'docs/api', 'docs/tools', 'docs/recipes')
      .filter((file) => file !== 'tests/ci/docs-urls.test.ts')
      // The moved pages are readers too; their `data/` files are measured evidence and stay as they were.
      .concat(tracked('contributing').filter((file) => file.endsWith('.md') && !file.startsWith('contributing/benchmarks/data/')));
    const offenders: string[] = [];
    for (const file of readers) {
      let text: string;
      try {
        text = readFileSync(path.join(repo, file), 'utf8');
      } catch {
        continue;
      }
      text.split('\n').forEach((line, index) => {
        if (moved.test(line)) offenders.push(`${file}:${index + 1}`);
      });
    }
    expect(offenders).toEqual([]);
    const workflow = readFileSync(path.join(repo, '.github/workflows/qualification.yml'), 'utf8');
    expect(workflow).toContain('--ledger contributing/release/qualification-ledger.json');
    expect(readFileSync(path.join(repo, 'scripts/ci/consumer-dist.mjs'), 'utf8')).toContain('contributing/release/typescript-7.md');
  });
});

/**
 * What is wrong with the links of a page of `contributing/`: the page is read on GitHub, so a link is an `https://` URL,
 * an anchor of the same page, or a relative `.md` path to a tracked file of the same folder. Fences and code spans are skipped.
 */
function contributingLinkProblems(file: string, text: string, trackedFiles: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  let fence: string | undefined;
  text.split('\n').forEach((line, index) => {
    const marker = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (marker !== undefined) {
      if (fence === undefined) fence = marker[0]!;
      else if (fence === marker[0]) fence = undefined;
      return;
    }
    if (fence !== undefined) return;
    for (const match of line.replace(/`[^`]*`/g, '').matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1]!;
      const where = `${file}:${index + 1} ${target}`;
      if (target.startsWith('https://') || target.startsWith('#')) continue;
      if (target.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
        problems.push(`${where}: not a relative link`);
        continue;
      }
      const relative = target.split(/[#?]/)[0]!;
      if (!relative.endsWith('.md')) {
        problems.push(`${where}: not a .md file`);
        continue;
      }
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), relative));
      if (!resolved.startsWith('contributing/')) problems.push(`${where}: leaves contributing/`);
      else if (!trackedFiles.has(resolved)) problems.push(`${where}: no tracked file ${resolved}`);
    }
  });
  return problems;
}

describe('links of contributing/', () => {
  it('contributing links stay on GitHub or on tracked files', () => {
    const files = new Set(['contributing/release/a.md', 'contributing/release/b.md', 'contributing/benchmarks/c.md']);
    const check = (text: string): string[] => contributingLinkProblems('contributing/release/a.md', text, files);
    const fence = ['```md', '[x](/x)', '```', '~~~', '[y](nope)', '~~~'].join('\n');
    for (const good of [
      '',
      '[a](https://example.com/x) [b](#anchor) [c](./b.md#top) [d](../benchmarks/c.md)',
      fence,
      'a `[x](/x)` code span',
    ]) {
      expect(check(good), good).toEqual([]);
    }
    expect(check('[x](/x)')).toEqual(['contributing/release/a.md:1 /x: not a relative link']);
    expect(check('[x](b)')).toEqual(['contributing/release/a.md:1 b: not a .md file']);
    expect(check('[x](missing.md)')).toEqual(['contributing/release/a.md:1 missing.md: no tracked file contributing/release/missing.md']);
    expect(check('[x](../../guide/monorepos.md)')).toEqual(['contributing/release/a.md:1 ../../guide/monorepos.md: leaves contributing/']);
    expect(check('[x](../../../outside.md)')).toEqual(['contributing/release/a.md:1 ../../../outside.md: leaves contributing/']);
    expect(check('```\n[x](/x)\n```\n[y](/y)')).toEqual(['contributing/release/a.md:4 /y: not a relative link']);

    // The real tree. A missing folder fails here, on the count, not on a read.
    const pages = tracked('contributing').filter((file) => file.endsWith('.md'));
    expect(pages.length).toBeGreaterThanOrEqual(20);
    const all = new Set(tracked('contributing'));
    const problems = pages.flatMap((file) => contributingLinkProblems(file, readFileSync(path.join(repo, file), 'utf8'), all));
    expect(problems).toEqual([]);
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

  it('README link to a redirect key names the key, file and line', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/quick-start');
    const redirects = { '/guide/getting-started': '/guide/quick-start' };
    writeRedirectStubs(dist, redirects);
    readme(root, 'README.md', ['# Title', `[Start](${SITE}/guide/getting-started)`]);
    const problems = checkUrls({ dist, root, publicUrls: ['/guide/quick-start', '/guide/getting-started'], redirects });
    expect(problems).toEqual(['readme-link-redirect /guide/getting-started README.md:2']);
  });

  it('package README link to a redirect key names the package file and line', () => {
    const { root, dist } = fixture();
    page(dist, '/tools/cli');
    const redirects = { '/guide/cli': '/tools/cli' };
    writeRedirectStubs(dist, redirects);
    readme(root, 'packages/cli/README.md', ['', '', `See [Documentation](${SITE}/guide/cli).`]);
    const problems = checkUrls({ dist, root, publicUrls: ['/tools/cli', '/guide/cli'], redirects });
    expect(problems).toEqual(['readme-link-redirect /guide/cli packages/cli/README.md:3']);
  });

  it('README link to a final page next to a redirect key gives no readme-link-redirect', () => {
    const { root, dist } = fixture();
    page(dist, '/guide/quick-start');
    const redirects = { '/guide/getting-started': '/guide/quick-start' };
    writeRedirectStubs(dist, redirects);
    readme(root, 'README.md', [`[old](${SITE}/guide/getting-started)`, `[new](${SITE}/guide/quick-start)`]);
    const problems = checkUrls({ dist, root, publicUrls: ['/guide/quick-start', '/guide/getting-started'], redirects });
    // Only the line of the key is named: the line of the final page is clean.
    expect(problems).toEqual(['readme-link-redirect /guide/getting-started README.md:1']);
  });

  it('README link to a redirect key with an external target is reported', () => {
    const { root, dist } = fixture();
    const redirects = { '/release/typescript-7': 'https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md' };
    writeRedirectStubs(dist, redirects);
    readme(root, 'README.md', [`[status](${SITE}/release/typescript-7)`]);
    const problems = checkUrls({ dist, root, publicUrls: ['/release/typescript-7'], redirects });
    expect(problems).toEqual(['readme-link-redirect /release/typescript-7 README.md:1']);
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
    readme(root, 'README.md', [`[new](${SITE}/guide/cli#install)`]);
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

  it('check-urls exits 1 on a README link to a redirect key', () => {
    const { root, dist } = cliRoot();
    put(path.join(root, 'docs/.vitepress/public-urls.ts'), "export const PUBLIC_URLS: readonly string[] = ['/', '/guide/cli', '/guide/old']\n");
    put(path.join(root, 'docs/.vitepress/redirects.ts'), "export const REDIRECTS: Readonly<Record<string, string>> = { '/guide/old': '/guide/cli' }\n");
    writeRedirectStubs(dist, { '/guide/old': '/guide/cli' });
    readme(root, 'README.md', [`[old](${SITE}/guide/old)`]);
    const result = run(root, ['docs/.vitepress/dist']);
    expect(result.stdout.trim().split('\n')).toEqual(['readme-link-redirect /guide/old README.md:1']);
    expect(result.status).toBe(1);
  });
});

interface NavItem {
  text: string;
  link?: string;
  items?: NavItem[];
}

interface SidebarGroup {
  text: string;
  items: { text: string; link: string }[];
}

/** The `nav` and `sidebar` exports of the VitePress config; a missing export reads as empty, so the test fails on its assertion. */
async function siteMenus(): Promise<{ nav: NavItem[]; sidebar: Record<string, SidebarGroup[]> }> {
  const config = (await import('../../docs/.vitepress/config')) as unknown as { nav?: NavItem[]; sidebar?: Record<string, SidebarGroup[]> };
  return { nav: config.nav ?? [], sidebar: config.sidebar ?? {} };
}

const CHANGELOGS = 'https://github.com/djodjonx/neosyringe/blob/main/packages';

function linksOfGroup(tree: SidebarGroup[] | undefined, name: string): string[] {
  const found = (tree ?? []).find((group) => group.text === name);
  expect(found, `the tree has a group "${name}"`).toBeDefined();
  return (found?.items ?? []).map((item) => item.link);
}

describe('the nav and the sidebar of the site', () => {
  it('nav has 5 entries Guide, Tools, Reference, Recipes, Releases in order', async () => {
    const { nav } = await siteMenus();
    expect(nav.map((entry) => entry.text)).toEqual(['Guide', 'Tools', 'Reference', 'Recipes', 'Releases']);
    const entry = (text: string): NavItem | undefined => nav.find((item) => item.text === text);
    expect(entry('Guide')?.link).toBe('/guide/');
    expect(entry('Tools')?.items?.map((item) => item.link)).toEqual(['/tools/editor', '/tools/cli', '/tools/graph']);
    expect(entry('Reference')?.link).toBe('/api/functions');
    expect(entry('Recipes')?.items?.map((item) => item.link)).toEqual(['/recipes/node-http', '/recipes/nestjs', '/recipes/nuxt', '/recipes/production']);
    expect(entry('Releases')?.items?.length, 'Releases is a menu').toBeGreaterThan(0);
  });

  it('Releases lists the six package changelogs, GitHub and npm, and the six files exist', async () => {
    const { nav } = await siteMenus();
    const links = (nav.find((item) => item.text === 'Releases')?.items ?? []).map((item) => item.link);
    const packages = ['neosyringe', 'unplugin', 'core', 'cli', 'lsp', 'ui'];
    expect(links).toEqual([
      ...packages.map((dir) => `${CHANGELOGS}/${dir}/CHANGELOG.md`),
      'https://github.com/djodjonx/neosyringe',
      'https://www.npmjs.com/package/@djodjonx/neosyringe',
    ]);
    expect(packages.filter((dir) => !existsSync(path.join(repo, 'packages', dir, 'CHANGELOG.md')))).toEqual([]);
  });

  it('sidebar has the four trees and the groups of the guide tree', async () => {
    const { sidebar } = await siteMenus();
    expect(Object.keys(sidebar).sort()).toEqual(['/api/', '/guide/', '/recipes/', '/tools/']);
    const guide = sidebar['/guide/'];
    expect((guide ?? []).map((group) => group.text)).toEqual(['Getting started', 'Set up by toolchain', 'Essentials', 'In depth', 'Migrating']);
    expect(linksOfGroup(guide, 'Getting started')).toEqual(['/guide/', '/guide/quick-start', '/guide/installation']);
    expect(linksOfGroup(guide, 'Set up by toolchain')).toEqual(['vite', 'rollup', 'webpack', 'esbuild', 'tsc', 'bun', 'deno', 'development'].map((name) => `/guide/setup/${name}`));
    expect(linksOfGroup(guide, 'Essentials')).toEqual(
      ['concepts', 'registering', 'factories', 'resolving', 'lifecycle', 'partials', 'async', 'disposable', 'errors'].map((name) => `/guide/${name}`),
    );
    expect(linksOfGroup(guide, 'In depth')).toEqual(
      ['parent-container', 'scopes', 'container-states', 'aliases', 'multi', 'multi-containers', 'profiles', 'observability', 'testing', 'monorepos', 'how-it-works'].map(
        (name) => `/guide/${name}`,
      ),
    );
    expect(linksOfGroup(guide, 'Migrating')).toEqual(['/guide/migrate-from-other-di', '/guide/upgrading', '/guide/comparison']);
    expect((sidebar['/tools/'] ?? []).map((group) => group.text)).toEqual(['Tools']);
    expect(linksOfGroup(sidebar['/tools/'], 'Tools')).toEqual(['/tools/editor', '/tools/cli', '/tools/graph']);
    expect((sidebar['/recipes/'] ?? []).map((group) => group.text)).toEqual(['Recipes']);
    expect(linksOfGroup(sidebar['/recipes/'], 'Recipes')).toEqual(['/recipes/node-http', '/recipes/nestjs', '/recipes/nuxt', '/recipes/production']);
    expect((sidebar['/api/'] ?? []).map((group) => group.text)).toEqual(['Reference']);
    expect(linksOfGroup(sidebar['/api/'], 'Reference')).toHaveLength(8);
  });

  /** The site path of each page under docs/guide, tools, recipes and api: `guide/index.md` is `/guide/`. */
  function pagePaths(): string[] {
    return docsSources()
      .filter((file) => /^(guide|tools|recipes|api)\//.test(file))
      .map((file) => {
        const withoutExtension = file.slice(0, -'.md'.length);
        return withoutExtension.endsWith('/index') ? `/${withoutExtension.slice(0, -'index'.length)}` : `/${withoutExtension}`;
      });
  }

  /** What is wrong with the pages and the sidebar links: a page in no group, a page in two groups. */
  function groupProblems(pages: readonly string[], sidebar: Record<string, SidebarGroup[]>): string[] {
    const counts = new Map<string, number>();
    for (const tree of Object.values(sidebar)) {
      for (const group of tree) for (const item of group.items) counts.set(item.link, (counts.get(item.link) ?? 0) + 1);
    }
    return [
      ...pages.filter((page) => (counts.get(page) ?? 0) === 0).map((page) => `no group ${page}`),
      ...pages.filter((page) => (counts.get(page) ?? 0) > 1).map((page) => `two groups ${page}`),
    ];
  }

  it('every docs page is in the sidebar exactly once', async () => {
    const { sidebar } = await siteMenus();
    const pages = pagePaths();
    expect(pages, 'the walk reads the 49 pages of the four folders').toHaveLength(49);
    expect(groupProblems(pages, sidebar)).toEqual([]);
  });

  it('a page in no group and a page in two groups are named in the failure', async () => {
    const { sidebar } = await siteMenus();
    const pages = pagePaths();
    // The real sidebar, with Scopes taken out of In depth and Concepts added to Migrating.
    const broken = structuredClone(sidebar);
    const guide = broken['/guide/'] ?? [];
    const inDepth = guide.find((group) => group.text === 'In depth');
    if (inDepth) inDepth.items = inDepth.items.filter((item) => item.link !== '/guide/scopes');
    guide.find((group) => group.text === 'Migrating')?.items.push({ text: 'Core concepts', link: '/guide/concepts' });
    expect(groupProblems(pages, broken)).toEqual(['no group /guide/scopes', 'two groups /guide/concepts']);
    // The untouched sidebar has no problem.
    expect(groupProblems(pages, sidebar)).toEqual([]);
  });

  it('every nav and sidebar link is a page on disk and no REDIRECTS key', async () => {
    const { nav, sidebar } = await siteMenus();
    const navLinks = (items: readonly NavItem[]): string[] => items.flatMap((item) => [...(item.link === undefined ? [] : [item.link]), ...navLinks(item.items ?? [])]);
    const links = [...navLinks(nav), ...Object.values(sidebar).flatMap((tree) => tree.flatMap((group) => group.items.map((item) => item.link)))];
    expect(links.length, 'the nav and the sidebar hold links').toBeGreaterThan(50);
    const internal = links.filter((link) => link.startsWith('/'));
    const external = links.filter((link) => !link.startsWith('/'));
    expect(external.filter((link) => !link.startsWith('https://'))).toEqual([]);
    const source = (link: string): string => `docs${link.endsWith('/') ? `${link}index` : link}.md`;
    expect(internal.filter((link) => !existsSync(path.join(repo, source(link)))).map((link) => `no page ${link}`)).toEqual([]);
    expect(internal.filter((link) => link in REDIRECTS).map((link) => `redirect ${link}`)).toEqual([]);
  });
});

describe('READMEs and the site config', () => {
  /** `README.md`, then `packages/<name>/README.md`. */
  function readmes(): string[] {
    const files = ['README.md'];
    for (const entry of readdirSync(path.join(repo, 'packages')).sort()) {
      if (existsSync(path.join(repo, 'packages', entry, 'README.md'))) files.push(`packages/${entry}/README.md`);
    }
    return files;
  }

  const SITE_LINK = new RegExp(`${SITE.replaceAll('.', '\\.')}(?![\\w-])(/[^\\s)\\]>"'\`#<]*)?`, 'g');

  it('no README links a key of REDIRECTS', () => {
    const offenders: string[] = [];
    for (const file of readmes()) {
      readFileSync(path.join(repo, file), 'utf8').split('\n').forEach((text, index) => {
        for (const match of text.matchAll(SITE_LINK)) {
          const sitePath = (match[1] ?? '/').replace(/[.,;:!?]+$/, '').replace(/\.html$/, '') || '/';
          if (Object.hasOwn(REDIRECTS, sitePath)) offenders.push(`${file}:${index + 1} ${sitePath}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it('former README redirect links now link their targets', () => {
    // [file, line, link text, key it linked on the base].
    const former: [string, number, string, string][] = [
      ['README.md', 25, 'Getting Started', '/guide/getting-started'],
      ['README.md', 26, 'Why NeoSyringe?', '/guide/why-neo-syringe'],
      ['README.md', 45, 'production support boundaries', '/guide/production-support'],
      ['README.md', 146, 'Getting Started', '/guide/getting-started'],
      ['README.md', 147, 'Why NeoSyringe?', '/guide/why-neo-syringe'],
      ['README.md', 148, 'Injection Types', '/guide/injection-types'],
      ['README.md', 151, 'Scoped Injections', '/guide/scoped-injections'],
      ['README.md', 152, 'Legacy Migration', '/guide/legacy-migration'],
      ['README.md', 153, 'Migrating to Strict Contracts', '/guide/migration'],
      ['README.md', 154, 'States, Scopes and Ownership', '/guide/states-and-ownership'],
      ['README.md', 155, 'From Open to Closed', '/guide/closed-mode'],
      ['README.md', 156, 'Alternatives', '/guide/alternatives'],
      ['README.md', 157, 'Generated Code', '/guide/generated-code'],
      ['README.md', 158, 'CLI Validator', '/guide/cli'],
      ['README.md', 159, 'IDE Plugin', '/guide/ide-plugin'],
      ['README.md', 220, 'Getting Started guide', '/guide/getting-started'],
      ['README.md', 289, 'IDE Plugin Guide', '/guide/ide-plugin'],
      ['README.md', 302, 'CLI Guide', '/guide/cli'],
      ['packages/cli/README.md', 11, 'Documentation', '/guide/cli'],
      ['packages/lsp/README.md', 36, 'IDE Plugin Guide', '/guide/ide-plugin'],
      ['packages/ui/README.md', 10, 'Guide', '/guide/graph-visualization'],
      ['packages/unplugin/README.md', 13, 'Documentation', '/guide/getting-started'],
    ];
    const problems: string[] = [];
    for (const [file, line, text, key] of former) {
      const target = REDIRECTS[key] ?? '';
      expect(target.startsWith('/'), `${key} has an internal target`).toBe(true);
      const row = readFileSync(path.join(repo, file), 'utf8').split('\n')[line - 1] ?? '';
      const escaped = `${SITE}${target}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (!new RegExp(`${escaped}(?=["')>\\s]|$)`).test(row)) problems.push(`${file}:${line} does not link ${target}`);
      if (!row.includes(text)) problems.push(`${file}:${line} lost the link text "${text}"`);
    }
    expect(problems).toEqual([]);
  });

  it('config.ts keeps no ignoreDeadLinks', () => {
    expect(readFileSync(path.join(repo, 'docs/.vitepress/config.ts'), 'utf8')).not.toContain('ignoreDeadLinks');
  });
});
