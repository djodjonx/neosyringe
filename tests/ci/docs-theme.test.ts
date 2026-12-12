import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMarkdownRenderer } from 'vitepress';
import { parse } from 'yaml';
import { describe, expect, it, vi } from 'vitest';
import config from '../../docs/.vitepress/config';

// #188 part 2: the token theme of DESIGN.md replaces the patched default VitePress theme.
// The checkers of A1 and A2 live in docs/.vitepress/markdown/page-guards.ts, the label rule of A7 in
// docs/.vitepress/markdown/table-labels.ts, the Mermaid sets in theme/mermaid-themes.ts, the glob registration in
// theme/register.ts. A module that is not there yet gives `{}`, so a test fails on its first assertion.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const THEME = 'docs/.vitepress/theme';

function read(rel: string): string {
  const file = path.join(root, rel);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

async function load<T>(rel: string): Promise<Partial<T>> {
  const file = path.join(root, rel);
  if (!existsSync(file)) return {};
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Partial<T>;
}

/** Every `.md` page under docs/, without the build output and the cache. */
function pages(dir = 'docs'): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'cache') continue;
      found.push(...pages(rel));
    } else if (entry.name.endsWith('.md')) found.push(rel);
  }
  return found.sort();
}

// ---------------------------------------------------------------- colour

type Rgb = readonly [number, number, number];

/** `#rrggbb` or `rgba(r,g,b,a)` over `ground`. */
function toRgb(value: string, ground?: Rgb): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex?.[1]) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = /^rgba\((\d+),(\d+),(\d+),(\.?\d*\.?\d+)\)$/.exec(value.replace(/\s/g, ''));
  if (!rgba || !ground) throw new Error(`not a colour: ${value}`);
  const alpha = Number(rgba[4]);
  const channels = [Number(rgba[1]), Number(rgba[2]), Number(rgba[3])];
  return [0, 1, 2].map((i) => Math.round(channels[i]! * alpha + ground[i]! * (1 - alpha))) as unknown as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(fg: Rgb, bg: Rgb): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a! + 0.05) / (b! + 0.05);
}

/** Lower-case, no spaces, `0.34` is `.34`. */
function norm(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '').replace(/(^|[^\d])0\./g, '$1.');
}

// ---------------------------------------------------------------- DESIGN.md

interface Tokens {
  light: Map<string, string>;
  dark: Map<string, string>;
  surface: Map<string, string>;
}

function cellValue(part: string): string {
  const code = /`([^`]+)`/.exec(part);
  return norm(code ? code[1]! : part.trim());
}

/** The token tables of DESIGN.md. `a / b` rows split, a single value of a code-surface row serves every token of the row. */
function designTokens(markdown: string): Tokens {
  const tokens: Tokens = { light: new Map(), dark: new Map(), surface: new Map() };
  let table: 'colour' | 'surface' | undefined;
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) {
      table = undefined;
      continue;
    }
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells[0] === 'Token') {
      table = cells[1] === 'Light' ? 'colour' : cells[1] === 'Value' ? 'surface' : undefined;
      continue;
    }
    const names = [...(cells[0] ?? '').matchAll(/`(--[\w-]+)`/g)].map((m) => m[1]!);
    if (!table || names.length === 0) continue;
    const split = (cell: string): string[] => {
      const parts = cell.split(' / ').map(cellValue);
      return parts.length === names.length ? parts : names.map(() => parts[0]!);
    };
    if (table === 'colour') {
      const light = split(cells[1] ?? '');
      const dark = split(cells[2] ?? '');
      names.forEach((name, i) => {
        tokens.light.set(name, light[i]!);
        tokens.dark.set(name, dark[i]!);
      });
    } else {
      const value = split(cells[1] ?? '');
      names.forEach((name, i) => tokens.surface.set(name, value[i]!));
    }
  }
  return tokens;
}

// ---------------------------------------------------------------- CSS

interface CssRule {
  at: string[];
  selectors: string[];
  decls: Map<string, string>;
}

function parseCss(css: string): CssRule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  const stack: { at: boolean; prelude: string; rule?: CssRule }[] = [];
  let buf = '';
  let paren = 0;
  let quote = '';
  const flush = () => {
    const top = stack[stack.length - 1];
    const decl = buf.trim();
    buf = '';
    if (!top?.rule || !decl) return;
    const colon = decl.indexOf(':');
    if (colon > 0) top.rule.decls.set(decl.slice(0, colon).trim().toLowerCase(), decl.slice(colon + 1).trim());
  };
  for (const ch of text) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === '(') {
      paren++;
      buf += ch;
    } else if (ch === ')') {
      paren--;
      buf += ch;
    } else if (ch === '{' && paren === 0) {
      const prelude = buf.trim().replace(/\s+/g, ' ');
      buf = '';
      if (prelude.startsWith('@') && !prelude.startsWith('@font-face')) stack.push({ at: true, prelude });
      else {
        const rule: CssRule = {
          at: stack.filter((s) => s.at).map((s) => s.prelude),
          selectors: prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
          decls: new Map(),
        };
        rules.push(rule);
        stack.push({ at: false, prelude, rule });
      }
    } else if (ch === ';' && paren === 0) flush();
    else if (ch === '}' && paren === 0) {
      flush();
      stack.pop();
    } else buf += ch;
  }
  return rules;
}

/** The css files of the theme, `theme/**` any depth. */
function themeCssFiles(dir = THEME): string[] {
  const full = path.join(root, dir);
  if (!existsSync(full)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) found.push(...themeCssFiles(rel));
    else if (entry.name.endsWith('.css')) found.push(rel);
  }
  return found.sort();
}

function themeRules(): CssRule[] {
  return themeCssFiles().flatMap((file) => parseCss(read(file)));
}

/** The declarations of the rules whose selector list holds `selector`, under the exact at-rules `at`. */
function declsOf(rules: CssRule[], selector: string, at: string[] = []): Map<string, string> {
  const merged = new Map<string, string>();
  for (const rule of rules) {
    if (rule.at.join('|') !== at.join('|') || !rule.selectors.includes(selector)) continue;
    for (const [prop, value] of rule.decls) merged.set(prop, value);
  }
  return merged;
}

// ---------------------------------------------------------------- tests

interface Guards {
  findStyleViolations(markdown: string): string[];
  findEmojiViolations(markdown: string): string[];
}

describe('docs theme (#188 part 2)', () => {
  it('no style in any page', async () => {
    const guards = await load<Guards>('docs/.vitepress/markdown/page-guards.ts');
    expect(typeof guards.findStyleViolations, 'page-guards exports findStyleViolations').toBe('function');
    const check = guards.findStyleViolations!;

    expect(check('# T\n\n<style>\n.a { color: red }\n</style>\n')).toHaveLength(1);
    expect(check('# T\n\n<div style="color: red">x</div>\n')).toHaveLength(1);
    expect(check("# T\n\n<p STYLE='x'>x</p>\n")).toHaveLength(1);
    expect(check('# T\n\n```html\n<style>.a{}</style>\n<p style="x">y</p>\n```\n')).toEqual([]);
    expect(check('# T\n\n<<< @/snippets/style=demo.html\n')).toEqual([]);
    expect(check('---\ndescription: a style="x" and <style> in the head\n---\n\n# T\n')).toEqual([]);
    expect(check('# T\n\n```html\n<style>x</style>\n```\n\n<style>y</style>\n')).toHaveLength(1);

    const hits = pages().flatMap((page) => check(read(page)).map((hit) => `${page}:${hit}`));
    expect(hits).toEqual([]);
  });

  it('no emoji in a heading', async () => {
    const guards = await load<Guards>('docs/.vitepress/markdown/page-guards.ts');
    expect(typeof guards.findEmojiViolations, 'page-guards exports findEmojiViolations').toBe('function');
    const check = guards.findEmojiViolations!;

    expect(check('# Done ✅\n')).toHaveLength(1);
    expect(check('# T\n\n## ⭐ Stars\n')).toHaveLength(1);
    expect(check('### Love ❤️\n')).toHaveLength(1);
    expect(check('# T\n\n```md\n# ✅ a comment, not a heading\n```\n')).toEqual([]);
    expect(check('# Plain heading\n\nA ✅ in a paragraph is not a heading.\n')).toEqual([]);
    expect(check('---\nhero:\n  name: "⭐ NeoSyringe"\n---\n')).toHaveLength(1);
    expect(check('---\nfeatures:\n  - title: Fast\n    details: "✅ checked"\n---\n')).toHaveLength(1);
    expect(check('---\nhero:\n  name: NeoSyringe\nfeatures:\n  - title: Fast\n    details: Plain.\n---\n\n# T\n')).toEqual([]);

    const hits = pages().flatMap((page) => check(read(page)).map((hit) => `${page}:${hit}`));
    expect(hits).toEqual([]);
  });

  it('DESIGN.md tokens are in the theme CSS', () => {
    const tokens = designTokens(read('DESIGN.md'));
    expect(tokens.light.size, 'DESIGN.md colour table').toBeGreaterThanOrEqual(24);
    expect(tokens.surface.size, 'DESIGN.md code surface table').toBeGreaterThanOrEqual(14);
    // Rows that need a rule of their own.
    expect(tokens.light.get('--trace-o')).toBe('.38');
    expect(tokens.dark.get('--trace-o')).toBe('.30');
    expect(tokens.light.get('--glow')).toBe('rgba(34,211,238,.34)');
    expect(tokens.surface.get('--com')).toBe('#86a2ac');
    expect(tokens.surface.get('--num')).toBe('#fdba74');
    expect(tokens.surface.has('gutter numbers')).toBe(false);

    const rules = themeRules();
    const light = declsOf(rules, ':root');
    const dark = declsOf(rules, '.dark');
    const dataDark = declsOf(rules, ':root[data-theme="dark"]');
    const media = declsOf(rules, ':root:not([data-theme="light"])', ['@media (prefers-color-scheme: dark)']);
    expect(media.size, 'the prefers-color-scheme dark block').toBeGreaterThanOrEqual(24);
    const wrong: string[] = [];
    for (const [name, value] of tokens.light) {
      if (norm(light.get(name) ?? '') !== value) wrong.push(`:root ${name} ${light.get(name)} != ${value}`);
      const expected = tokens.dark.get(name)!;
      if (norm(dark.get(name) ?? '') !== expected) wrong.push(`.dark ${name} ${dark.get(name)} != ${expected}`);
      if (norm(dataDark.get(name) ?? '') !== expected) wrong.push(`[data-theme=dark] ${name} ${dataDark.get(name)} != ${expected}`);
      if (norm(media.get(name) ?? '') !== expected) wrong.push(`@media dark ${name} ${media.get(name)} != ${expected}`);
    }
    for (const [name, value] of tokens.surface) {
      if (norm(light.get(name) ?? '') !== value) wrong.push(`:root ${name} ${light.get(name)} != ${value}`);
    }
    expect(wrong).toEqual([]);

    // The media block guards on data-theme="light": the toggle of VitePress only sets `.dark`, so a head script sets data-theme.
    const script = (config.head ?? []).find((entry) => entry[0] === 'script' && String(entry[2] ?? '').includes('data-theme'));
    expect(script, 'a head script that sets data-theme').toBeDefined();
    const classes = new Set<string>();
    const attrs = new Map<string, string>();
    const observers: (() => void)[] = [];
    class Observer {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe(): void {}
    }
    const documentElement = {
      classList: { contains: (name: string) => classes.has(name) },
      setAttribute: (name: string, value: string) => attrs.set(name, value),
    };
    new Function('document', 'MutationObserver', String(script![2]))({ documentElement }, Observer);
    expect(attrs.get('data-theme'), 'light on load').toBe('light');
    classes.add('dark');
    observers.forEach((notify) => notify());
    expect(attrs.get('data-theme'), 'dark after the toggle').toBe('dark');
    classes.delete('dark');
    observers.forEach((notify) => notify());
    expect(attrs.get('data-theme'), 'light after the toggle back').toBe('light');
  });

  it('text tokens reach 4.5:1', () => {
    const tokens = designTokens(read('DESIGN.md'));
    expect(tokens.light.size, 'DESIGN.md colour table').toBeGreaterThanOrEqual(24);
    const failures: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      const get = (name: string): string => tokens[theme].get(name) ?? tokens.surface.get(name) ?? '';
      const ground = toRgb(get('--bg'));
      const check = (fg: string, bg: string) => {
        const back = toRgb(get(bg), ground);
        const ratio = contrast(toRgb(get(fg), back), back);
        if (!(ratio >= 4.5)) failures.push(`${theme} ${fg} on ${bg} ${ratio.toFixed(2)}`);
      };
      for (const fg of ['--ink', '--mut', '--link', '--acc-ink']) for (const bg of ['--bg', '--bg2']) check(fg, bg);
      check('--ink', '--icode');
      check('--on-acc', '--acc');
      check('--warn-ink', '--warn-bg');
      check('--tip-ink', '--tip-bg');
      for (const fg of ['--code-ink', '--code-mut', '--kw', '--str', '--com', '--typ', '--err-ink']) check(fg, '--surf');
      check('--pin-ink', '--pin-bg');
      // Code text on a highlighted line: --hl is translucent, composited over --surf.
      const surf = toRgb(get('--surf'));
      const hl = toRgb(get('--hl'), surf);
      const ratio = contrast(toRgb(get('--code-ink')), hl);
      if (!(ratio >= 4.5)) failures.push(`${theme} --code-ink on --hl over --surf ${ratio.toFixed(2)}`);
    }
    expect(failures).toEqual([]);
  });

  it('docs/public byte budgets', () => {
    const dir = path.join(root, 'docs/public');
    const size = (name: string): number => (existsSync(path.join(dir, name)) ? statSync(path.join(dir, name)).size : Infinity);
    const over = readdirSync(dir)
      .filter((name) => statSync(path.join(dir, name)).isFile() && size(name) > 100_000)
      .map((name) => `${name} ${size(name)}`);
    expect(over, 'no file of docs/public over 100,000 bytes').toEqual([]);
    expect(size('logo.png'), 'logo.png').toBeLessThanOrEqual(100_000);
    expect(size('logo-hero.webp'), 'logo-hero.webp').toBeLessThanOrEqual(30_000);
    expect(size('logo-header.webp'), 'logo-header.webp').toBeLessThanOrEqual(8_000);

    const png = readFileSync(path.join(dir, 'logo.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)], 'logo.png is square').toSatisfy((d: number[]) => d[0] === d[1] && d[0]! > 0);
    expect(webpSize(readFileSync(path.join(dir, 'logo-hero.webp'))), 'hero is 480 px wide, square').toEqual([480, 480]);
    expect(webpSize(readFileSync(path.join(dir, 'logo-header.webp'))), 'header is 68 px high, square').toEqual([68, 68]);
  });

  it('config.ts serves no file over budget', () => {
    const theme = config.themeConfig as { logo?: string };
    expect(theme.logo, 'the header logo is the small file').toBe('/logo-header.webp');
    const head = config.head ?? [];
    const icon = head.find((entry) => entry[0] === 'link' && (entry[1] as Record<string, string>).rel === 'icon');
    expect((icon?.[1] as Record<string, string> | undefined)?.href, 'favicon').toBe('/logo.png');
    const og = head.find((entry) => entry[0] === 'meta' && (entry[1] as Record<string, string>).property === 'og:image');
    expect((og?.[1] as Record<string, string> | undefined)?.content, 'og:image').toBe('/logo.png');

    const served = [theme.logo, (icon?.[1] as Record<string, string> | undefined)?.href, (og?.[1] as Record<string, string> | undefined)?.content];
    for (const href of served) {
      const file = path.join(root, 'docs/public', href ?? 'missing');
      expect(existsSync(file), `${href} is in docs/public`).toBe(true);
      expect(statSync(file).size, `${href} bytes`).toBeLessThanOrEqual(100_000);
    }
  });

  it('a table cell carries its header label', async () => {
    const md = await createMarkdownRenderer(root, config.markdown, '/neosyringe/');
    const html = md.render('| Name | Type |\n| --- | --- |\n| `a` | string |\n| b | number |\n');
    expect(cells(html)).toEqual([
      '<td data-l="Name">',
      '<td data-l="Type">',
      '<td data-l="Name">',
      '<td data-l="Type">',
    ]);

    // A15: under 820 px a row stacks (cells are blocks that print their label), and no rule makes a table scroll sideways there.
    const rules = themeRules();
    const narrow = rules.filter((rule) => rule.at.some((at) => /^@media \(max-width: ?819(\.98)?px\)$/.test(at)));
    const cell = narrow.filter((rule) => rule.selectors.some((s) => /(^|[ >])td(\b|$)/.test(s)) && rule.decls.get('display') === 'block');
    expect(cell.length, 'a rule under 820 px makes td a block').toBeGreaterThan(0);
    const label = rules.filter((rule) => rule.selectors.some((s) => /td.*::before/.test(s)) && /attr\(data-l\)/.test(rule.decls.get('content') ?? ''));
    expect(label.length, 'td::before prints attr(data-l)').toBeGreaterThan(0);
    const sideways = narrow.filter((rule) => rule.selectors.some((s) => /table/.test(s)) && /(auto|scroll)/.test(rule.decls.get('overflow-x') ?? rule.decls.get('overflow') ?? ''));
    expect(sideways.map((rule) => rule.selectors.join(',')), 'no table scrolls under 820 px').toEqual([]);
  });

  it('table label boundaries', async () => {
    const md = await createMarkdownRenderer(root, config.markdown, '/neosyringe/');
    // Header with code, with a link, with markup that needs escaping: the label is the escaped text.
    expect(cells(md.render('| `Token` | [Docs](/x) | `a<b` |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n'))).toEqual([
      '<td data-l="Token">',
      '<td data-l="Docs">',
      '<td data-l="a&lt;b">',
    ]);
    // A quote in a header does not break the attribute.
    expect(cells(md.render('| say "hi" |\n| --- |\n| 1 |\n'))).toEqual(['<td data-l="say &quot;hi&quot;">']);
    // An entity and a backslash escape in a header are part of its text: `R&amp;D` is R&D, `\_x` is _x.
    expect(cells(md.render('| R&amp;D | \\_x |\n| --- | --- |\n| 1 | 2 |\n'))).toEqual(['<td data-l="R&amp;D">', '<td data-l="_x">']);
    // Empty header: no attribute on that column, the others keep theirs.
    expect(cells(md.render('| | Kind |\n| --- | --- |\n| 1 | 2 |\n'))).toEqual(['<td>', '<td data-l="Kind">']);
    // Two tables: the second has its own headers, none leaks from the first, not even into a column the first had.
    expect(cells(md.render('| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n\ntext\n\n| X |\n| --- |\n| 9 |\n'))).toEqual([
      '<td data-l="A">',
      '<td data-l="B">',
      '<td data-l="C">',
      '<td data-l="X">',
    ]);
    // In a custom block.
    expect(cells(md.render('::: tip\n| Key | Value |\n| --- | --- |\n| a | b |\n:::\n'))).toEqual(['<td data-l="Key">', '<td data-l="Value">']);
    // Alignment markers keep working next to the label.
    const aligned = cells(md.render('| N |\n| ---: |\n| 1 |\n'));
    expect(aligned).toHaveLength(1);
    expect(aligned[0]).toContain('data-l="N"');
    expect(aligned[0]).toContain('style="text-align:right"');
    // Header cells and a page without a table are untouched.
    expect(md.render('| H |\n| --- |\n| 1 |\n')).toContain('<th>H</th>');
    expect(md.render('Just a paragraph with | a pipe.\n')).not.toContain('data-l');
  });

  it('the head loads the three fonts', () => {
    const head = JSON.stringify(config.head ?? []);
    expect(head).toContain('https://fonts.googleapis.com/css2?');
    expect(head).toContain('family=Sora:wght@500;600;700');
    expect(head).toContain('family=Figtree:wght@400;500;600;700');
    expect(head).toContain('family=JetBrains+Mono:wght@400;500;700');
    expect(head).toContain('https://fonts.gstatic.com');
  });

  it('DESIGN.md and PRODUCT.md edits', () => {
    const design = read('DESIGN.md');
    expect(design, 'DESIGN.md exists').not.toBe('');
    const front = /^---\n([\s\S]*?)\n---/.exec(design)?.[1] ?? '';
    const meta = parse(front) as { status?: string; comp?: string };
    expect(meta.status).toContain('docs/.vitepress/theme/');
    expect(meta.comp).toBe('https://claude.ai/artifact/KPRiFtVc2yL528XEiLmbLz');
    expect(design).toMatch(/^## Callouts: when to use each$/m);
    expect(design).toMatch(/^## Icons$/m);
    expect(design).toContain('#neo-missing-provider');
    expect(design).not.toContain('#neo_missing_provider');
    expect(design).toContain('/guide/how-it-works');
    for (const entry of config.themeConfig?.nav ?? []) expect(design, `nav entry ${entry.text}`).toContain(entry.text);
    const groups = ['Getting started', 'Set up by toolchain', 'Essentials', 'In depth', 'Migrating', 'Tools', 'Recipes', 'Reference'];
    for (const group of groups) expect(design, `sidebar group ${group}`).toContain(group);

    const product = read('PRODUCT.md');
    expect(product, 'PRODUCT.md exists').not.toBe('');
    const brand = /^## Brand Commitments\n([\s\S]*?)(?=^## )/m.exec(product)?.[1] ?? '';
    expect(brand).toContain('stays the real raster file, served resized');
    expect(brand).not.toContain('to an SVG');
  });

  it('theme index loads by glob', async () => {
    const register = await load<{ registerComponents(app: { component(name: string, definition: unknown): unknown }, modules: Record<string, unknown>): void }>(
      `${THEME}/register.ts`,
    );
    expect(typeof register.registerComponents, 'register.ts exports registerComponents').toBe('function');
    const seen = new Map<string, unknown>();
    const app = { component: (name: string, definition: unknown) => seen.set(name, definition) };
    const Foo = { name: 'Foo' };
    const Bar = { name: 'Bar' };
    register.registerComponents!(app, {
      './components/Foo.vue': { default: Foo },
      './components/BarCard.vue': { default: Bar },
      './components/NoDefault.vue': {},
    });
    expect([...seen.keys()].sort()).toEqual(['BarCard', 'Foo']);
    expect(seen.get('Foo')).toBe(Foo);
    expect(seen.get('BarCard')).toBe(Bar);
    seen.clear();
    register.registerComponents!(app, {});
    expect(seen.size, 'no module, nothing registered').toBe(0);

    const index = read(`${THEME}/index.ts`);
    expect(index).toMatch(/import\.meta\.glob\(\s*['"]\.\/styles\/\*\.css['"]/);
    expect(index).toMatch(/import\.meta\.glob\(\s*['"]\.\/components\/\*\.vue['"]/);
    expect(index).toContain('registerComponents(');
    expect(index).not.toContain('custom.css');
    expect(themeCssFiles().filter((file) => !file.startsWith(`${THEME}/styles/`)), 'every theme css is under styles/').toEqual([]);
    expect(themeCssFiles().length, 'styles/*.css').toBeGreaterThan(0);
  });

  it('mermaid sets from the tokens', async () => {
    const mod = await load<{
      mermaidLight: Record<string, unknown>;
      mermaidDark: Record<string, unknown>;
      renderDiagram(
        mermaid: { initialize(config: Record<string, unknown>): void; render(id: string, code: string): Promise<{ svg: string }> },
        id: string,
        code: string,
        root: { classList: { contains(name: string): boolean } },
      ): Promise<string>;
    }>(`${THEME}/mermaid-themes.ts`);
    expect(mod.mermaidLight, 'mermaid-themes exports mermaidLight').toBeDefined();
    expect(mod.mermaidDark, 'mermaid-themes exports mermaidDark').toBeDefined();
    expect(mod.mermaidLight).not.toEqual(mod.mermaidDark);

    const tokens = designTokens(read('DESIGN.md'));
    expect(tokens.light.size, 'DESIGN.md colour table').toBeGreaterThanOrEqual(24);
    const sets = { light: mod.mermaidLight!, dark: mod.mermaidDark! };
    const failures: string[] = [];
    for (const theme of ['light', 'dark'] as const) {
      const set = sets[theme];
      const allowed = new Set([...tokens[theme].values(), ...tokens.surface.values()]);
      for (const [key, value] of Object.entries(set)) {
        if (typeof value === 'string' && value.startsWith('#') && !allowed.has(value.toLowerCase())) failures.push(`${theme} ${key} ${value} is not a DESIGN.md token`);
      }
      const ground = toRgb(tokens[theme].get('--bg')!);
      const pairs: [string, string | undefined][] = [
        ['primaryTextColor', 'primaryColor'],
        ['actorTextColor', 'actorBkg'],
        ['noteTextColor', 'noteBkgColor'],
        ['labelTextColor', 'labelBoxBkgColor'],
        ['loopTextColor', undefined],
      ];
      for (const [text, fill] of pairs) {
        const fg = set[text];
        const bg = fill ? set[fill] : tokens[theme].get('--bg');
        if (typeof fg !== 'string' || typeof bg !== 'string') {
          failures.push(`${theme} ${text}/${fill ?? 'page'} missing`);
          continue;
        }
        const ratio = contrast(toRgb(fg, ground), toRgb(bg, ground));
        if (!(ratio >= 4.5)) failures.push(`${theme} ${text} on ${fill ?? 'page ground'} ${ratio.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);

    // The render: the dark class of the page picks the dark set, no class picks the light one.
    expect(typeof mod.renderDiagram, 'mermaid-themes exports renderDiagram').toBe('function');
    const run = async (classes: string[]) => {
      const initialize = vi.fn();
      const render = vi.fn(async (id: string) => ({ svg: `<svg id="${id}"></svg>` }));
      const svg = await mod.renderDiagram!({ initialize, render }, 'm1', 'graph TD;A-->B', { classList: { contains: (name) => classes.includes(name) } });
      return { svg, initialize, render };
    };
    const light = await run([]);
    expect(light.svg).toBe('<svg id="m1"></svg>');
    expect(light.initialize).toHaveBeenCalledTimes(1);
    expect(light.initialize.mock.calls[0]![0].themeVariables).toEqual(mod.mermaidLight);
    const dark = await run(['dark']);
    expect(dark.initialize.mock.calls[0]![0].themeVariables).toEqual(mod.mermaidDark);
    expect(dark.initialize.mock.calls[0]![0].theme, 'the base theme reads the variables').toBe('base');
    expect(dark.initialize.mock.calls[0]![0].securityLevel).toBe('loose');
    expect(dark.render).toHaveBeenCalledWith('m1', 'graph TD;A-->B');

    // The component of the theme replaces the plugin's, and goes through renderDiagram.
    const component = read(`${THEME}/components/Mermaid.vue`);
    expect(component).toContain('renderDiagram');
    expect(component).not.toMatch(/theme\s*=\s*["']dark["']/);
    // config.ts no longer carries a single static set.
    expect(JSON.stringify((config as { mermaid?: unknown }).mermaid ?? {})).not.toContain('themeVariables');
  });

  it('no gradient text, no entrance animation', () => {
    const files = themeCssFiles();
    expect(files.length, 'theme css files').toBeGreaterThan(0);
    const css = files.map(read).join('\n');
    expect(css).not.toMatch(/background-clip\s*:\s*text/i);
    expect(css).not.toContain('--vp-home-hero-name-background');
    const rules = themeRules();
    const transparentText = rules.flatMap((rule) =>
      [...rule.decls]
        .filter(([prop, value]) => (prop === '-webkit-text-fill-color' || prop === 'color' || prop === '--vp-home-hero-name-color') && value === 'transparent')
        .map(([prop]) => `${rule.selectors.join(',')} ${prop}`),
    );
    expect(transparentText).toEqual([]);

    const calm = '@media (prefers-reduced-motion: no-preference)';
    const loose = rules
      .filter((rule) => !rule.at.includes(calm))
      .flatMap((rule) => {
        const found = rule.at.filter((at) => at.startsWith('@keyframes'));
        for (const [prop, value] of rule.decls) if (prop.startsWith('animation') && value.trim() !== 'none') found.push(`${rule.selectors.join(',')} ${prop}`);
        return found;
      });
    expect(loose, 'every animation sits under prefers-reduced-motion: no-preference').toEqual([]);
    expect(css).not.toMatch(/\.gradient-text|@keyframes float/);
  });
});

/** The opening tags of the `td` cells of an HTML string. */
function cells(html: string): string[] {
  return [...html.matchAll(/<td\b[^>]*>/g)].map((match) => match[0]);
}

/** Width and height of a WebP file (lossy, lossless or extended). */
function webpSize(buf: Buffer): [number, number] {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return [0, 0];
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  return [0, 0];
}

describe('docs theme (#188 part 5)', () => {
  it('the PackageVersions cells carry their header label', () => {
    const source = read('docs/.vitepress/components/PackageVersions.vue');
    const template = /<template>([\s\S]*)<\/template>/.exec(source)?.[1] ?? '';
    const heads = [...(/<thead>([\s\S]*?)<\/thead>/.exec(template)?.[1] ?? '').matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]!.trim());
    expect(heads).toEqual(['Package', 'Directory', 'Version']);
    const row = /<tr v-for[^>]*>([\s\S]*?)<\/tr>/.exec(template)?.[1] ?? '';
    const cellTags = [...row.matchAll(/<td\b[^>]*>/g)].map((match) => match[0]);
    expect(cellTags).toHaveLength(heads.length);
    // the table stacks under 820 px and each cell prints `attr(data-l)`: the label is the text of its column header
    expect(cellTags.map((tag) => /\bdata-l="([^"]*)"/.exec(tag)?.[1])).toEqual(heads);
  });

  it('code theme and home token colours are DESIGN.md code surface tokens', async () => {
    const design = read('DESIGN.md');
    const section = /^Code surface[^\n]*\n([\s\S]*?)(?=^## )/m.exec(design)?.[1] ?? '';
    const allowed = new Set([...section.matchAll(/`(#[0-9a-fA-F]{6})`|\|\s*(#[0-9a-fA-F]{6})\s*\||`(#[0-9a-fA-F]{6})`/g)].map((match) => (match[1] ?? match[2] ?? match[3])!.toLowerCase()));
    expect(allowed.size, 'DESIGN.md code surface values').toBeGreaterThanOrEqual(12);

    const { codeTheme } = (await import(/* @vite-ignore */ pathToFileURL(path.join(root, 'docs/.vitepress/markdown/code-theme.ts')).href)) as {
      codeTheme: { colors: Record<string, string>; tokenColors: { settings: { foreground?: string } }[] };
    };
    const themeColours = [...Object.values(codeTheme.colors), ...codeTheme.tokenColors.map((entry) => entry.settings.foreground ?? '')].filter(Boolean);
    expect(themeColours.length).toBeGreaterThanOrEqual(8);
    expect(themeColours.filter((colour) => !allowed.has(colour.toLowerCase()))).toEqual([]);

    // the home tokenizer: each `.home-t-*` class takes its colour from a token (or a hex) of the code surface, and so does the gutter
    const rules = themeRules();
    const root$ = declsOf(rules, ':root');
    const resolve = (value: string): string => {
      const name = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1];
      return (name === undefined ? value : (root$.get(name) ?? value)).trim().toLowerCase();
    };
    const home = rules.filter((rule) => rule.selectors.some((selector) => /^\.home-t-[a-z]$/.test(selector) || selector === '.home-line > b'));
    expect(home.length, 'the tokenizer rules of home.css').toBeGreaterThanOrEqual(5);
    const used = home.map((rule) => resolve(rule.decls.get('color') ?? ''));
    expect(used.filter((colour) => !allowed.has(colour))).toEqual([]);
  });

  it('DESIGN.md keeps a Kept from VitePress section and no 820px drawer', () => {
    const design = read('DESIGN.md');
    expect(design).not.toMatch(/drawer under 820\s*px/i);
    // the drawer opens under 960 px (VPLocalNav and VPSidebar of VitePress), wherever DESIGN.md says where it opens
    expect(design).not.toMatch(/820\s*px[^\n]*drawer/i);
    const kept = /^## Kept from VitePress\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(design)?.[1] ?? '';
    expect(kept, 'a Kept from VitePress section').not.toBe('');
    expect(kept).toMatch(/drawer under 960\s*px/);
    expect(kept).toMatch(/default footer/i);
    expect(kept).toMatch(/five nav entries/i);
    expect(kept).toContain('View on GitHub');
  });
});
