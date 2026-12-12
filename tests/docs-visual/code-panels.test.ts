import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLIC_URLS } from '../../docs/.vitepress/public-urls';
import { SITE_BASE } from '../../docs/.vitepress/redirect-stubs';

// #188 part 4, the browser side: copy, check icon, tabs, facing panel, error cards and "no block scrolls sideways at 375 px".
// The site is the real build of docs/ (`vitepress build docs`), served under SITE_BASE, and read in Chromium.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'docs/.vitepress/dist');
const SLOW = 240_000;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function isFile(file: string): boolean {
  return existsSync(file) && statSync(file).isFile();
}

function pageFile(sitePath: string): string | undefined {
  const relative = sitePath.slice(1);
  const candidates = sitePath.endsWith('/') ? [path.join(dist, relative, 'index.html')] : [path.join(dist, `${relative}.html`), path.join(dist, relative, 'index.html')];
  return candidates.find(isFile);
}

function serve(): Server {
  return createServer((request, response) => {
    const url = decodeURIComponent((request.url ?? '/').split(/[?#]/)[0] ?? '/');
    const inside = url.startsWith(SITE_BASE) ? `/${url.slice(SITE_BASE.length)}` : undefined;
    const file = inside === undefined || inside.includes('..') ? undefined : path.extname(inside) ? [path.join(dist, inside)].find(isFile) : pageFile(inside);
    if (!file) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('not found');
      return;
    }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    response.end(readFileSync(file));
  });
}

let server: Server;
let origin = '';
let browser: Browser;

function url(page: string): string {
  return `${origin}${SITE_BASE.replace(/\/$/, '')}${page}`;
}

async function open(context: BrowserContext, page: string): Promise<Page> {
  const tab = await context.newPage();
  const response = await tab.goto(url(page), { waitUntil: 'load' });
  expect(response?.status(), page).toBe(200);
  // hydrated: the Vue app of VitePress is mounted
  await tab.waitForFunction(() => Boolean((document.getElementById('app') as unknown as { __vue_app__?: unknown } | null)?.__vue_app__));
  return tab;
}

/** The source text of the ts fence of a markdown page that holds `needle`. */
function fenceSource(file: string, needle: string): string {
  const fences = [...readFileSync(path.join(root, file), 'utf8').matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1] ?? '');
  const found = fences.find((fence) => fence.includes(needle));
  expect(found, `${file} has a fence with ${needle}`).toBeDefined();
  return (found ?? '').trimEnd();
}

beforeAll(async () => {
  const built = spawnSync(process.execPath, [path.join(root, 'node_modules/vitepress/bin/vitepress.js'), 'build', 'docs'], { cwd: root, encoding: 'utf8', timeout: 200_000 });
  expect(built.status, built.stdout + built.stderr).toBe(0);
  server = serve();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  browser = await chromium.launch();
}, SLOW);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
});

/** A context that may read and write the clipboard, at a width. */
async function context(width: number): Promise<BrowserContext> {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  return ctx;
}

/** Fake clock, paused once the page is up: the test moves the time. */
async function withClock(ctx: BrowserContext, page: string): Promise<Page> {
  const tab = await ctx.newPage();
  await tab.clock.install();
  const response = await tab.goto(url(page), { waitUntil: 'load' });
  expect(response?.status(), page).toBe(200);
  await tab.waitForFunction(() => Boolean((document.getElementById('app') as unknown as { __vue_app__?: unknown } | null)?.__vue_app__));
  await tab.clock.pauseAt((await tab.evaluate(() => Date.now())) + 100);
  return tab;
}

describe('docs code panels in the browser (#188 part 4)', () => {
  // A2
  it('copy gives the raw source of a multi-line block and the check shows 1.5 s but not 1.7 s', async () => {
    const ctx = await context(1440);
    try {
      const tab = await withClock(ctx, '/api/errors');
      const source = fenceSource('docs/api/errors.md', '// ❌ Fails the build, the CLI and the editor');
      expect(source).toContain('\n\n'); // a blank line
      expect(source).toMatch(/\n {2}return /); // an indent
      const block = tab.locator('div[class*="language-"]', { hasText: '// ❌ Fails the build, the CLI and the editor' }).first();
      const button = block.locator(':scope > button.copy');
      // button.copy is a direct child, `pre` is two siblings after it
      expect(await button.evaluate((el) => el.nextElementSibling?.nextElementSibling?.tagName)).toBe('PRE');
      await button.click();
      await expect.poll(() => button.evaluate((el) => el.classList.contains('copied'))).toBe(true);
      expect(await tab.evaluate(() => navigator.clipboard.readText())).toBe(source);
      await tab.clock.runFor(1500);
      expect(await button.evaluate((el) => el.classList.contains('copied')), 'the check is still shown at 1.5 s').toBe(true);
      await tab.clock.runFor(200);
      expect(await button.evaluate((el) => el.classList.contains('copied')), 'the check is gone at 1.7 s').toBe(false);

      // a shell block keeps the VitePress rule: the `$ ` prompt is not copied
      await tab.evaluate(() => {
        const clone = document.querySelector('div[class*="language-"]')!.cloneNode(true) as HTMLElement;
        clone.className = 'language-bash';
        clone.id = 'shell-probe';
        clone.querySelector('pre code')!.innerHTML = '<span class="line">$ npm install</span>\n<span class="line">  $ npm test</span>';
        document.querySelector('.vp-doc')!.prepend(clone);
      });
      await tab.locator('#shell-probe > button.copy').click();
      await expect.poll(() => tab.evaluate(() => navigator.clipboard.readText())).toBe('npm install\nnpm test');
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // A3
  it('no block of a built page scrolls sideways at 375 px', async () => {
    const ctx = await context(375);
    const pages = [...new Set(PUBLIC_URLS.map((entry) => entry.split('#')[0]!))];
    const sideways: string[] = [];
    let blocks = 0;
    try {
      const tab = await ctx.newPage();
      for (const page of pages) {
        const response = await tab.goto(url(page), { waitUntil: 'load' });
        expect(response?.status(), page).toBe(200);
        const found = await tab.evaluate(() => {
          const pres = [...document.querySelectorAll('div[class*="language-"] pre')] as HTMLElement[];
          return { count: pres.length, wide: pres.map((pre, index) => [index, pre.scrollWidth, pre.clientWidth] as const).filter(([, scroll, client]) => scroll > client) };
        });
        blocks += found.count;
        for (const [index, scroll, client] of found.wide) sideways.push(`${page} block ${index}: ${scroll} > ${client}`);
      }
    } finally {
      await ctx.close();
    }
    expect(blocks, 'the pages hold code blocks').toBeGreaterThan(100);
    expect(sideways).toEqual([]);
  }, SLOW);

  // A4
  it('arrow keys move between code group tabs', async () => {
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/guide/installation');
      const group = tab.locator('.vp-code-group').first();
      const tabs = group.locator('[role="tab"]');
      expect(await group.locator('[role="tablist"]').count()).toBe(1);
      const total = await tabs.count();
      expect(total).toBeGreaterThan(1);
      await tabs.first().focus();
      expect(await tabs.first().getAttribute('aria-selected')).toBe('true');
      // ArrowRight: focus and selection go to the next tab, and its block is the one shown
      await tab.keyboard.press('ArrowRight');
      expect(await tabs.nth(1).getAttribute('aria-selected')).toBe('true');
      expect(await tabs.first().getAttribute('aria-selected')).toBe('false');
      expect(await tabs.nth(1).evaluate((el) => document.activeElement === el)).toBe(true);
      expect(await group.locator('div[class*="language-"]').nth(1).evaluate((el) => el.classList.contains('active'))).toBe(true);
      // ArrowLeft goes back, and wraps from the first tab to the last one
      await tab.keyboard.press('ArrowLeft');
      expect(await tabs.first().getAttribute('aria-selected')).toBe('true');
      await tab.keyboard.press('ArrowLeft');
      expect(await tabs.nth(total - 1).getAttribute('aria-selected')).toBe('true');
      expect(await tabs.nth(total - 1).evaluate((el) => document.activeElement === el)).toBe(true);
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // #188 part 5, A3: the tab is no longer a label, so a click has to check the matching radio itself
  it('clicking a code group tab selects it and shows its block', async () => {
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/guide/installation');
      const group = tab.locator('.vp-code-group').first();
      const tabs = group.locator('[role="tab"]');
      expect(await tabs.count()).toBeGreaterThan(1);
      await tabs.nth(1).click();
      // the sync of aria-selected runs one tick after the click
      await expect.poll(() => tabs.nth(1).getAttribute('aria-selected')).toBe('true');
      expect(await tabs.nth(1).getAttribute('tabindex')).toBe('0');
      expect(await tabs.first().getAttribute('aria-selected')).toBe('false');
      expect(await tabs.first().getAttribute('tabindex')).toBe('-1');
      expect(await group.locator('div[class*="language-"]').nth(1).evaluate((el) => el.classList.contains('active'))).toBe(true);
      expect(await group.locator('div[class*="language-"]').first().evaluate((el) => el.classList.contains('active'))).toBe(false);
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // A6
  it('legend buttons toggle aria-pressed, pairs have markers, panes stack', async () => {
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/guide/how-it-works');
      const panel = tab.locator('.facing-panel');
      expect(await panel.count()).toBe(1);
      const buttons = panel.locator('.facing-legend button');
      const pairs = await buttons.count();
      expect(pairs).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < pairs; i++) expect(await buttons.nth(i).getAttribute('aria-pressed')).toBe('false');

      // one marker per pair in each pane, on the first line of the pair, numbered
      for (const pane of ['code', 'output']) {
        const markers = await panel.locator(`.facing-pane[data-pane="${pane}"] .line[data-pair-first]`).evaluateAll((lines) =>
          lines.map((line) => [line.getAttribute('data-pair'), getComputedStyle(line, '::before').content]),
        );
        expect(markers.map(([id]) => id), pane).toEqual(Array.from({ length: pairs }, (_, i) => String(i + 1)));
        expect(markers.map(([, content]) => content), pane).toEqual(Array.from({ length: pairs }, (_, i) => `"${i + 1}"`));
      }

      // a pressed button marks the lines of its pair in both panes, and one button at a time is pressed
      await buttons.nth(0).click();
      expect(await buttons.nth(0).getAttribute('aria-pressed')).toBe('true');
      expect(await panel.locator('.facing-pane[data-pane="code"] .line.is-on').count()).toBeGreaterThan(0);
      expect(await panel.locator('.facing-pane[data-pane="output"] .line.is-on').count()).toBeGreaterThan(0);
      expect(await panel.locator('.line.is-on:not([data-pair="1"])').count()).toBe(0);
      await buttons.nth(1).click();
      expect(await buttons.nth(0).getAttribute('aria-pressed')).toBe('false');
      expect(await buttons.nth(1).getAttribute('aria-pressed')).toBe('true');
      expect(await panel.locator('.line.is-on:not([data-pair="2"])').count()).toBe(0);
      await buttons.nth(1).click();
      expect(await buttons.nth(1).getAttribute('aria-pressed')).toBe('false');
      expect(await panel.locator('.line.is-on').count()).toBe(0);

      // side by side at 1440, stacked under 900 px
      const box = async (pane: string) => (await panel.locator(`.facing-pane[data-pane="${pane}"]`).boundingBox())!;
      const wide = { code: await box('code'), output: await box('output') };
      expect(wide.output.x).toBeGreaterThan(wide.code.x + wide.code.width - 1);
      expect(Math.abs(wide.output.y - wide.code.y)).toBeLessThan(2);
      await tab.setViewportSize({ width: 800, height: 900 });
      const narrow = { code: await box('code'), output: await box('output') };
      expect(narrow.output.y).toBeGreaterThanOrEqual(narrow.code.y + narrow.code.height - 1);
      expect(Math.abs(narrow.output.x - narrow.code.x)).toBeLessThan(2);
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // A8
  it('Copy link copies the URL and anchor, is 40 px, shows Copied 1.6 s, Badge kept', async () => {
    const ctx = await context(1440);
    try {
      const tab = await withClock(ctx, '/api/errors');
      const card = tab.locator('section.neo-error[data-code="NEO_CONFIG_UNSUPPORTED"]');
      // the version Badge stays in the card header
      expect(await card.locator('h2 .VPBadge').innerText()).toBe('main only');
      const button = card.locator('button.neo-copy-link');
      expect((await button.boundingBox())!.height).toBe(40);
      expect(await button.innerText()).toBe('Copy link');
      await button.click();
      await expect.poll(() => button.innerText()).toBe('Copied');
      expect(await tab.evaluate(() => navigator.clipboard.readText())).toBe(`${url('/api/errors')}#neo-config-unsupported`);
      await tab.clock.runFor(1500);
      expect(await button.innerText(), 'Copied at 1.5 s').toBe('Copied');
      await tab.clock.runFor(200);
      expect(await button.innerText(), 'Copy link at 1.7 s').toBe('Copy link');

      // under 820 px the button is an icon, still 40 px, still named
      await tab.setViewportSize({ width: 600, height: 900 });
      expect(await button.innerText()).toBe('');
      expect(await button.getAttribute('aria-label')).toBe('Copy link');
      const small = (await button.boundingBox())!;
      expect(small.height).toBe(40);
      expect(small.width).toBeGreaterThanOrEqual(40);
    } finally {
      await ctx.close();
    }
  }, SLOW);
});
