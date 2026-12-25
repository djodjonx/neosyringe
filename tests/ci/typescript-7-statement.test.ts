import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_TYPESCRIPT } from '../../packages/core/src/typescriptSupport';

// #104: the TypeScript 7 statement. The compatibility page and Installation publish it, contributing/release/typescript-7.md
// holds the runs behind it. scripts/ci/consumer-dist.mjs checks the same report against a real typescript@7.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORT = 'contributing/release/typescript-7.md';
const PATHS = ['bundler plugin', 'CLI', 'VS Code extension', 'tsc transformer', 'tsserver plugin'];
const STATEMENT_PAGES = [
  'README.md',
  'packages/unplugin/README.md',
  'packages/neosyringe/USAGE.md',
  'docs/guide/installation.md',
  'docs/api/compatibility.md',
  'docs/api/errors.md',
  'contributing/release/compatibility.md',
];
const CAPABILITIES = [
  'Config reading',
  'Program creation',
  'Source file access',
  'AST guards and traversal',
  'Symbol and type queries',
  'Scope lookup',
  'Module resolution',
  'Emit interception',
  'Editor plugin host',
  'Transformer host',
];

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** The report, or '' while it does not exist, so a missing report fails on the assertion about its content. */
function report(): string {
  const file = path.join(root, REPORT);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The cells of each table row under `heading`, header and separator rows dropped. */
function tableRows(markdown: string, heading: string): string[][] {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return [];
  const next = markdown.indexOf('\n## ', start + 1);
  const section = markdown.slice(start, next < 0 ? undefined : next);
  return section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) => line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim()));
}

/** The text of `markdown` from `heading` to the next H2, or '' when the heading is missing. */
function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return '';
  const next = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, next < 0 ? undefined : next);
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** The `## TypeScript 7.1.2` section cut before its `### Decision`, so a table reader never reaches the Decision table. */
function beforeDecision(): string {
  const text = section(report(), '## TypeScript 7.1.2');
  const decision = text.indexOf('\n### Decision\n');
  return decision < 0 ? text : text.slice(0, decision);
}

/** The text of `heading` (an H3) up to the next H3, or '' when the heading is missing. */
function block(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return '';
  const next = markdown.indexOf('\n### ', start + 1);
  return markdown.slice(start, next < 0 ? undefined : next);
}

/** The cells of the header row of the table under the H3 `heading`. */
function tableHeader(markdown: string, heading: string): string[] {
  const line = block(markdown, heading).split('\n').find((text) => text.startsWith('|'));
  return line === undefined ? [] : line.slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim());
}

/** The cells of each body row of the one HTML table of the `## TypeScript 7.1` section of the compatibility page. */
function htmlTableRows(text: string): string[][] {
  const body = text.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  return [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((row) => [...(row[1] ?? '').matchAll(/<td>([\s\S]*?)<\/td>/g)].map((cell) => (cell[1] ?? '').trim()));
}

/** The x.y.z of `range` that `text` lacks, compared on the list `/\d+\.\d+\.\d+/g` gives for both. */
function missingVersions(text: string, range: string): string[] {
  const present = new Set(text.match(/\d+\.\d+\.\d+/g) ?? []);
  return (range.match(/\d+\.\d+\.\d+/g) ?? []).filter((version) => !present.has(version));
}

/** The names of the marker line `Calls absent by name on <version>: \`a\`, \`b\``, the line consumer-dist reads too. */
function absentCalls(markdown: string): string[] {
  const line = markdown.split('\n').find((text) => text.startsWith('Calls absent by name on ')) ?? '';
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
}

describe('TypeScript 7 statement', () => {
  it('every statement page holds 5.9, 6.0 and 7.1 and says TypeScript 7.0 is not supported', () => {
    const problems = STATEMENT_PAGES.flatMap((file) => {
      const page = read(file);
      return ['5.9', '6.0', '7.1', 'TypeScript 7.0 is not supported'].filter((needle) => !page.includes(needle)).map((needle) => `${file}: lacks ${needle}`);
    });
    expect(problems).toEqual([]);
    expect(read('docs/guide/installation.md').split('TypeScript 7.0 is not supported').length - 1, 'installation.md, once').toBe(1);
  });

  it('the TypeScript 7.1 table of the compatibility page has five rows and tsc and tsserver say no with a replacement', () => {
    const text = section(read('docs/api/compatibility.md'), '## TypeScript 7.1');
    expect(text.split('<table>').length - 1, 'tables').toBe(1);
    const rows = htmlTableRows(text);
    expect(rows.map((cells) => [cells[0], cells[1]])).toEqual([
      ['bundler plugin', 'yes'],
      ['CLI', 'yes'],
      ['VS Code extension', 'yes'],
      ['tsc transformer', 'no'],
      ['tsserver plugin', 'no'],
    ]);
    expect(rows[3]?.[2], 'tsc transformer replacement').toContain('bundler plugin');
    expect(rows[4]?.[2], 'tsserver plugin replacement').toContain('VS Code extension');
  });

  it('the release compatibility page states the 7.1 paths and no 7.0.2 not-supported line', () => {
    const page = read('contributing/release/compatibility.md');
    expect(page.match(/^- TypeScript 7, .*: not supported, checked on typescript 7\.0\.2/gm) ?? []).toEqual([]);
    const expected = ['yes', 'yes', 'yes', 'no', 'no'];
    PATHS.forEach((label, at) => {
      const line = new RegExp(`^- TypeScript 7\\.1, ${escape(label)}: ${expected[at] === 'yes' ? 'supported' : 'not supported'}, checked on typescript 7\\.1\\.2 on \\d{4}-\\d{2}-\\d{2}`, 'm');
      expect(page, label).toMatch(line);
    });
  });

  it('each 7.1.2 Decision row holds a command with its output or a run id and the job name', () => {
    const decision = section(report(), '## TypeScript 7.1.2');
    const rows = tableRows(decision, '### Decision');
    expect(rows.map((cells) => cells[0])).toEqual(PATHS);
    for (const cells of rows) {
      const evidence = cells.slice(1).join(' ');
      const command = /`(?:node|npx|npm|pnpm|ls|grep|cat) [^`]+`[^`]*`[^`]+`/.test(evidence);
      const run = /run \d{8,}/.test(evidence) && evidence.includes('`TypeScript 7.1`');
      expect(command || run, cells[0]).toBe(true);
    }
  });

  it('each statement page names every version of SUPPORTED_TYPESCRIPT', () => {
    expect(STATEMENT_PAGES.filter((file) => missingVersions(read(file), SUPPORTED_TYPESCRIPT).length > 0)).toEqual([]);
    const seventyOne = SUPPORTED_TYPESCRIPT.split('||').map((part) => part.trim()).pop() ?? '';
    expect(missingVersions(section(read('docs/api/compatibility.md'), '## TypeScript 7.1'), seventyOne)).toEqual([]);
    expect(missingVersions('5.9.3, 6.0.3 and 7.1.2', '~5.9.3 || ~6.0.3 || ~7.2.0')).toEqual(['7.2.0']);
  });

  it('Getting Started states the TypeScript requirement before the first install block', () => {
    const guide = read('docs/guide/installation.md');
    const requirement = guide.indexOf('TypeScript 7 is not supported');
    const firstInstall = guide.indexOf('```bash');
    expect(requirement).toBeGreaterThanOrEqual(0);
    expect(firstInstall).toBeGreaterThanOrEqual(0);
    expect(requirement).toBeLessThan(firstInstall);
  });

  it('the README of the plugin puts neosyringe-tsc-guard before tsc and says that it stops an unpatched compiler', () => {
    const [, section = ''] = read('packages/unplugin/README.md').split('\n## `tsc` and `nest build`\n');
    const text = section.split('\n## ')[0] ?? '';
    expect(text).toMatch(/"build":\s*"neosyringe-tsc-guard && tsc"/);
    expect(text).toMatch(/exits 1 while ts-patch has not patched TypeScript/);
    expect(text).toContain('npx ts-patch install');
  });

  it('Getting Started and README put neosyringe-tsc-guard before tsc in the ts-patch build script', () => {
    // #134: tsc 7 is native and loads no transformer, so the guard has to run first, in the script the pages document.
    // The tsc setup page includes examples/setup/tsc/package.json: that file is the build script the page shows.
    expect(read('docs/guide/setup/tsc.md')).toContain('<<< @/../examples/setup/tsc/package.json');
    // The ts-patch build is `build`; `neosyringe-check build` is `build:ts7`.
    expect(read('examples/setup/tsc/package.json'), 'examples/setup/tsc/package.json').toMatch(/"build":\s*"neosyringe-tsc-guard && tsc/);
    expect(read('README.md'), 'README.md').toMatch(/"build":\s*"neosyringe-tsc-guard && tsc/);
  });

  it('every capability row of the report has a command', () => {
    const rows = tableRows(report(), '## Capabilities');
    expect(rows.map((cells) => cells[0])).toEqual(CAPABILITIES);
    for (const cells of rows) {
      expect(cells, cells[0]).toHaveLength(4);
      expect(cells[3], cells[0]).toMatch(/^`(node|npx|npm|ls|grep|cat) [^`]+`/);
    }
  });

  it('the 7.1.2 Setup block has has.mjs, typescript/sync, typescript/ast, npm install typescript@7.1.2 and no typescript/unstable', () => {
    const setup = block(beforeDecision(), '### Setup');
    expect(setup, 'Setup block').not.toBe('');
    expect(setup).toContain('has.mjs');
    expect(setup).toContain('typescript/sync');
    expect(setup).toContain('typescript/ast');
    expect(setup).toMatch(/npm install -D typescript@7\.1\.2/);
    expect(setup).not.toContain('typescript/unstable');
  });

  it('the 7.1.2 Capabilities table has the ten CAPABILITIES rows in order', () => {
    const text = beforeDecision();
    expect(tableHeader(text, '### Capabilities')).toEqual(['Capability', 'Call on 5.9', 'TypeScript 7.1.2', 'Command']);
    const rows = tableRows(text, '### Capabilities');
    expect(rows.map((cells) => cells[0])).toEqual(CAPABILITIES);
    const base = tableRows(report(), '## Capabilities');
    expect(base).toHaveLength(CAPABILITIES.length);
    rows.forEach((cells, at) => {
      expect(cells, cells[0]).toHaveLength(4);
      expect(cells[1], `${cells[0]}: Call on 5.9`).toBe(base[at]?.[1]);
    });
  });

  it('each 7.1.2 capability row has a command and a non-empty 7.1.2 cell', () => {
    const rows = tableRows(beforeDecision(), '### Capabilities');
    expect(rows).toHaveLength(CAPABILITIES.length);
    for (const cells of rows) {
      expect(cells[3], cells[0]).toMatch(/^`(node|npx|npm|ls|grep|cat) [^`]+`/);
      expect((cells[2] ?? '').length, `${cells[0]}: 7.1.2 cell`).toBeGreaterThan(0);
    }
  });

  it('the 7.1.2 section says a name on a prototype proves neither signature nor behaviour', () => {
    expect(beforeDecision()).toMatch(/name[^.]*prototype[^.]*proves neither[^.]*signature nor[^.]*behaviour/);
  });

  it('the 7.0.2 text and the 7.1.2 Decision section keep their pinned sha256, and Setup, Capabilities, Decision come in that order', () => {
    const text = report();
    const heading = text.indexOf('\n## TypeScript 7.1.2\n');
    const setup = text.indexOf('\n### Setup\n', heading);
    const capabilities = text.indexOf('\n### Capabilities\n', heading);
    const decision = text.indexOf('\n### Decision\n', heading);
    expect(heading, '7.1.2 heading').toBeGreaterThan(0);
    expect(setup, 'Setup after the heading').toBeGreaterThan(heading);
    expect(capabilities, 'Capabilities after Setup').toBeGreaterThan(setup);
    expect(decision, 'Decision after Capabilities').toBeGreaterThan(capabilities);
    // Pinned on base 288c96f4; the text before the section was pinned again with the refusal of a 7.x pre-release outside the range (#388), then with the citations of the split core files by name (#403).
    expect(sha256(text.slice(0, heading)), 'text before the 7.1.2 section').toBe('efb49b74ca2ced411086074374a4539ecb70aa1b279184e61ed1ae1ce64ab50c');
    expect(sha256(section(text, '### Decision')), '7.1.2 Decision section').toBe('dd08a5eb5417c46c42e775b2c46480569f228e85a03b3c9b39037ec7d59d8b2a');
  });

  it('every recorded absent call exists on the workspace TypeScript', () => {
    const calls = absentCalls(report());
    expect(calls.length).toBeGreaterThan(0);
    const program = ts.createProgram([], { noLib: true });
    const owners: Record<string, object> = { ts, Program: program, Checker: program.getTypeChecker() };
    const missing = calls.filter((call) => {
      const [owner = '', member = ''] = call.split('.');
      const target = owners[owner];
      return target === undefined || typeof Reflect.get(target, member) !== 'function';
    });
    expect(missing, `absent on typescript ${ts.version}`).toEqual([]);
  });
});
