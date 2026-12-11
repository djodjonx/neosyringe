import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

// #104: the TypeScript 7 statement. The compatibility page and Installation publish it, contributing/release/typescript-7.md
// holds the runs behind it. scripts/ci/consumer-dist.mjs checks the same report against a real typescript@7.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORT = 'contributing/release/typescript-7.md';
const INTEGRATIONS = ['bundler plugin', 'CLI', 'editor plugin', 'no-bundler tsc path'];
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

/** The names of the marker line `Calls absent by name on <version>: \`a\`, \`b\``, the line consumer-dist reads too. */
function absentCalls(markdown: string): string[] {
  const line = markdown.split('\n').find((text) => text.startsWith('Calls absent by name on ')) ?? '';
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
}

describe('TypeScript 7 statement', () => {
  it('compatibility page names the TypeScript 7 status of the four integrations', () => {
    const page = read('contributing/release/compatibility.md');
    for (const label of INTEGRATIONS) {
      const line = new RegExp(`^- TypeScript 7, ${escape(label)}: (not )?supported, checked on typescript 7\\.\\d+\\.\\d+ on \\d{4}-\\d{2}-\\d{2}`, 'm');
      expect(page, label).toMatch(line);
    }
  });

  it('Getting Started states the TypeScript requirement before the first install block', () => {
    const guide = read('docs/guide/installation.md');
    const requirement = guide.indexOf('TypeScript 7 is not supported');
    const firstInstall = guide.indexOf('```bash');
    expect(requirement).toBeGreaterThanOrEqual(0);
    expect(firstInstall).toBeGreaterThanOrEqual(0);
    expect(requirement).toBeLessThan(firstInstall);
  });

  it('Getting Started and README put neosyringe-tsc-guard before tsc in the ts-patch build script', () => {
    // #134: tsc 7 is native and loads no transformer, so the guard has to run first, in the script the pages document.
    // The tsc setup page includes examples/setup/tsc/package.json: that file is the build script the page shows.
    expect(read('docs/guide/setup/tsc.md')).toContain('<<< @/../examples/setup/tsc/package.json');
    for (const file of ['examples/setup/tsc/package.json', 'README.md']) {
      expect(read(file), file).toMatch(/"build":\s*"neosyringe-tsc-guard && tsc/);
    }
  });

  it('every capability row of the report has a command', () => {
    const rows = tableRows(report(), '## Capabilities');
    expect(rows.map((cells) => cells[0])).toEqual(CAPABILITIES);
    for (const cells of rows) {
      expect(cells, cells[0]).toHaveLength(4);
      expect(cells[3], cells[0]).toMatch(/^`(node|npx|npm|ls|grep|cat) [^`]+`/);
    }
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
