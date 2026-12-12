import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/docs/visual-check.mjs');

/** A Chromium launch and 16 full-page screenshots take longer than the 5 s default. */
const SLOW = 90_000;

const PAGES = ['/', '/api/errors', '/guide/quick-start', '/guide/how-it-works'] as const;
const WIDTHS = [375, 1440] as const;
const MODES = ['light', 'dark'] as const;

/** Where each site path sits in the built site, so both `x.html` and `x/index.html` are exercised. */
const FILES: Record<(typeof PAGES)[number], string> = {
  '/': 'index.html',
  '/api/errors': 'api/errors.html',
  '/guide/quick-start': 'guide/quick-start.html',
  '/guide/how-it-works': 'guide/how-it-works/index.html',
};

const NEUTRAL = '<p>Some text that fits any width.</p>';
const APPEARANCE = `<script>if(localStorage.getItem('vitepress-theme-appearance')==='dark')document.documentElement.classList.add('dark')</script>`;

interface Fixture {
  head?: string;
  body?: string;
  /** Pages left out of the built site. */
  without?: readonly string[];
}

const created: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-visual-'));
  created.push(dir);
  return dir;
}

function buildSite(fixture: Fixture): string {
  const dist = path.join(scratch(), 'dist');
  for (const page of PAGES) {
    if (fixture.without?.includes(page)) continue;
    const file = path.join(dist, FILES[page]);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      `<!doctype html><html><head><meta charset="utf-8"><title>${page}</title><style>body{margin:0}</style>${fixture.head ?? ''}</head><body><h1>${page}</h1>${fixture.body ?? NEUTRAL}</body></html>`,
    );
  }
  return dist;
}

function run(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', timeout: 80_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The slug of a site path in a PNG name: `/` is `index`, `/api/errors` is `api-errors`. */
function slug(page: string): string {
  return page === '/' ? 'index' : page.slice(1).replaceAll('/', '-');
}

function pngWidth(file: string): number {
  const bytes = readFileSync(file);
  expect(bytes.subarray(1, 4).toString('latin1'), `${file} is a PNG`).toBe('PNG');
  return bytes.readUInt32BE(16);
}

afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

describe('docs visual check', () => {
  describe('a page with a 600 px element', () => {
    let overflowing: ReturnType<typeof run>;
    let reported: ReturnType<typeof run>;

    beforeAll(() => {
      const dist = buildSite({ body: '<div style="width:600px;height:20px;background:#c00"></div>' });
      overflowing = run([dist, '--out', path.join(scratch(), 'png')]);
      reported = run([dist, '--report', '--out', path.join(scratch(), 'png')]);
    }, SLOW * 2);

    it('exits 1 and prints an overflow line for a 600 px element at 375 (A1)', () => {
      expect(overflowing.stdout.split('\n')).toContain('overflow / 375 light 600');
      expect(overflowing.stdout.split('\n')).toContain('overflow /api/errors 375 dark 600');
      expect(overflowing.stdout).not.toMatch(/^overflow \S+ 1440 /m);
      expect(overflowing.status).toBe(1);
    }, SLOW);

    it('--report prints the overflow line and exits 0 (A3)', () => {
      expect(reported.stdout.split('\n')).toContain('overflow / 375 light 600');
      expect(reported.status).toBe(0);
    }, SLOW);
  });

  describe('a site without overflow', () => {
    let dist: string;
    let out: string;
    let result: ReturnType<typeof run>;

    beforeAll(() => {
      dist = buildSite({});
      out = path.join(scratch(), 'missing', 'png');
      result = run([dist, '--out', out]);
    }, SLOW);

    it('exits 0 and writes a 375 px wide PNG per page, width and mode (A2)', () => {
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(result.stdout).not.toMatch(/^overflow /m);
      const expected = PAGES.flatMap((page) => WIDTHS.flatMap((width) => MODES.map((mode) => `${slug(page)}-${width}-${mode}.png`))).sort();
      expect(expected).toHaveLength(16);
      expect(readdirSync(out).sort()).toEqual(expected);
      for (const page of PAGES) {
        for (const mode of MODES) {
          expect(pngWidth(path.join(out, `${slug(page)}-375-${mode}.png`)), `${page} ${mode}`).toBe(375);
          expect(pngWidth(path.join(out, `${slug(page)}-1440-${mode}.png`)), `${page} ${mode}`).toBe(1440);
        }
      }
    }, SLOW);

    it('prints scrollWidth and viewport width for the four pages (A6)', () => {
      const lines = result.stdout.split('\n').filter((line) => line.startsWith('measure '));
      const expected = PAGES.flatMap((page) => WIDTHS.flatMap((width) => MODES.map((mode) => `measure ${page} ${width} ${mode} ${width} ${width}`)));
      expect(lines.sort()).toEqual(expected.sort());
    }, SLOW);
  });

  describe('the appearance', () => {
    let result: ReturnType<typeof run>;

    beforeAll(() => {
      // Its own script, no `auto` fallback and no matchMedia: only the stored key can add `.dark`.
      const dist = buildSite({
        head: `<style>.dark .wide{width:600px}</style>${APPEARANCE}`,
        body: '<div class="wide" style="height:20px;background:#c00"></div>',
      });
      result = run([dist, '--report', '--out', path.join(scratch(), 'png')]);
    }, SLOW);

    it('dark comes from the stored appearance, not the media query (A5)', () => {
      const lines = result.stdout.split('\n');
      expect(lines).toContain('overflow / 375 dark 600');
      expect(lines).toContain('measure / 375 dark 600 375');
      expect(lines.filter((line) => line.startsWith('overflow ') && line.includes(' light '))).toEqual([]);
      expect(lines).toContain('measure / 375 light 375 375');
    }, SLOW);
  });

  describe('a font that is late', () => {
    let result: ReturnType<typeof run>;

    beforeAll(() => {
      // The script's serve() cannot delay a real font: this stands in for one. `document.fonts.ready` resolves after ~400 ms, and
      // the page widens to 600 px in a `.then` on that same promise, so it is 600 px wide exactly when `ready` has resolved.
      const late = `<script>(function(){var ready=new Promise(function(done){setTimeout(done,400)});ready.then(function(){var wide=document.createElement('div');wide.style.cssText='width:600px;height:20px;background:#c00';document.body.appendChild(wide)});Object.defineProperty(document.fonts,'ready',{configurable:true,get:function(){return ready}})})()</script>`;
      const dist = buildSite({ head: late });
      result = run([dist, '--report', '--out', path.join(scratch(), 'png')]);
    }, SLOW);

    it('waits for document.fonts.ready before each shot', () => {
      const lines = result.stdout.split('\n');
      expect(lines).toContain('measure / 375 light 600 375');
      expect(lines).toContain('overflow / 375 light 600');
    }, SLOW);
  });

  describe('a bad input', () => {
    it('a missing dist dir exits non-zero and names the dir (A4)', () => {
      const result = run(['no-such-dist-dir', '--out', path.join(scratch(), 'png')]);
      expect(result.status).not.toBe(0);
      expect(result.stdout + result.stderr).toContain('no-such-dist-dir');
      expect(result.stderr).not.toContain('Cannot find module');
    }, SLOW);

    it('a missing page exits non-zero and names it, even with --report (A7)', () => {
      const dist = buildSite({ without: ['/guide/how-it-works'] });
      const out = path.join(scratch(), 'png');
      const result = run([dist, '--report', '--out', out]);
      expect(result.status).not.toBe(0);
      expect(result.status).not.toBeNull();
      expect(result.stdout + result.stderr).toContain('/guide/how-it-works');
      expect(result.stdout).not.toMatch(/^measure /m);
      expect(existsSync(out) ? readdirSync(out) : []).toEqual([]);
    }, SLOW);
  });
});
