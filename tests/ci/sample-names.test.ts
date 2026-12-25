import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { proseLines } from '../../scripts/docs/prose-words.mjs';

// A sample that uses `AuthPlugin` when no page declares `AuthPlugin` cannot be read, nor copied. Each name of a sample of
// these guides is declared by a sample of the same page, or by a sample of a page the guide links.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GUIDES = ['multi', 'multi-containers', 'scopes', 'aliases', 'observability', 'resolving', 'disposable'] as const;

/** The samples cut out of a whole application: their names are said in the text of the page. */
const NAMED_IN_TEXT = ['examples/production-http/src/container.ts'];

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** The lines of each example file that a page shows, by file: the lines of its regions, or all of them. */
function shownLines(markdown: string): Map<string, Set<number>> {
  const shown = new Map<string, Set<number>>();
  for (const [, file = '', region] of markdown.matchAll(/^<<< @\/\.\.\/(examples\/[\w./-]+\.ts)(?:#([\w-]+))?/gm)) {
    const lines = read(file).split('\n').map((line) => line.trim());
    const from = region === undefined ? 0 : lines.indexOf(`// #region ${region}`);
    const to = region === undefined ? lines.length : lines.indexOf(`// #endregion ${region}`);
    expect(from, `${file} has the region ${region}`).toBeGreaterThanOrEqual(0);
    const kept = shown.get(file) ?? new Set<number>();
    for (let line = from; line < to; line += 1) kept.add(line);
    shown.set(file, kept);
  }
  return shown;
}

/** The names a file declares at its top level, with their line. */
function declaredNames(source: ts.SourceFile): Map<string, number> {
  const names = new Map<string, number>();
  const add = (name: ts.Node, statement: ts.Statement): void => {
    if (ts.isIdentifier(name)) names.set(name.text, source.getLineAndCharacterOfPosition(statement.getStart()).line);
  };
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) for (const { name } of statement.declarationList.declarations) add(name, statement);
    else if ((ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isFunctionDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) && statement.name) {
      add(statement.name, statement);
    }
  }
  return names;
}

/** The names of `file` that the lines `shown` use and do not declare. */
function undeclaredNames(file: string, shown: ReadonlySet<number>): string[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.ES2022, true);
  const declared = declaredNames(source);
  const missing = new Set<string>();
  const visit = (node: ts.Node): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart()).line;
    const member = (ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent)) && node.parent.name === node;
    if (ts.isIdentifier(node) && !member && shown.has(line)) {
      const at = declared.get(node.text);
      if (at !== undefined && !shown.has(at)) missing.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return [...missing];
}

/** The guides that a guide links, `./name.md` with or without an anchor. */
function linkedGuides(markdown: string): string[] {
  return [...markdown.matchAll(/\]\(\.\/([\w-]+)\.md(?:#[\w-]+)?\)/g)].map((match) => match[1] ?? '');
}

function problemsOf(guide: string): string[] {
  const markdown = read(`docs/guide/${guide}.md`);
  const prose = proseLines(markdown).map(({ text }) => text).join('\n');
  const linked = linkedGuides(markdown).map((name) => shownLines(read(`docs/guide/${name}.md`)));
  return [...shownLines(markdown)].flatMap(([file, lines]) => {
    const elsewhere = linked.flatMap((page) => [...(page.get(file) ?? [])]);
    return undeclaredNames(file, new Set([...lines, ...elsewhere]))
      .filter((name) => !NAMED_IN_TEXT.includes(file) || !prose.includes(`\`${name}\``))
      .map((name) => `${guide}.md: ${name} of ${file}`);
  });
}

describe('names of the samples', () => {
  it.each(GUIDES)('each name of a sample of %s.md is declared for its reader', (guide) => {
    expect(problemsOf(guide)).toEqual([]);
  });

  it('Cleaning up shows a class with a dispose method', () => {
    const [file, lines] = [...shownLines(read('docs/guide/disposable.md'))][0] ?? ['', new Set<number>()];
    const shown = read(file).split('\n').filter((_, line) => lines.has(line)).join('\n');
    expect(shown).toMatch(/class \w+ \{[^}]*\bdispose\(\)/);
  });
});
