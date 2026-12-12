import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { proseLines } from '../../scripts/docs/prose-words.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

type Rule = 'repository-path' | 'ticket-id' | 'audit-word' | 'hedge';

const RULES: ReadonlyArray<readonly [Rule, RegExp]> = [
  ['repository-path', /`(?:packages|tests|scripts|docs|contributing|\.github)\/[^`]*`/g],
  ['ticket-id', /\b(?:[TGE]\d{2}(?:-[A-Z0-9]+)?|NS\d{3}|MG-\d+)\b/g],
  ['audit-word', /qualif\w*|candidate|correction plan|\bstage [A-J]\b/gi],
  ['hedge', /promises? no\b|makes no claim|not stated on the page/gi],
];

/** The user pages of a repository root, read from disk: `docs/guide/*.md`, `docs/guide/setup/*.md`, `docs/api/*.md`, `docs/tools/*.md`, `docs/recipes/*.md` and `docs/index.md`. No page is skipped by path (#183: Upgrading is linted like the others). */
function userPages(root: string): string[] {
  const pages: string[] = [];
  for (const dir of ['guide', 'guide/setup', 'api', 'tools', 'recipes']) {
    let entries: string[] = [];
    try {
      entries = readdirSync(path.join(root, 'docs', dir)).sort();
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.endsWith('.md')) pages.push(`docs/${dir}/${entry}`);
    }
  }
  pages.push('docs/index.md');
  return pages;
}

/** One `path:line rule match` per hit. Link targets `](...)` are dropped before the rules. */
function lint(root: string, read: (page: string) => string | undefined): string[] {
  const hits: string[] = [];
  for (const page of userPages(root)) {
    const markdown = read(page);
    if (markdown === undefined) continue;
    for (const { line, text } of proseLines(markdown)) {
      const prose = text.replace(/\]\([^)]*\)/g, ']');
      for (const [rule, pattern] of RULES) {
        for (const match of prose.matchAll(pattern)) hits.push(`${page}:${line} ${rule} ${match[0]}`);
      }
    }
  }
  return hits;
}

let roots: string[] = [];

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots = [];
});

function tempRoot(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'docs-style-'));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

function lintRoot(root: string): string[] {
  return lint(root, (page) => {
    try {
      return readFileSync(path.join(root, page), 'utf8');
    } catch {
      return undefined;
    }
  });
}

const OUTSIDE: ReadonlyArray<readonly [Rule, string, string]> = [
  ['repository-path', 'see `packages/core/src/x.ts:12` for the rule.', '`packages/core/src/x.ts:12`'],
  ['ticket-id', 'Fixed by T10-W3 in the last release.', 'T10-W3'],
  ['audit-word', 'The candidate build passed.', 'candidate'],
  ['hedge', 'This page promises no latency.', 'promises no'],
];

describe('docs style lint', () => {
  it('the 39 user pages hold no repository path, ticket id, audit word or hedge', () => {
    // 39 pages of docs/guide (Upgrading included), docs/api, docs/tools, docs/recipes and docs/index.md, plus the 5 pages of docs/guide/setup.
    const pages = userPages(repo);
    expect(pages.filter((page) => !page.startsWith('docs/guide/setup/'))).toHaveLength(39);
    expect(pages.filter((page) => page.startsWith('docs/guide/setup/'))).toHaveLength(5);
    const hits = lintRoot(repo);
    const perRule = Object.fromEntries(RULES.map(([rule]) => [rule, hits.filter((hit) => hit.split(' ')[1] === rule).length]));
    expect(perRule).toEqual({ 'repository-path': 0, 'ticket-id': 0, 'audit-word': 0, hedge: 0 });
    expect(hits).toEqual([]);
  });

  it('fixtures: each rule fails outside code and passes in fences, <<< lines, frontmatter and link targets', () => {
    for (const [rule, sentence, match] of OUTSIDE) {
      const failing = tempRoot({ 'docs/guide/a.md': `# Title\n\n${sentence}\n` });
      expect(lintRoot(failing), rule).toEqual([`docs/guide/a.md:3 ${rule} ${match}`]);

      const passing = tempRoot({
        'docs/guide/a.md': [
          '---',
          `note: ${sentence}`,
          '---',
          '# Title',
          '```ts',
          sentence,
          '```',
          '~~~',
          sentence,
          '~~~',
          '````md',
          '```',
          sentence,
          '```',
          '````',
          `<<< @/../examples/${sentence.replace(/\s/g, '-')}.ts`,
          '',
        ].join('\n'),
      });
      expect(lintRoot(passing), rule).toEqual([]);
    }

    // The line numbers stay right after the fences close.
    const mixed = tempRoot({ 'docs/guide/a.md': ['````md', '```', 'T10-W3', '```', '````', 'G04 after the fence', ''].join('\n') });
    expect(lintRoot(mixed)).toEqual(['docs/guide/a.md:6 ticket-id G04']);

    // A link target is dropped; a bare id in prose is not.
    const link = tempRoot({
      'docs/guide/a.md': 'See [the benchmark](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/G04-x.md).\n',
    });
    expect(lintRoot(link)).toEqual([]);
    const bare = tempRoot({ 'docs/guide/a.md': 'See G04.\n' });
    expect(lintRoot(bare)).toEqual(['docs/guide/a.md:1 ticket-id G04']);

    // An empty page passes.
    expect(lintRoot(tempRoot({ 'docs/guide/a.md': '' }))).toEqual([]);
  });

  // The name is the one the contract maps (A8). Since #183 no page is skipped by path: a leftover `guide/migration.md` is linted like the others.
  it('lints a new page of a temp docs root and skips guide/migration.md', () => {
    const root = tempRoot({
      'docs/guide/migration.md': 'T10-W3\n',
      'docs/guide/upgrading.md': 'Stage C of the candidate.\n',
      'docs/guide/brand-new.md': 'T10-W3\n',
      'docs/api/brand-new.md': 'The candidate build.\n',
      'docs/api/migration.md': 'MG-12\n',
      'docs/index.md': 'This page promises no latency.\n',
    });
    expect(lintRoot(root)).toEqual([
      'docs/guide/brand-new.md:1 ticket-id T10-W3',
      'docs/guide/migration.md:1 ticket-id T10-W3',
      'docs/guide/upgrading.md:1 audit-word Stage C',
      'docs/guide/upgrading.md:1 audit-word candidate',
      'docs/api/brand-new.md:1 audit-word candidate',
      'docs/api/migration.md:1 ticket-id MG-12',
      'docs/index.md:1 hedge promises no',
    ]);
  });

  it('lints a setup page', () => {
    const root = tempRoot({
      'docs/guide/setup/brand-new.md': 'The candidate build.\n',
      'docs/guide/setup/clean.md': '# Set up\n\n<<< @/../examples/setup/vite/vite.config.ts\n',
    });
    expect(lintRoot(root)).toEqual(['docs/guide/setup/brand-new.md:1 audit-word candidate']);
  });
});
