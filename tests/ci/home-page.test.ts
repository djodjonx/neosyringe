import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { REDIRECTS } from '../../docs/.vitepress/redirects';
import { proseWords } from '../../scripts/docs/prose-words.mjs';

// #188 part 3: docs/index.md is the home of direction A (DESIGN.md, comp-a "Home"). The text sits in the `home:` data of
// its frontmatter, the components Home*.vue render it, the code and the editor diagnostic sit in theme/home/.
// Reason for the rewrite of the #187 tests (the hero actions, the 4-fence code-group, the 3 features): issue #188, Decisions
// of 2026-12-06 replace the default VitePress home. A file that is not there yet gives '' or `{}`, so a test fails on its
// first assertion.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const THEME = 'docs/.vitepress/theme';
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Presentation}/u;
const SETUP_PAGES = ['/guide/setup/vite', '/guide/setup/rollup', '/guide/setup/webpack', '/guide/setup/esbuild', '/guide/setup/tsc'];
/** The words of the home outside the code, links and install lines: the 150 of the contract (A7), the limit of the page before #188, now counted on the whole home. */
const HOME_WORD_LIMIT = 150;

function read(rel: string): string {
  const file = path.join(root, rel);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

async function load<T>(rel: string): Promise<Partial<T>> {
  const file = path.join(root, rel);
  if (!existsSync(file)) return {};
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Partial<T>;
}

/** Every file under `dir` (relative to the root) with one of the extensions. */
function filesUnder(dir: string, extensions: string[]): string[] {
  const full = path.join(root, dir);
  if (!existsSync(full)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) found.push(...filesUnder(rel, extensions));
    else if (extensions.some((extension) => entry.name.endsWith(extension))) found.push(rel);
  }
  return found.sort();
}

function homeVueFiles(): string[] {
  return filesUnder(`${THEME}/components`, ['.vue']).filter((file) => path.basename(file).startsWith('Home'));
}

interface Link {
  text?: string;
  link?: string;
}
interface Home {
  hero?: { logo?: { src?: string; alt?: string }; title?: string; lead?: string; primary?: Link; secondary?: Link; install?: string };
  demo?: Record<string, unknown>;
  columns?: { title?: string; text?: string; code?: string; icon?: unknown }[];
  start?: { title?: string; text?: string; button?: Link; tools?: { name?: string; call?: string; link?: string }[] };
}

function page(): { frontmatter: { home?: Home }; body: string } {
  const text = read('docs/index.md');
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return { frontmatter: match ? (parse(match[1] ?? '') ?? {}) : {}, body: match?.[2] ?? text };
}

/** The lines of a Markdown body outside fenced code blocks. */
function proseOnly(markdown: string): string[] {
  const kept: string[] = [];
  let fenced = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) fenced = !fenced;
    else if (!fenced) kept.push(line);
  }
  return kept;
}

/** The site path of an internal link target: no hash, no query, no `.html`, no trailing slash; `undefined` for an absolute URL. */
function sitePath(target: string): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return undefined;
  let value = target.split('#')[0]?.split('?')[0] ?? '';
  if (!value.startsWith('/')) value = `/${value.replace(/^\.\//, '')}`;
  value = value.replace(/\.html$/, '');
  return value.length > 1 ? value.replace(/\/$/, '') : value;
}

/** The text of a region of `examples/getting-started/<file>`: the lines between `// #region <name>` and `// #endregion <name>`. */
function regionBody(file: string, region: string): string[] {
  const lines = read(`examples/getting-started/${file}`).split('\n');
  const start = lines.indexOf(`// #region ${region}`);
  const end = lines.indexOf(`// #endregion ${region}`);
  expect(start, `no // #region ${region}`).toBeGreaterThanOrEqual(0);
  return lines.slice(start + 1, end);
}

/** Every string value of the data, with the key it sits under; the keys in `skip` (links, paths, code) are left out. */
function stringValues(value: unknown, skip: ReadonlySet<string>, key = ''): string[] {
  if (typeof value === 'string') return skip.has(key) ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((item) => stringValues(item, skip, key));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([name, item]) => stringValues(item, skip, name));
  return [];
}

function wordsOf(text: string): number {
  return text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

/** The words a reader sees in a component: the text of its template, without tags and `{{ }}` bindings. */
function templateWords(source: string): number {
  const template = source.match(/<template>([\s\S]*)<\/template>/)?.[1] ?? '';
  return wordsOf(template.replace(/\{\{[\s\S]*?\}\}/g, ' ').replace(/<[^>]*>/g, ' '));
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
  const flush = () => {
    const top = stack[stack.length - 1];
    const decl = buf.trim();
    buf = '';
    if (!top?.rule || !decl) return;
    const colon = decl.indexOf(':');
    if (colon > 0) top.rule.decls.set(decl.slice(0, colon).trim().toLowerCase(), decl.slice(colon + 1).trim());
  };
  for (const ch of text) {
    if (ch === '(') {
      paren++;
      buf += ch;
    } else if (ch === ')') {
      paren--;
      buf += ch;
    } else if (ch === '{' && paren === 0) {
      const prelude = buf.trim().replace(/\s+/g, ' ');
      buf = '';
      if (prelude.startsWith('@')) stack.push({ at: true, prelude });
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

function homeRules(): CssRule[] {
  return filesUnder(`${THEME}/styles`, ['.css'])
    .filter((file) => path.basename(file).startsWith('home'))
    .flatMap((file) => parseCss(read(file)));
}

/** The `@keyframes` blocks sit in `at`, never in a rule: they are listed by the at-rule prelude of the rules inside. */
function declsOf(rules: CssRule[], selector: string, at: string[]): Map<string, string> {
  const merged = new Map<string, string>();
  for (const rule of rules) {
    if (rule.at.join('|') !== at.join('|') || !rule.selectors.includes(selector)) continue;
    for (const [prop, value] of rule.decls) merged.set(prop, value);
  }
  return merged;
}

const PHONE = '@media (max-width: 819px)';
const CALM = '@media (prefers-reduced-motion: no-preference)';
const REDUCE = '@media (prefers-reduced-motion: reduce)';

function pixels(value: string | undefined): number {
  const match = value?.match(/^(\d+(?:\.\d+)?)px$/);
  return match ? Number(match[1]) : 0;
}

// ---------------------------------------------------------------- analyzer

const cli = path.join(root, 'packages/cli/dist/index.mjs');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface CheckReport {
  ok: boolean;
  errors: { code: string; file: string; line: number; column: number; message: string; chain: string[]; hint: string }[];
}

/** Runs `neosyringe-check --json` on a project made of the example services and `container.ts` = `text`. */
function check(text: string): CheckReport {
  const dir = mkdtempSync(path.join(tmpdir(), 'home-check-'));
  scratch.push(dir);
  mkdirSync(path.join(dir, 'services'), { recursive: true });
  for (const [file, region] of [['services/logger.ts', 'logger'], ['services/user.service.ts', 'user-service']] as const) {
    writeFileSync(path.join(dir, file), regionBody(file, region).join('\n') + '\n');
  }
  writeFileSync(path.join(dir, 'container.ts'), text);
  writeFileSync(
    path.join(dir, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        lib: ['ES2022', 'DOM'],
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        paths: { '@djodjonx/neosyringe': [path.join(root, 'packages/neosyringe')] },
      },
      files: ['container.ts'],
    }),
  );
  const run = spawnSync(process.execPath, [cli, '--json'], { cwd: dir, encoding: 'utf8' });
  return JSON.parse(run.stdout) as CheckReport;
}

describe('home page (#188 part 3)', () => {
  it('the hero shows the logo, the h1, Get started and the install line', () => {
    const { frontmatter, body } = page();
    const hero = frontmatter.home?.hero;
    expect(hero?.logo?.src).toBe('/logo-hero.webp');
    expect(hero?.logo?.alt).toBe('NeoSyringe logo, a glass syringe');
    expect(existsSync(path.join(root, 'docs/public/logo-hero.webp'))).toBe(true);
    expect(hero?.title?.length ?? 0).toBeGreaterThan(0);
    expect(hero?.primary).toEqual({ text: 'Get started', link: '/guide/quick-start' });
    expect(hero?.secondary).toEqual({ text: 'View on GitHub', link: 'https://github.com/djodjonx/neosyringe' });
    expect(hero?.install).toMatch(/^pnpm add @djodjonx\/neosyringe$/);
    const component = read(`${THEME}/components/HomeHero.vue`);
    expect(component).toMatch(/<h1[\s>]/);
    expect(component).toMatch(/<img[^>]*:alt="[^"]*logo\.alt/);
    expect(component).toMatch(/<button[^>]*aria-label="Copy install command"/);
    expect(body).toMatch(/<HomeHero\s*\/>/);
  });

  // #188 part 6, A8: the container pane is the whole region, the main.ts pane its code lines (the comments, the blank lines and the file name stay out)
  it('the demo code equals the example container.ts and main.ts', async () => {
    const code = await load<{ containerCode: string; mainCode: string }>(`${THEME}/home/code.ts`);
    const container = regionBody('container.ts', 'container');
    expect(container[0]).toBe('// container.ts');
    expect(code.containerCode).toBe(container.slice(1).join('\n') + '\n');
    // Line 9 of the shown container.ts is the registration of ILogger, the line the demo marks.
    expect(code.containerCode?.split('\n')[8]).toBe('    { token: useInterface<ILogger>(), provider: ConsoleLogger },');
    expect(page().body).toMatch(/<HomeDemo\s*\/>/);
  });

  // #188 part 6, A8: region main of the example is not changed (README and USAGE pin it); the home shows its five code lines
  it('the home main.ts pane is code lines of region main without emoji or file name', async () => {
    const code = await load<{ mainCode: string }>(`${THEME}/home/code.ts`);
    const region = regionBody('main.ts', 'main');
    const expected = [
      "import { container } from './container';",
      "import { UserService } from './services/user.service';",
      'const userService = container.resolve(UserService);',
      "const user = userService.createUser('John Doe');",
      "console.log(user); // { id: 'xxx-xxx', name: 'John Doe' }",
    ];
    expect(code.mainCode).toBe(expected.join('\n') + '\n');
    // every shown line is a line of region main, in the order of the file
    let from = 0;
    for (const line of expected) {
      const at = region.indexOf(line, from);
      expect(at, `region main holds: ${line}`).toBeGreaterThanOrEqual(from);
      from = at + 1;
    }
    expect(expected.length).toBeLessThanOrEqual(6);
    expect(code.mainCode ?? '').not.toContain('// main.ts');
    expect(code.mainCode ?? '').not.toContain('\u2705');
    expect(code.mainCode ?? '').not.toMatch(EMOJI);
  });

  it('the editor file is container.ts with line 9 removed', async () => {
    const code = await load<{ containerCode: string }>(`${THEME}/home/code.ts`);
    const diagnostic = await load<{ editorFile: string }>(`${THEME}/home/diagnostic.ts`);
    const lines = (code.containerCode ?? '').split('\n');
    expect(lines.length, 'containerCode').toBeGreaterThan(9);
    expect(diagnostic.editorFile).toBe([...lines.slice(0, 8), ...lines.slice(9)].join('\n'));
    // Removed, not blanked: the line after the removed one moved up.
    expect(diagnostic.editorFile?.split('\n')[8]).toBe('');
    expect(diagnostic.editorFile?.split('\n')[10]).toBe('    { token: UserService }');
  });

  it('the editor diagnostic equals the analyzer result at 11:7', async () => {
    const shown = await load<{
      editorFile: string;
      diagnostic: { code: string; line: number; column: number; message: string; chain: string[]; fix: string };
    }>(`${THEME}/home/diagnostic.ts`);
    expect(shown.editorFile, 'theme/home/diagnostic.ts editorFile').toBeTypeOf('string');
    const report = check(shown.editorFile ?? '');
    expect(report.ok).toBe(false);
    expect(report.errors.length).toBe(1);
    const error = report.errors[0]!;
    expect(shown.diagnostic).toEqual({
      code: error.code,
      line: error.line,
      column: error.column,
      message: error.message,
      chain: error.chain,
      fix: error.hint,
    });
    expect([error.line, error.column]).toEqual([11, 7]);
    expect(error.code).toBe('NEO_MISSING_PROVIDER');
  }, 60_000);

  it('three columns, one keeps same analysis as the build', () => {
    const { frontmatter, body } = page();
    const columns = frontmatter.home?.columns ?? [];
    expect(columns.length).toBe(3);
    expect(columns.filter((column) => 'icon' in column)).toEqual([]);
    expect(columns.some((column) => column.text?.includes('same analysis as the build'))).toBe(true);
    expect(read('docs/index.md')).toContain('same analysis as the build');
    expect(read(`${THEME}/components/HomeColumns.vue`)).toMatch(/v-for="[^"]*columns/);
    expect(body).toMatch(/<HomeColumns\s*\/>/);
  });

  it('the Get started band links the five setup pages', () => {
    const { frontmatter, body } = page();
    const start = frontmatter.home?.start;
    expect(start?.button).toEqual({ text: 'Read the quick start', link: '/guide/quick-start' });
    expect((start?.tools ?? []).map((tool) => tool.link)).toEqual(SETUP_PAGES);
    for (const link of SETUP_PAGES) expect(existsSync(path.join(root, `docs${link}.md`)), link).toBe(true);
    const groups = [...body.matchAll(/^::: code-group\n([\s\S]*?)^:::\s*$/gm)];
    expect(groups.length).toBe(1);
    const fences = [...(groups[0]?.[1] ?? '').matchAll(/^```(\S*) \[(\w+)\]\n([\s\S]*?)^```/gm)];
    expect(fences.map((fence) => fence[2])).toEqual(['pnpm', 'npm', 'yarn']);
    for (const fence of fences) {
      expect(fence[3], fence[2]).toContain('@djodjonx/neosyringe');
      expect(fence[3], fence[2]).toContain('@djodjonx/neosyringe-plugin');
    }
    expect(body).toMatch(/<HomeStart>[\s\S]*::: code-group[\s\S]*<\/HomeStart>/);
  });

  it('the Home components and data hold no style, no emoji, no redirect link', () => {
    const { frontmatter, body } = page();
    const sources = [
      ['docs/index.md', read('docs/index.md')],
      ...[...homeVueFiles(), ...filesUnder(`${THEME}/home`, ['.ts', '.vue'])].map((file) => [file, read(file)] as const),
    ];
    expect(homeVueFiles().length, 'Home*.vue').toBeGreaterThanOrEqual(4);
    expect(frontmatter.home, 'the home: data').toBeDefined();
    for (const [file, text] of sources) {
      expect(text.match(/<style[\s>]/gi) ?? [], `${file} style tag`).toEqual([]);
      expect(text.match(/\sstyle\s*=/gi) ?? [], `${file} style attribute`).toEqual([]);
      expect(text.match(/:style\s*=|v-bind:style/gi) ?? [], `${file} bound style`).toEqual([]);
      expect(text.split('\n').filter((line) => EMOJI.test(line)), `${file} emoji`).toEqual([]);
    }
    // Links: the `link` of the data, the Markdown links of the body, the static href of the components.
    const targets = [
      ...stringValues(frontmatter.home, new Set()).filter((value) => value.startsWith('/') || value.startsWith('http')),
      ...proseOnly(body).flatMap((line) => [...line.matchAll(/\]\(([^)\s]+)/g)].map((match) => match[1] ?? '')),
      ...homeVueFiles().flatMap((file) => [...read(file).matchAll(/\shref="([^"]+)"/g)].map((match) => match[1] ?? '')),
    ];
    expect(targets.length, 'links found').toBeGreaterThan(5);
    const keys = new Set(Object.keys(REDIRECTS));
    expect(targets.filter((target) => { const site = sitePath(target); return site !== undefined && keys.has(site); })).toEqual([]);
    // The word budget: the text of `home:` (no link, no code) plus the visible text of Home*.vue. The prose of docs/index.md
    // does not count them: proseWords skips the frontmatter.
    const SKIP = new Set(['link', 'src', 'call', 'code', 'install']);
    const words = stringValues(frontmatter.home, SKIP).reduce((sum, text) => sum + wordsOf(text), 0) + homeVueFiles().reduce((sum, file) => sum + templateWords(read(file)), 0);
    expect(words, 'words of the home').toBeGreaterThan(100);
    expect(words, 'words of the home').toBeLessThanOrEqual(HOME_WORD_LIMIT);
  });

  it('docs/index.md holds at most 150 prose words', () => {
    expect(proseWords(read('docs/index.md'))).toBeLessThanOrEqual(150);
  });

  it('the pulse is the only animation and sits in no-preference', () => {
    const rules = homeRules();
    expect(rules.length, 'styles/home*.css').toBeGreaterThan(0);
    const animated = rules.filter((rule) => [...rule.decls].some(([prop, value]) => prop.startsWith('animation') && value.trim() !== 'none'));
    // `.home-pulse` runs the animation, `.home-pulse-1` and `.home-pulse-2` only delay it.
    expect(animated.map((rule) => rule.selectors.join(','))).toEqual(['.home-pulse', '.home-pulse-1', '.home-pulse-2']);
    expect(animated.every((rule) => rule.at.join('|') === CALM), 'the pulse sits in no-preference').toBe(true);
    const keyframes = rules.filter((rule) => rule.at.some((at) => at.startsWith('@keyframes')));
    expect(keyframes.length, '@keyframes rules').toBeGreaterThan(0);
    expect(keyframes.every((rule) => rule.at[0] === CALM), 'the keyframes sit in no-preference').toBe(true);
    expect(declsOf(rules, '.home-traces', [REDUCE]).get('display')).toBe('none');
    // State change only: a transition belongs to a control.
    const transitions = rules.filter((rule) => [...rule.decls.keys()].some((prop) => prop.startsWith('transition')) && !rule.selectors.every((selector) => /^\.home-(btn|copy|tools a)/.test(selector)));
    expect(transitions.map((rule) => rule.selectors.join(','))).toEqual([]);
  });

  it('the home controls are 44 px on phone with a visible focus', () => {
    const rules = homeRules();
    const effective = (selector: string) => new Map([...declsOf(rules, selector, []), ...declsOf(rules, selector, [PHONE])]);
    expect(pixels(effective('.home-btn').get('min-height'))).toBeGreaterThanOrEqual(44);
    expect(pixels(effective('.home-copy').get('width'))).toBeGreaterThanOrEqual(44);
    expect(pixels(effective('.home-copy').get('height'))).toBeGreaterThanOrEqual(44);
    expect(pixels(effective('.home-tools a').get('min-height'))).toBeGreaterThanOrEqual(44);
    // The install code group comes from the default theme: its copy button is 40 px until the phone rules.
    const copy = declsOf(rules, ":root .home-install [class*='language-'] > button.copy", [PHONE]);
    expect(pixels(copy.get('width')), 'install copy width').toBeGreaterThanOrEqual(44);
    expect(pixels(copy.get('height')), 'install copy height').toBeGreaterThanOrEqual(44);
    const focus = rules.filter((rule) => rule.selectors.some((selector) => selector.includes(':focus-visible')));
    expect(focus.length, ':focus-visible rules').toBeGreaterThan(0);
    expect(focus.some((rule) => /var\(--focus\)/.test(rule.decls.get('outline') ?? '') && rule.decls.get('outline-offset') === '2px')).toBe(true);
  });

  it('the install tabs are 44 px on phone on the tab role', () => {
    const rules = homeRules();
    // A tab is a `[role='tab']` button: the rule that sizes it names the role, and no rule still names a label.
    const tabs = declsOf(rules, ":root .home-install .vp-code-group .tabs [role='tab']", [PHONE]);
    expect(pixels(tabs.get('line-height')), 'install tab').toBeGreaterThanOrEqual(44);
    const labelRules = rules.filter((rule) => rule.selectors.some((selector) => /\.tabs label/.test(selector)));
    expect(labelRules.map((rule) => rule.selectors.join(','))).toEqual([]);
  });

  it('the phone CSS puts the logo first and stacks the demo', () => {
    const rules = homeRules();
    const hero = read(`${THEME}/components/HomeHero.vue`);
    expect(hero.indexOf('home-art'), 'the art is in the hero template').toBeGreaterThan(-1);
    expect(hero.indexOf('home-art'), 'the logo comes before the text in the DOM').toBeLessThan(hero.indexOf('<h1'));
    const single = /^(1fr|minmax\(0, ?1fr\))$/;
    expect(declsOf(rules, '.home-hero-in', [PHONE]).get('grid-template-columns')).toMatch(single);
    expect(declsOf(rules, '.home-demo', [PHONE]).get('grid-template-columns')).toMatch(single);
    expect(pixels(declsOf(rules, '.home-art', [PHONE]).get('max-width'))).toBeLessThanOrEqual(300);
    expect(declsOf(rules, '.home-columns', [PHONE]).get('grid-template-columns')).toMatch(single);
    expect(read(`${THEME}/components/HomeDemo.vue`), 'the code column is in the demo').toContain('home-write');
  });
});
