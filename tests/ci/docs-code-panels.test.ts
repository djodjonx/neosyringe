import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarkdownRenderer } from 'vitepress';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import config from '../../docs/.vitepress/config';
import { Analyzer } from '../../packages/core/src/analyzer/index';
import { Generator, GraphValidator } from '../../packages/core/src/generator/index';

// #188 part 4: code blocks wrap under their indent, the How it works page gets a facing panel, each `## NEO_*` entry of the
// error reference is a card. The markdown is rendered by the real VitePress renderer with the config of the site.
// The browser side (copy, legend, no sideways scroll) is in tests/docs-visual/code-panels.test.ts.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

async function renderer() {
  return createMarkdownRenderer(path.join(root, 'docs'), config.markdown, '/neosyringe/');
}

type Renderer = Awaited<ReturnType<typeof renderer>>;

function render(md: Renderer, source: string, relativePath = 'x.md'): string {
  return md.render(source, { path: `/${relativePath}`, relativePath, frontmatter: {} } as never);
}

/** The `<span class="line" ...>` of every line of the first `<code>` of an HTML string. */
function codeLines(html: string): string[] {
  const code = /<code>([\s\S]*?)<\/code>/.exec(html)?.[1] ?? '';
  return code.split('\n');
}

/** What a reader copies: the tags removed. */
function plain(line: string): string {
  return line
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

/** The line as a reader sees break points: tags removed, each `<wbr>` shown as `|`. */
function withBreaks(line: string): string {
  return plain(line.replace(/<wbr>/g, '|'));
}

/** `calc(N*1ch)` of the padding of a line, or undefined. */
function paddingCh(line: string): number | undefined {
  const match = /^<span class="line[^"]*"[^>]*style="[^"]*padding-left:\s*calc\(\s*(\d+)\s*\*\s*1ch\s*\)/.exec(line);
  return match?.[1] === undefined ? undefined : Number(match[1]);
}

function textIndent(line: string): string | undefined {
  return /^<span class="line[^"]*"[^>]*style="[^"]*text-indent:\s*(-?\d+ch)/.exec(line)?.[1];
}

describe('docs code panels (#188 part 4)', () => {
  // A1
  it('a code line wraps under its indent and breaks after dot paren comma outside strings and comments', async () => {
    const md = await renderer();
    const ts1 = render(md, ["```ts", "const x = foo.bar(1.5, 'a.b(c,d)') // call(a, b)", '    nested.call(a)', '', 'y ??= z', '```'].join('\n'));
    const lines = codeLines(ts1);
    expect(lines).toHaveLength(4);

    // indent 0: calc(2*1ch); indent 4: calc(6*1ch); a blank line has the base padding too
    expect(paddingCh(lines[0]!), lines[0]).toBe(2);
    expect(textIndent(lines[0]!), lines[0]).toBe('-2ch');
    expect(paddingCh(lines[1]!), lines[1]).toBe(6);
    expect(textIndent(lines[1]!), lines[1]).toBe('-2ch');
    expect(paddingCh(lines[2]!), lines[2]).toBe(2);

    // break after `.`, `(` and `,`; none inside the number 1.5, the string or the comment
    expect(withBreaks(lines[0]!)).toBe("const x = foo.|bar(|1.5,| 'a.b(c,d)') // call(a, b)");
    expect(withBreaks(lines[1]!)).toBe('    nested.|call(|a)');
    // none in `??=`
    expect(withBreaks(lines[3]!)).toBe('y ??= z');
    // the source text is what a copy reads: indent included, no added character
    expect(lines.map(plain).join('\n')).toBe("const x = foo.bar(1.5, 'a.b(c,d)') // call(a, b)\n    nested.call(a)\n\ny ??= z");

    // the decision comes from the token scopes of each language: shell and yaml `#`, json keys and values, plain text
    const shell = codeLines(render(md, ['```bash', '# see a.b(c, d)', 'echo "a.b, c" && run.sh --x=1.5', '```'].join('\n')));
    expect(withBreaks(shell[0]!)).toBe('# see a.b(c, d)');
    expect(withBreaks(shell[1]!)).not.toMatch(/"[^"]*\|[^"]*"/);
    const json = codeLines(render(md, ['```json', '{ "a.b": 1.5, "c": ["d.e", 2.5] }', '```'].join('\n')));
    expect(withBreaks(json[0]!)).toBe('{ "a.b": 1.5,| "c": ["d.e",| 2.5] }');
    const yaml = codeLines(render(md, ['```yaml', '# a.b(c)', 'key: a.b(c, d)', '```'].join('\n')));
    expect(withBreaks(yaml[0]!)).toBe('# a.b(c)');
    expect(withBreaks(yaml[1]!)).toBe('key: a.b(c, d)');
    const text = codeLines(render(md, ['```text', 'NEO_X: a.b(c, d)', '```'].join('\n')));
    expect(withBreaks(text[0]!)).toBe('NEO_X: a.b(c, d)');
    expect(paddingCh(text[0]!), text[0]).toBe(2);
  });

  // A4
  it('a block has a header row and a code group has role tablist', async () => {
    const md = await renderer();
    // a block shows its file name in the header row, or its language when it has none; the copy button stays the first child
    const named = render(md, ['```ts [app.ts]', 'a', '```'].join('\n'));
    expect(named).toMatch(/<div class="language-ts[^"]*"><button title="Copy Code" class="copy"><\/button><span class="lang">app\.ts<\/span><pre /);
    const plainBlock = render(md, ['```ts', 'a', '```'].join('\n'));
    expect(plainBlock).toMatch(/<div class="language-ts[^"]*"><button title="Copy Code" class="copy"><\/button><span class="lang">ts<\/span><pre /);

    // a code group: the `.tabs` row is the tablist
    const group = render(md, ['::: code-group', '```ts [one]', 'a', '```', '```ts [two]', 'b', '```', '```ts [three]', 'c', '```', ':::'].join('\n'));
    expect(group).toMatch(/<div class="tabs" role="tablist"/);
  });

  // #188 part 5, A3
  it('a code group has one tab per label, none on a label or an input', async () => {
    const md = await renderer();
    const group = render(md, ['::: code-group', '```ts [one]', 'a', '```', '```ts [two]', 'b', '```', '```ts [three]', 'c', '```', ':::'].join('\n'));
    const tags = [...group.matchAll(/<(\w+)\b[^>]*\brole="tab"[^>]*>/g)].map((match) => ({ name: match[1]!, tag: match[0] }));
    // one tab per tab label, each a button or a span: a label or an input with a role does not pass the accessibility audit
    expect(tags).toHaveLength(3);
    for (const entry of tags) expect(['button', 'span'], entry.tag).toContain(entry.name);
    expect(group).not.toMatch(/<(label|input)\b[^>]*\brole=/);
    expect(tags[0]!.tag).toContain('aria-selected="true"');
    expect(tags[0]!.tag).toContain('tabindex="0"');
    for (const entry of tags.slice(1)) {
      expect(entry.tag).toContain('aria-selected="false"');
      expect(entry.tag).toContain('tabindex="-1"');
    }
    // the radio inputs stay for the handler of VitePress, hidden from the keyboard and assistive technology
    const inputs = [...group.matchAll(/<input\b[^>]*>/g)].map((match) => match[0]);
    expect(inputs).toHaveLength(3);
    for (const input of inputs) expect(input).toContain('aria-hidden="true"');
  });

  // A5
  it('each build output line is in the generated code and an altered line fails', () => {
    const page = read('docs/guide/how-it-works.md');
    const section = page.slice(page.indexOf('## What ends up in your build'), page.indexOf('\n## Scope inputs'));
    // The panel replaces the include of the container region: "Your code" is the only include of it on the page. The intro keeps
    // one include on line 5, of another region of the example (tests/ci/in-depth-pages.test.ts wants a code block by line 12).
    // "Build output" is one fenced block, `mts` and not `ts`: the page may hold no inline `ts` fence (same test), and this
    // block is checked against the real build here.
    expect(page.match(/^<<< @\/\.\.\/examples\/new-api\/how-it-works\.ts#container$/gm) ?? []).toHaveLength(1);
    expect(page.split('\n')[4]).toMatch(/^<<< @\/\.\.\/examples\/new-api\/how-it-works\.ts#(?!container$)[\w-]+$/);
    expect(section).toMatch(/^<<< @\/\.\.\/examples\/new-api\/how-it-works\.ts#container$/m);
    const output = /<template #output>\s*```mts\n([\s\S]*?)\n```/.exec(section)?.[1];
    expect(output, 'the section holds a <template #output> fence').toBeDefined();
    const excerpt = (output ?? '').split('\n').map((line) => line.trimEnd());
    const mask = (line: string) => line.replace(/\b(\w+)_[0-9a-f]{8}\b/g, '$1_#');

    // The code Analyzer + Generator write for the example, as the build inlines it (direct symbol names, default emitter).
    const fileName = path.join(root, 'examples/new-api/how-it-works.ts');
    const source = read('examples/new-api/how-it-works.ts');
    const host = ts.createCompilerHost({});
    const original = host.getSourceFile;
    host.getSourceFile = (name, languageVersion) => (name === fileName ? ts.createSourceFile(fileName, source, languageVersion) : original(name, languageVersion));
    const program = ts.createProgram([fileName], {}, host);
    const graph = new Analyzer(program, { root: process.cwd(), validation: 'strict' }).extract();
    new GraphValidator().validate(graph);
    const generated = new Set(new Generator(graph, { directSymbolNames: true, debugHelpers: false, testOverrides: false }).generate().split('\n').map((line) => mask(line.trimEnd())));

    const missing = (lines: string[]) => lines.filter((line) => line.trim() !== '' && !generated.has(mask(line)));
    expect(excerpt.filter((line) => line.trim() !== '').length).toBeGreaterThan(8);
    expect(missing(excerpt)).toEqual([]);

    // a line that is not in the generated code is caught
    const altered = [...excerpt];
    const at = altered.findIndex((line) => line.includes('new ConsoleLogger()'));
    expect(at, 'the excerpt shows `new ConsoleLogger()`').toBeGreaterThanOrEqual(0);
    altered[at] = altered[at]!.replace('new ConsoleLogger()', 'new ConsoleLogger(1)');
    expect(missing(altered)).toEqual([altered[at]]);
  });

  // A6
  it('the section adds at most two sentences', () => {
    const page = read('docs/guide/how-it-works.md');
    const start = page.indexOf('## What ends up in your build');
    const section = page.slice(start, page.indexOf('\n## Scope inputs'));
    expect(section).toContain('<FacingPanel');
    // prose only: no fence, no include, no tag, no link target, no code span
    const prose = section
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/<<<.*$/gm, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\]\([^)]*\)/g, ']')
      .replace(/`[^`]*`/g, ' ')
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .join(' ');
    const sentences = (prose.match(/[.!?](?=\s|$)/g) ?? []).length;
    const BASE_SENTENCES = 1; // docs/guide/how-it-works.md at b335fc5: "The size of the generated class depends on ..."
    expect(sentences - BASE_SENTENCES).toBeLessThanOrEqual(2);
  });

  // A7
  it('each NEO heading gets a card of its kind and a bad heading throws', async () => {
    const md = await renderer();
    const source = read('docs/api/errors.md');
    const list = (title: string) => {
      const line = source.split('\n').find((text) => text.startsWith(`**${title}:**`)) ?? '';
      return [...line.matchAll(/`(NEO_[A-Z_]+)`/g)].map((match) => match[1]!);
    };
    const build = list('Reported at build time');
    const run = list('Thrown at run time by the generated container');
    expect(build).toHaveLength(18);
    expect(run).toHaveLength(18);

    const html = render(md, source, 'api/errors.md');
    const cards = [...html.matchAll(/<section class="neo-error"[^>]*>/g)].map((match) => match[0]);
    expect(cards).toHaveLength(36);
    for (const code of build) expect(cards.filter((card) => card.includes(`data-code="${code}"`) && card.includes('data-kind="build"')), code).toHaveLength(1);
    for (const code of run) expect(cards.filter((card) => card.includes(`data-code="${code}"`) && card.includes('data-kind="run"')), code).toHaveLength(1);
    // the header names the kind, and a Copy link button of the entry sits in it
    expect(html.match(/<span class="neo-kind">Build time<\/span>/g)).toHaveLength(18);
    expect(html.match(/<span class="neo-kind">Run time<\/span>/g)).toHaveLength(18);
    expect(html.match(/<ErrorCopyLink /g)).toHaveLength(36);
    // a heading that is not a NEO code is no card: `## Rules and errors with no code` follows the last card
    const lastCardEnd = html.lastIndexOf('</section>');
    expect(html.indexOf('id="rules-and-errors-with-no-code"')).toBeGreaterThan(lastCardEnd);
    expect(html.indexOf('id="legacy-numbered-codes"')).toBeGreaterThan(lastCardEnd);

    const lists = (b: string, r: string) => `**Reported at build time:** ${b}\n\n**Thrown at run time by the generated container:** ${r}\n\n`;
    const ok = render(md, `${lists('[`NEO_A`](#neo-a)', '[`NEO_B`](#neo-b)')}## NEO_A\n\ntext\n\n## NEO_B\n\ntext\n\n## Other\n\ntext\n`);
    expect(ok.match(/<section class="neo-error"/g)).toHaveLength(2);
    expect(ok).toMatch(/data-code="NEO_A"[^>]*data-kind="build"|data-kind="build"[^>]*data-code="NEO_A"/);
    expect(ok).toMatch(/data-code="NEO_B"[^>]*data-kind="run"|data-kind="run"[^>]*data-code="NEO_B"/);
    // a code in neither list throws, a code in both lists throws
    expect(() => render(md, `${lists('[`NEO_A`](#neo-a)', '[`NEO_B`](#neo-b)')}## NEO_C\n\ntext\n`)).toThrow(/NEO_C/);
    expect(() => render(md, `${lists('[`NEO_A`](#neo-a)', '[`NEO_A`](#neo-a)')}## NEO_A\n\ntext\n`)).toThrow(/NEO_A/);
  });

  // VitePress compiles the rendered page as a Vue template: a bare `<T>` is a tag with no end, and the site does not build.
  it('the errors page compiles as a Vue template', async () => {
    const vitepress = createRequire(import.meta.url).resolve('vitepress');
    const { compileTemplate } = createRequire(vitepress)('vue/compiler-sfc') as {
      compileTemplate: (options: { source: string; filename: string; id: string }) => { errors: unknown[] };
    };
    const html = render(await renderer(), read('docs/api/errors.md'), 'api/errors.md');
    expect(compileTemplate({ source: html, filename: 'errors.md', id: 'errors' }).errors.map(String)).toEqual([]);
  });

  // #188 part 5, A4; rewritten in part 6 (A6): the Fix lines are the pairs of a definition list, `<p><strong>Fix</strong>: ` is gone
  it('each Fix of an error card starts on its own block', async () => {
    const md = await renderer();
    const source = read('docs/api/errors.md');
    const html = render(md, source, 'api/errors.md');
    const card = (code: string) => new RegExp(`<section class="neo-error" data-code="${code}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
    const fixes = (text: string) => [...text.matchAll(/<dt>Fix<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map((match) => match[1]!);

    // 10 Fix lines follow one another in the source: each is a pair of its own, whose block is a paragraph
    const many = card('NEO_CONFIG_UNSUPPORTED');
    expect(fixes(many)).toHaveLength(10);
    for (const fix of fixes(many)) expect(fix, fix.slice(0, 60)).toMatch(/^\s*<p>[^<]/);
    expect(many).not.toContain('<strong>Fix</strong>');
    expect(many).not.toContain('<br>');

    // an entry with one Fix has one pair, with no label in the text of its block
    const one = card('NEO_CYCLE');
    expect(fixes(one)).toHaveLength(1);
    expect(fixes(one)[0]).toMatch(/^\s*<p>Break /);

    // the lines that are no card keep their soft breaks: the section with no code, and the intro line that says "The Fix is"
    const rest = html.slice(html.indexOf('id="rules-and-errors-with-no-code"'));
    expect(rest).toContain('<strong>Fix:</strong>');
    expect(rest).not.toContain('<br>');
    expect(html.slice(0, html.indexOf('<section class="neo-error"'))).not.toContain('<br>');
  });

  // #188 part 6, A6
  it('an error card header and body follow the contract', async () => {
    const md = await renderer();
    const source = read('docs/api/errors.md');
    const html = render(md, source, 'api/errors.md');
    const cards = [...html.matchAll(/<section class="neo-error" data-code="([A-Z_]+)"[^>]*>([\s\S]*?)<\/section>/g)].map((match) => ({ code: match[1]!, html: match[2]! }));
    expect(cards).toHaveLength(36);
    // the source of each entry: its code and the number of its Fix lines
    const entries = source.split(/^## (?=NEO_)/m).slice(1).map((entry) => {
      const [heading = '', ...rest] = entry.split('\n');
      const text = rest.join('\n').replace(/```[\s\S]*?```/g, '').split(/^#{1,2} /m)[0]!;
      return { code: /^NEO_[A-Z0-9_]+/.exec(heading)![0], fixes: (text.match(/^\*\*Fix\*\*/gm) ?? []).length };
    });
    expect(entries).toHaveLength(36);

    for (const { code, html: card } of cards) {
      const entry = entries.find((candidate) => candidate.code === code)!;
      // header: code, kind badge, Copy link, in that order, no Since slot (no entry has a Since line), and no Badge in the h2
      const head = /<header class="neo-error-head">([\s\S]*?)<\/header>/.exec(card)?.[1] ?? '';
      const order = [head.indexOf('<h2 '), head.indexOf('<span class="neo-kind">'), head.indexOf('<ErrorCopyLink ')];
      expect(order.every((at) => at >= 0), `${code}: the header holds h2, kind, Copy link`).toBe(true);
      expect(order, `${code}: header order`).toEqual([...order].sort((a, b) => a - b));
      const h2 = /<h2 [\s\S]*?<\/h2>/.exec(head)?.[0] ?? '';
      expect(h2, `${code}: the h2`).not.toMatch(/Badge|VPBadge/);
      expect(h2, `${code}: the h2 is the code`).toContain(code);
      expect(head, `${code}: no Since slot`).not.toContain('neo-since');

      // body: a definition list, Message first, Example last, one Fix pair for each Fix line of the source
      const body = /<div class="neo-error-body">([\s\S]*)<\/div>\s*$/.exec(card)?.[1] ?? '';
      expect(body, `${code}: a dl`).toMatch(/^\s*<dl class="neo-fields">[\s\S]*<\/dl>\s*$/);
      const pairs = [...body.matchAll(/<dt>([^<]*)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map((match) => ({ term: match[1]!, block: match[2]! }));
      const terms = pairs.map((pair) => pair.term);
      expect(terms[0], `${code}: first term`).toBe('Message');
      expect(terms[1], `${code}: second term`).toBe('Cause');
      expect(terms.at(-1), `${code}: last term`).toBe('Example');
      expect(terms.slice(2, -1).every((term) => term === 'Fix'), `${code}: ${terms.join(',')}`).toBe(true);
      expect(terms.filter((term) => term === 'Fix'), `${code}: one Fix pair per Fix line`).toHaveLength(entry.fixes);
      expect(body, `${code}: the labels are the dt, not bold text`).not.toMatch(/<strong>(Message|Cause|Fix|Example)<\/strong>/);
      // the dd of Message and of Example hold the blocks (a fence), the Fix and the Cause hold text
      expect(pairs[0]!.block, `${code}: Message block`).toMatch(/class="language-/);
      expect(pairs.at(-1)!.block, `${code}: Example block`).toMatch(/class="language-|<ul|<p/);
      for (const pair of pairs.filter((candidate) => candidate.term === 'Fix' || candidate.term === 'Cause')) expect(pair.block, `${code}: ${pair.term} has no leading colon`).toMatch(/^\s*<p>(?!:)/);
    }
  });

  // #186 part 1: the Since slot of a card shows only when its entry carries a Since line.
  const sinceLists = (build: string, run: string) => `**Reported at build time:** ${build}\n\n**Thrown at run time by the generated container:** ${run}\n\n`;
  const cardOf = (html: string, code: string) => new RegExp(`<section class="neo-error" data-code="${code}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
  const SLOT = /<span class="neo-since">\s*<span class="neo-since-label">Since<\/span>\s*<span class="neo-since-value">([^<]*)<\/span>\s*<\/span>/;

  it('the real errors page gives 36 cards and no Since slot', async () => {
    const md = await renderer();
    const html = render(md, read('docs/api/errors.md'), 'api/errors.md');
    expect(html.match(/<section class="neo-error"/g)).toHaveLength(36);
    expect(html.match(/neo-since/g) ?? []).toHaveLength(0);
    expect(html).not.toContain('>Since<');
    expect(html).not.toMatch(/>main(?: only)?</);
  });

  it('an entry with a Since line gives its card the Since slot and the value', async () => {
    const md = await renderer();
    const html = render(md, `${sinceLists('[`NEO_A`](#neo-a)', '[`NEO_B`](#neo-b)')}## NEO_A\n\n- **Since:** unreleased\n\n**Message**: boom\n\n## NEO_B\n\n- **Since:** 0.4.0\n\n**Message**: bang\n`);
    expect(html.match(/<section class="neo-error"/g)).toHaveLength(2);
    const head = (code: string) => /<header class="neo-error-head">([\s\S]*?)<\/header>/.exec(cardOf(html, code))?.[1] ?? '';
    expect(SLOT.exec(head('NEO_A'))?.[1]).toBe('unreleased');
    expect(SLOT.exec(head('NEO_B'))?.[1]).toBe('0.4.0');
    // the slot sits between the kind and the Copy link
    const a = head('NEO_A');
    expect([a.indexOf('<h2 '), a.indexOf('<span class="neo-kind">'), a.indexOf('<span class="neo-since">'), a.indexOf('<ErrorCopyLink ')]).toEqual(
      [a.indexOf('<h2 '), a.indexOf('<span class="neo-kind">'), a.indexOf('<span class="neo-since">'), a.indexOf('<ErrorCopyLink ')].sort((x, y) => x - y),
    );
    expect(a.indexOf('<span class="neo-since">')).toBeGreaterThan(a.indexOf('<span class="neo-kind">'));
  });

  it('the Since line leaves the body and its value is escaped text', async () => {
    const md = await renderer();
    const html = render(md, `${sinceLists('[`NEO_A`](#neo-a)', '[`NEO_B`](#neo-b)')}## NEO_A\n\n- **Since:** <b>x</b> & "y"\n\n**Message**: boom\n\n**Cause**: because\n\n## NEO_B\n\ntext\n`);
    const card = cardOf(html, 'NEO_A');
    const head = /<header class="neo-error-head">([\s\S]*?)<\/header>/.exec(card)?.[1] ?? '';
    expect(SLOT.exec(head)?.[1]).toBe('&lt;b&gt;x&lt;/b&gt; &amp; &quot;y&quot;');
    expect(card).not.toContain('<b>');
    const body = /<div class="neo-error-body">([\s\S]*)<\/div>/.exec(card)?.[1] ?? '';
    expect(body).not.toMatch(/Since|<ul|<li/);
    const terms = [...body.matchAll(/<dt>([^<]*)<\/dt>/g)].map((match) => match[1]);
    expect(terms).toEqual(['Message', 'Cause']);
  });

  it('a Since line after Message gives no slot, and a card without the line beside one with it gets none', async () => {
    const md = await renderer();
    const html = render(
      md,
      `${sinceLists('[`NEO_A`](#neo-a), [`NEO_C`](#neo-c)', '[`NEO_B`](#neo-b)')}## NEO_A\n\n- **Since:** unreleased\n\n**Message**: boom\n\n## NEO_B\n\n**Message**: bang\n\n## NEO_C\n\n**Message**: crash\n\n- **Since:** later\n`,
    );
    expect(html.match(/<section class="neo-error"/g)).toHaveLength(3);
    expect(cardOf(html, 'NEO_A')).toMatch(SLOT);
    expect(cardOf(html, 'NEO_B')).not.toContain('neo-since');
    expect(cardOf(html, 'NEO_C')).not.toContain('neo-since');
    // the later line is not a Since line: it stays where it was written, in the body
    expect(cardOf(html, 'NEO_C')).toContain('Since:');
  });

  it('DESIGN.md shows the Since slot only with a Since line', () => {
    const design = read('DESIGN.md');
    const section = /^## Error entry[^\n]*\n([\s\S]*?)(?=^## )/m.exec(design)?.[1] ?? '';
    expect(section, 'the Error entry section').not.toBe('');
    const since = section.split('\n').find((line) => line.startsWith('- Since:')) ?? '';
    expect(since).toContain('`- **Since:** <value>`');
    expect(since).toMatch(/only/);
    expect(since).not.toMatch(/"main"|main only|on main/);
  });

  // A9
  it('a card carries its anchor id and errors.md is unchanged', async () => {
    const source = read('docs/api/errors.md');
    // sha256 of docs/api/errors.md, taken again when the page changed (`shasum -a 256 docs/api/errors.md`)
    expect(createHash('sha256').update(source).digest('hex')).toBe('5ba234892188fb91734c0f7e3921cdf262ebdbcf2b868fda19b6a5abd31a5b6d');

    const md = await renderer();
    const html = render(md, source, 'api/errors.md');
    // the anchor of each code on the base is the target of its link in the two lists: `#neo-missing-provider`
    const listLines = source.split('\n').filter((line) => line.startsWith('**Reported at build time:**') || line.startsWith('**Thrown at run time by the generated container:**'));
    const anchors = listLines.flatMap((line) => [...line.matchAll(/\[`(NEO_[A-Z_]+)`\]\(#([a-z0-9-]+)\)/g)].map((match) => [match[1]!, match[2]!] as const));
    expect(anchors).toHaveLength(36);
    const cards = [...html.matchAll(/<section class="neo-error"[^>]*>([\s\S]*?)<\/section>/g)];
    expect(cards).toHaveLength(36);
    for (const [code, anchor] of anchors) {
      expect(anchor, code).toBe(code.toLowerCase().replaceAll('_', '-'));
      const card = cards.find((entry) => entry[0].includes(`data-code="${code}"`));
      expect(card, code).toBeDefined();
      // the id stays on the h2 inside the card (one id per anchor, the outline reads it); the card points at it
      expect(card![0], code).toContain(`aria-labelledby="${anchor}"`);
      expect(card![1], code).toMatch(new RegExp(`<h2 id="${anchor}"[^>]*>${code}`));
    }
  });
});
