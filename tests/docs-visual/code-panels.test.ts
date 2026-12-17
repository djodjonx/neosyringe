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


/** A context at a width with an emulated colour scheme. */
async function schemeContext(width: number, scheme: 'light' | 'dark'): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
}

/** A page with the transitions off, so a computed colour is the final one. */
async function settled(ctx: BrowserContext, page: string): Promise<Page> {
  const tab = await open(ctx, page);
  await tab.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
  return tab;
}

/** `#rrggbb` as the `rgb(r, g, b)` that a computed style gives. */
function rgb(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255})`;
}

/**
 * The value of a token of DESIGN.md in a mode, as `rgb(r, g, b)`. A row of the colour table is `| names | light | dark | use |`,
 * a row of the code surface table `| names | value | use |`; several tokens of a row are separated by ` / `.
 */
function token(name: string, mode: 'light' | 'dark'): string {
  const design = readFileSync(path.join(root, 'DESIGN.md'), 'utf8');
  const row = design.split('\n').find((line) => line.startsWith('|') && [...(line.split('|')[1] ?? '').matchAll(/--([\w-]+)/g)].some((match) => match[1] === name));
  expect(row, `DESIGN.md has a row for --${name}`).toBeDefined();
  const cells = row!.split('|').map((cell) => cell.trim());
  const at = [...cells[1]!.matchAll(/--([\w-]+)/g)].findIndex((match) => match[1] === name);
  const hexes = (cell: string | undefined) => [...(cell ?? '').matchAll(/#[0-9a-f]{6}/g)].map((match) => match[0]);
  const light = hexes(cells[2])[at];
  const dark = hexes(cells[3])[at] ?? light;
  const hex = mode === 'dark' ? dark : light;
  expect(hex, `--${name} ${mode}`).toBeDefined();
  return rgb(hex!);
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

  // A6; #188 part 6, A5: pair 1 starts pressed and lit, so the first assertion of the old test (nothing pressed at rest) is rewritten
  it('legend buttons toggle aria-pressed, pairs have markers, panes stack', async () => {
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/guide/how-it-works');
      const panel = tab.locator('.facing-panel');
      expect(await panel.count()).toBe(1);
      const buttons = panel.locator('.facing-legend button');
      const pairs = await buttons.count();
      expect(pairs).toBeGreaterThanOrEqual(2);
      // at rest: pair 1 is pressed, the others are not
      for (let i = 0; i < pairs; i++) expect(await buttons.nth(i).getAttribute('aria-pressed'), `button ${i + 1} at rest`).toBe(i === 0 ? 'true' : 'false');

      // one marker per pair in each pane, on the first line of the pair, numbered
      for (const pane of ['code', 'output']) {
        const markers = await panel.locator(`.facing-pane[data-pane="${pane}"] .line[data-pair-first]`).evaluateAll((lines) =>
          lines.map((line) => [line.getAttribute('data-pair'), getComputedStyle(line, '::before').content]),
        );
        expect(markers.map(([id]) => id), pane).toEqual(Array.from({ length: pairs }, (_, i) => String(i + 1)));
        expect(markers.map(([, content]) => content), pane).toEqual(Array.from({ length: pairs }, (_, i) => `"${i + 1}"`));
      }

      // a pressed button marks the lines of its pair in both panes, and one button at a time is pressed
      expect(await panel.locator('.facing-pane[data-pane="code"] .line.is-on').count()).toBeGreaterThan(0);
      expect(await panel.locator('.facing-pane[data-pane="output"] .line.is-on').count()).toBeGreaterThan(0);
      expect(await panel.locator('.line.is-on:not([data-pair="1"])').count()).toBe(0);
      await buttons.nth(1).click();
      expect(await buttons.nth(0).getAttribute('aria-pressed')).toBe('false');
      expect(await buttons.nth(1).getAttribute('aria-pressed')).toBe('true');
      expect(await panel.locator('.line.is-on:not([data-pair="2"])').count()).toBe(0);
      expect(await panel.locator('.line.is-on[data-pair="2"]').count()).toBeGreaterThan(0);
      // a second click on the pressed button unpresses it: no pair is lit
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
  it('Copy link copies the URL and anchor, is 40 px, shows Copied 1.6 s, no Since slot', async () => {
    const ctx = await context(1440);
    try {
      const tab = await withClock(ctx, '/api/errors');
      const card = tab.locator('section.neo-error[data-code="NEO_CONFIG_UNSUPPORTED"]');
      // no entry of the page has a Since line (#186 part 1): no Badge in the h2, no Since slot in the header, no "main" anywhere
      expect(await card.locator('h2 .VPBadge').count()).toBe(0);
      expect(await card.locator('.neo-since').count()).toBe(0);
      expect(await tab.locator('section.neo-error .neo-since').count()).toBe(0);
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

  // #188 part 6, A1: the page, sidebar, dividers, tab underline, badge, outline marker and header read the tokens of DESIGN.md.
  // Per surface: the page and the header on the four pages; the sidebar, its divider, the outline and the header rule on the
  // pages that have them (not the home: it has no sidebar); the tab underline on the home, which holds the code group; the
  // badge on how-it-works and api/errors (a `VPBadge.tip` that the probe adds to the page: no page holds one since #186). Each element is asserted present before it is read.
  it('computed colours match the DESIGN.md tokens in light and dark', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const ctx = await schemeContext(1440, mode);
      try {
        const read = async (route: string, probe: () => unknown) => {
          const tab = await settled(ctx, route);
          const found = await tab.evaluate(probe as () => unknown);
          await tab.close();
          return found as Record<string, Record<string, string> | null>;
        };
        const probe = () => {
          const style = (selector: string, props: string[]) => {
            const el = document.querySelector(selector);
            return el ? Object.fromEntries(props.map((prop) => [prop, getComputedStyle(el).getPropertyValue(prop)])) : null;
          };
          // the first non transparent background, from the element up
          const grounded = (selector: string) => {
            for (let el = document.querySelector(selector) as Element | null; el; el = el.parentElement) {
              const colour = getComputedStyle(el).backgroundColor;
              if (colour !== 'rgba(0, 0, 0, 0)') return { 'background-color': colour };
            }
            return null;
          };
          const selected = document.querySelector('.vp-code-group .tabs [role="tab"][aria-selected="true"]');
          const added = document.createElement('span');
          added.className = 'VPBadge tip';
          added.textContent = 'probe';
          document.querySelector('.vp-doc')?.append(added);
          const badge = [...document.querySelectorAll('.vp-doc .VPBadge.tip')].find((el) => !el.closest('.neo-error'));
          return {
            body: style('body', ['background-color']),
            brand: grounded('.VPNavBar .title'),
            bar: grounded('.VPNavBar .content-body'),
            barRule: style('.VPNavBar .divider-line', ['background-color']),
            sidebar: style('.VPSidebar', ['background-color', 'border-right-color']),
            sidebarText: style('.VPSidebarItem.level-1:not(.is-active) .text', ['color']),
            outlineMarker: style('.VPDocAsideOutline .outline-marker', ['background-color']),
            tab: selected ? { 'background-color': getComputedStyle(selected, '::after').backgroundColor } : null,
            badge: badge ? { 'background-color': getComputedStyle(badge).backgroundColor, color: getComputedStyle(badge).color } : null,
          };
        };
        const t = (name: string) => token(name, mode);
        for (const route of ['/', '/api/errors', '/guide/quick-start', '/guide/how-it-works']) {
          const found = await read(route, probe);
          const at = `${route} ${mode}`;
          expect(found.body?.['background-color'], `${at} page`).toBe(t('bg'));
          expect(found.brand?.['background-color'], `${at} header brand cell`).toBe(t('bg'));
          expect(found.bar?.['background-color'], `${at} header bar`).toBe(t('bg'));
          if (route === '/') {
            expect(found.sidebar, 'the home has no sidebar').toBeNull();
            expect(found.tab, `${at} the home has a code group`).not.toBeNull();
            expect(found.tab?.['background-color'], `${at} tab underline`).toBe(t('pin-bg'));
            continue;
          }
          expect(found.sidebar, `${at} has a sidebar`).not.toBeNull();
          expect(found.sidebar?.['background-color'], `${at} sidebar`).toBe(t('bg2'));
          expect(found.sidebar?.['border-right-color'], `${at} sidebar divider`).toBe(t('line'));
          expect(found.sidebarText, `${at} has a sidebar item`).not.toBeNull();
          expect(found.sidebarText?.color, `${at} sidebar text`).toBe(t('mut'));
          expect(found.barRule, `${at} has a header rule`).not.toBeNull();
          expect(found.barRule?.['background-color'], `${at} header rule`).toBe(t('line'));
          if (route !== '/guide/how-it-works') {
            // how-it-works drops the outline
            expect(found.outlineMarker, `${at} has an outline`).not.toBeNull();
            expect(found.outlineMarker?.['background-color'], `${at} outline marker`).toBe(t('link'));
          }
          if (route === '/api/errors' || route === '/guide/how-it-works') {
            expect(found.badge, `${at} has a tip badge`).not.toBeNull();
            expect(found.badge?.['background-color'], `${at} badge`).toBe(t('tip-bg'));
            expect(found.badge?.color, `${at} badge text`).toBe(t('tip-ink'));
          }
        }
      } finally {
        await ctx.close();
      }
    }
  }, SLOW);

  // #188 part 6, A2: the home at 375 px keeps the five entries of the nav as a second header row
  it('the home at 375 px shows the nav as a second header row', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const ctx = await schemeContext(375, mode);
      try {
        const tab = await settled(ctx, '/');
        const found = await tab.evaluate(() => {
          const names = ['Guide', 'Tools', 'Reference', 'Recipes', 'Releases'];
          const header = document.querySelector('header.VPNav')!;
          return names.map((name) => {
            const el = [...header.querySelectorAll('a, button')].find((node) => (node.textContent ?? '').trim() === name && node.getClientRects().length > 0);
            const rect = el?.getBoundingClientRect();
            return { name, found: Boolean(el), top: rect?.top ?? -1, left: rect?.left ?? -1, right: rect?.right ?? -1 };
          });
        });
        for (const entry of found) {
          expect(entry.found, `${mode}: ${entry.name} is shown in the header`).toBe(true);
          // under the 62 px first row, inside the viewport
          expect(entry.top, `${mode}: ${entry.name} is in a second row`).toBeGreaterThanOrEqual(61);
          expect(entry.left).toBeGreaterThanOrEqual(0);
          expect(entry.right).toBeLessThanOrEqual(375);
        }
        // one row: the five entries share a top
        const tops = found.map((entry) => entry.top);
        expect(Math.max(...tops) - Math.min(...tops), `${mode}: one row`).toBeLessThan(3);
        expect(await tab.evaluate(() => document.documentElement.scrollWidth), `${mode}: no sideways scroll`).toBeLessThanOrEqual(375);
      } finally {
        await ctx.close();
      }
    }
  }, SLOW);

  // #188 part 6, A3: a wrapped line of a panel breaks after a space, a dot, a paren or a comma, never inside a word
  it('a panel line breaks only at the allowed points at 375 px', async () => {
    const ctx = await context(375);
    try {
      const tab = await open(ctx, '/guide/how-it-works');
      const found = await tab.evaluate(() => {
        const breaks: string[] = [];
        let wrapped = 0;
        const range = document.createRange();
        for (const line of document.querySelectorAll('.facing-pane .line')) {
          const rows: string[] = [];
          let top: number | null = null;
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            for (let at = 0; at < node.length; at++) {
              range.setStart(node, at);
              range.setEnd(node, at + 1);
              const rect = range.getClientRects()[0];
              if (!rect) continue;
              if (top === null || Math.round(rect.top) > top + 3) {
                rows.push('');
                top = Math.round(rect.top);
              }
              rows[rows.length - 1] += node.data[at];
            }
          }
          if (rows.length > 1) wrapped++;
          for (let row = 1; row < rows.length; row++) {
            const before = rows[row - 1]!.slice(-1);
            if (!' .(,'.includes(before)) breaks.push(`${rows[row - 1]!.slice(-12)}|${rows[row]!.slice(0, 12)}`);
          }
        }
        return { wrapped, breaks };
      });
      expect(found.wrapped, 'the panel has wrapped lines at 375 px').toBeGreaterThan(5);
      expect(found.breaks).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // #188 part 6, A4: the theme button is a 40 px box, its icon at the centre, a 1 px --line border, no fill
  it('the theme button is 40 px, centred icon, line border', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const ctx = await schemeContext(1440, mode);
      try {
        const tab = await settled(ctx, '/api/errors');
        const found = await tab.evaluate(() => {
          const button = document.querySelector('.VPNavBar .VPSwitchAppearance')!;
          const style = getComputedStyle(button);
          const box = button.getBoundingClientRect();
          const icon = [...button.querySelectorAll('.sun, .moon')].find((el) => Number(getComputedStyle(el).opacity) > 0)!;
          const at = icon.getBoundingClientRect();
          return {
            width: box.width,
            height: box.height,
            border: ['top', 'right', 'bottom', 'left'].map((side) => `${style.getPropertyValue(`border-${side}-width`)} ${style.getPropertyValue(`border-${side}-style`)} ${style.getPropertyValue(`border-${side}-color`)}`),
            fill: style.backgroundColor,
            dx: at.left + at.width / 2 - (box.left + box.width / 2),
            dy: at.top + at.height / 2 - (box.top + box.height / 2),
          };
        });
        expect([found.width, found.height], mode).toEqual([40, 40]);
        expect(found.border, mode).toEqual(Array.from({ length: 4 }, () => `1px solid ${token('line', mode)}`));
        expect(found.fill, `${mode} fill`).toBe('rgba(0, 0, 0, 0)');
        expect(Math.abs(found.dx), `${mode} icon x off centre`).toBeLessThanOrEqual(1);
        expect(Math.abs(found.dy), `${mode} icon y off centre`).toBeLessThanOrEqual(1);
      } finally {
        await ctx.close();
      }
    }
  }, SLOW);

  // #188 part 6, A5: the panes are as tall as each other, headed by their file, pair 1 is lit, the legend buttons are pills
  it('the facing panes are equal, labelled, lit, with pill legend', async () => {
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/guide/how-it-works');
      const panel = tab.locator('.facing-panel');
      const code = (await panel.locator('.facing-pane[data-pane="code"]').boundingBox())!;
      const output = (await panel.locator('.facing-pane[data-pane="output"]').boundingBox())!;
      expect(Math.abs(code.height - output.height), 'the panes have the same height').toBeLessThan(1);
      expect(await panel.locator('.facing-label').allInnerTexts()).toEqual(['container.ts', 'excerpt']);
      const buttons = panel.locator('.facing-legend button');
      expect(await buttons.nth(0).getAttribute('aria-pressed')).toBe('true');
      expect(await panel.locator('.facing-pane[data-pane="code"] .line.is-on[data-pair="1"]').count(), 'pair 1 is lit in the code pane').toBeGreaterThan(0);
      expect(await panel.locator('.facing-pane[data-pane="output"] .line.is-on[data-pair="1"]').count(), 'pair 1 is lit in the output').toBeGreaterThan(0);
      const radii = await buttons.evaluateAll((all) => all.map((button) => getComputedStyle(button).borderRadius));
      expect(radii.length).toBeGreaterThanOrEqual(2);
      expect(radii).toEqual(radii.map(() => '999px'));
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // #188 part 6, A6: the header reads code, kind, Copy link (and Since, only with a Since line: #186 part 1); the body is a definition list with a 100 px label column
  it('error card fields have a 100 px label column and stack', async () => {
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/api/errors');
      const card = tab.locator('section.neo-error[data-code="NEO_CONFIG_UNSUPPORTED"]');
      for (const part of ['.neo-error-head h2', '.neo-kind', 'button.neo-copy-link', 'dl.neo-fields']) {
        expect(await card.locator(part).count(), `the card has ${part}`).toBe(1);
      }
      expect(await card.locator('.neo-since').count(), 'the real page has no Since line, so no Since slot').toBe(0);
      const x = async (selector: string) => (await card.locator(selector).first().boundingBox())!.x;
      const head = (await card.locator('.neo-error-head').boundingBox())!;
      // left to right: the code, the kind, Copy link at the right of the header
      const order = [await x('.neo-error-head h2'), await x('.neo-kind'), await x('button.neo-copy-link')];
      expect(order).toEqual([...order].sort((a, b) => a - b));
      const copy = (await card.locator('button.neo-copy-link').boundingBox())!;
      expect(head.x + head.width - (copy.x + copy.width), 'Copy link is at the right of the header').toBeLessThanOrEqual(24);
      // Since: the slot that a Since line renders (the markup of the renderer, put before Copy link), the label in --code-mut, the value in --code-ink
      await card.locator('button.neo-copy-link').evaluate((button) => {
        button.insertAdjacentHTML('beforebegin', '<span class="neo-since"><span class="neo-since-label">Since</span><span class="neo-since-value">0.4.0</span></span>');
      });
      expect(await card.locator('.neo-since').count()).toBe(1);
      expect(await card.locator('.neo-since-label').evaluate((el) => [el.textContent, getComputedStyle(el).color])).toEqual(['Since', token('code-mut', 'light')]);
      expect(await card.locator('.neo-since-value').evaluate((el) => getComputedStyle(el).color)).toBe(token('code-ink', 'light'));

      // the body: a label column of 100 px, the blocks beside it
      const dl = card.locator('dl.neo-fields');
      expect(await dl.count()).toBe(1);
      const terms = await dl.locator('> dt').allInnerTexts();
      expect(terms[0]).toBe('Message');
      expect(terms.at(-1)).toBe('Example');
      const dt = (await dl.locator('> dt').first().boundingBox())!;
      const dd = (await dl.locator('> dd').first().boundingBox())!;
      expect(dt.width, 'the label column is 100 px').toBe(100);
      expect(dd.x).toBeGreaterThanOrEqual(dt.x + 100);
      expect(Math.abs(dd.y - dt.y), 'the label and its blocks start on one row').toBeLessThan(20);

      // under 820 px the label is over its blocks
      await tab.setViewportSize({ width: 800, height: 900 });
      const narrowDt = (await dl.locator('> dt').first().boundingBox())!;
      const narrowDd = (await dl.locator('> dd').first().boundingBox())!;
      expect(narrowDd.y).toBeGreaterThanOrEqual(narrowDt.y + narrowDt.height - 1);
      expect(Math.abs(narrowDd.x - narrowDt.x)).toBeLessThan(2);
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // #188 part 6, A7: the current page of the sidebar is --ink and 600
  it('the current sidebar item is ink 600 in light and dark', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const ctx = await schemeContext(1440, mode);
      try {
        for (const route of ['/guide/quick-start', '/api/errors']) {
          const tab = await settled(ctx, route);
          const current = tab.locator('.VPSidebarItem.is-active > .item > .link > .text');
          expect(await current.count(), `${route} ${mode} has a current item`).toBe(1);
          expect(await current.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).fontWeight]), `${route} ${mode}`).toEqual([token('ink', mode), '600']);
          await tab.close();
        }
      } finally {
        await ctx.close();
      }
    }
  }, SLOW);

  // #188 part 6, A9: the header shows the version of packages/neosyringe/package.json, in mono 13 px
  it('the header shows the published version of the package', async () => {
    const version = (JSON.parse(readFileSync(path.join(root, 'packages/neosyringe/package.json'), 'utf8')) as { version: string }).version;
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
    const ctx = await context(1440);
    try {
      const tab = await open(ctx, '/api/errors');
      const shown = await tab.evaluate((expected) => {
        const el = [...document.querySelectorAll('header.VPNav *')].find((node) => node.children.length === 0 && (node.textContent ?? '').trim().replace(/^v/, '') === expected);
        if (!el) return null;
        const style = getComputedStyle(el);
        return { text: (el.textContent ?? '').trim(), size: style.fontSize, family: style.fontFamily, visible: el.getClientRects().length > 0 };
      }, version);
      expect(shown, `the header shows ${version}`).not.toBeNull();
      expect(shown!.text).toMatch(new RegExp(`^v?${version.replaceAll('.', '\\.')}$`));
      expect(shown!.visible).toBe(true);
      expect(shown!.size).toBe('13px');
      expect(shown!.family).toContain('JetBrains Mono');
    } finally {
      await ctx.close();
    }
  }, SLOW);

  // #188 part 6, A10: every copy control draws the #i-copy glyph of the comp, none the clipboard of VitePress
  it('every copy control draws the same copy glyph', async () => {
    const glyph = { rect: { x: '8.5', y: '8.5', width: '11', height: '11', rx: '2' }, path: 'M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5' };
    const shapes = (svg: string) => {
      const rect = /<rect\b([^>]*)\/?>/.exec(svg)?.[1] ?? '';
      const attr = (name: string) => new RegExp(`\\b${name}=["']([^"']*)["']`).exec(rect)?.[1];
      return { rect: { x: attr('x'), y: attr('y'), width: attr('width'), height: attr('height'), rx: attr('rx') }, path: /<path\b[^>]*\bd=["']([^"']*)["']/.exec(svg)?.[1] };
    };
    const ctx = await context(1440);
    try {
      let masks = 0;
      for (const route of ['/guide/quick-start', '/api/errors', '/guide/how-it-works']) {
        const tab = await open(ctx, route);
        const images = await tab.locator('div[class*="language-"] > button.copy').evaluateAll((all) => all.map((button) => getComputedStyle(button, '::before').maskImage));
        expect(images.length, `${route} has copy buttons`).toBeGreaterThan(0);
        for (const image of images) {
          masks++;
          const uri = /^url\("data:image\/svg\+xml,(.*)"\)$/.exec(image)?.[1];
          expect(uri, `${route}: a copy button is drawn by a mask`).toBeDefined();
          expect(shapes(decodeURIComponent(uri!)), route).toEqual(glyph);
        }
        await tab.close();
      }
      expect(masks).toBeGreaterThan(3);

      // the home: the buttons draw the glyph from the sprite, whose symbol is the same
      const home = await open(ctx, '/');
      const uses = await home.locator('button.home-copy').evaluateAll((all) => all.map((button) => button.querySelector('use')?.getAttribute('href') ?? null));
      expect(uses.length).toBeGreaterThan(0);
      expect(uses).toEqual(uses.map(() => '#i-copy'));
      const symbol = await home.evaluate(() => document.getElementById('i-copy')?.outerHTML ?? '');
      expect(shapes(symbol)).toEqual(glyph);
      await home.close();
    } finally {
      await ctx.close();
    }
  }, SLOW);
});
