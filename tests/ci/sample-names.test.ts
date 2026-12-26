import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { proseLines } from '../../scripts/docs/prose-words.mjs';
import { docPages, problemsOf as pageProblems, type Read } from './helpers/sample-names';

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

/** The pages another line owns, still red. Part 2 of #554 empties this list. */
const LATER: Readonly<Record<string, '#554'>> = {
  'docs/api/errors.md': '#554',
  'docs/guide/upgrading.md': '#554',
};

/** A reader of made-up files. */
const made = (files: Readonly<Record<string, string>>): Read => (file) => files[file];
const lines = (...text: string[]): string => text.join('\n');

describe('names of the samples of every page', () => {
  it.each(docPages().filter((page) => !(page in LATER)))('each name of a sample of %s is declared for its reader', (page) => {
    expect(pageProblems(page)).toEqual([]);
  });

  it('each page of LATER is still red', () => {
    const owned = ['docs/api/errors.md', 'docs/guide/upgrading.md', 'docs/guide/registering.md', 'docs/guide/resolving.md'];
    expect(owned).toEqual(expect.arrayContaining(Object.keys(LATER)));
    expect(Object.keys(LATER).filter((page) => pageProblems(page).length === 0)).toEqual([]);
  });

  it('an unknown include name is named', () => {
    const run = '<<< @/../examples/made/run.mjs#run';
    const page = lines('`Worker` does the work.', '', '```js', 'const known = 2;', '```', '', run);
    const read = made({
      'examples/made/run.mjs': lines('const Worker = 1;', 'const known = 2;', '// #region run', 'console.log(Worker, known);', '// #endregion run'),
      'docs/guide/made.md': page,
      'docs/api/made.md': page,
      'docs/recipes/made.md': page,
      'docs/guide/relative.md': lines('[the worker](./shown.md#worker)', '', run),
      'docs/guide/absolute.md': lines('[the worker](/guide/shown)', '', run),
      'docs/guide/shown.md': '<<< @/../examples/made/run.mjs',
      // A linked page that declares the same name elsewhere shows another `Worker`, not the one of the file.
      'docs/guide/elsewhere.md': lines('[a worker](./other.md)', '', '```js', 'const known = 2;', '```', '', run),
      'docs/guide/other.md': lines('```js', 'const Worker = 2;', '```'),
    });
    expect(pageProblems('docs/guide/made.md', read)).toEqual(['docs/guide/made.md: Worker of examples/made/run.mjs']);
    expect(pageProblems('docs/guide/elsewhere.md', read)).toEqual(['docs/guide/elsewhere.md: Worker of examples/made/run.mjs']);
    for (const fine of ['docs/api/made.md', 'docs/recipes/made.md', 'docs/guide/relative.md', 'docs/guide/absolute.md']) {
      expect(pageProblems(fine, read), fine).toEqual([]);
    }
  });

  it('an unshown relative import is named', () => {
    const use = '<<< @/../examples/made/use.ts';
    const read = made({
      'examples/made/use.ts': lines("import { z } from 'zod';", "import { Db } from './db';", 'new Db(z);'),
      'examples/made/db.ts': 'export class Db {}',
      'docs/guide/made.md': use,
      'docs/guide/linking.md': lines('[the database](../api/db)', '', use),
      'docs/api/db.md': '<<< @/../examples/made/db.ts',
    });
    expect(pageProblems('docs/guide/made.md', read)).toEqual(['docs/guide/made.md: Db of examples/made/use.ts']);
    expect(pageProblems('docs/guide/linking.md', read)).toEqual([]);
  });

  it('an unknown fence name is named', () => {
    const read = made({
      'docs/guide/made.md': lines(
        '```typescript [app.ts]',
        "import { useInterface } from '@djodjonx/neosyringe';",
        "import { Cache } from './cache';",
        'function wrap<Item>(input: Item): Promise<Item> {',
        '  const { length: size } = [input];',
        '  process.emitWarning(document.title, String(size));',
        '  return Promise.resolve(input);',
        '}',
        'defineBuilderConfig({ injections: [{ token: useInterface<Mystery>() }] });',
        '```',
        '',
        '```text',
        'Unread',
        '```',
      ),
    });
    expect(pageProblems('docs/guide/made.md', read)).toEqual([
      'docs/guide/made.md: Cache of the fence of line 1',
      'docs/guide/made.md: Mystery of the fence of line 1',
    ]);
  });

  it('fragment fence names are read', () => {
    const registration = "import { useInterface } from '@djodjonx/neosyringe';";
    const read = made({
      'docs/api/made.md': lines('```ts', '{ token: TokenX, provider: ProviderY }', '```', '', '```mts', 'resolve<T>(token: Key<T>): Answer<T>', '```'),
      // Fragments beside statements: a property name stays a property name.
      'docs/api/beside.md': lines('```ts', registration, '', '{ token: TokenX, provider: ProviderY }, // one', '{', '  token: KeyZ,', '  scoped: true', '}', '', 'const kept = 1;', '```'),
      // What a sample leaves out is no name: this guide has no text that could say one.
      'docs/guide/elided.md': lines('```ts', '[...]', '```', '', '```ts', '{...}', '```'),
    });
    expect(pageProblems('docs/guide/elided.md', read)).toEqual([]);
    expect(pageProblems('docs/api/beside.md', read)).toEqual([
      'docs/api/beside.md: TokenX of the fence of line 1',
      'docs/api/beside.md: ProviderY of the fence of line 1',
      'docs/api/beside.md: KeyZ of the fence of line 1',
    ]);
    expect(pageProblems('docs/api/made.md', read)).toEqual([
      'docs/api/made.md: TokenX of the fence of line 1',
      'docs/api/made.md: ProviderY of the fence of line 1',
      'docs/api/made.md: Key of the fence of line 5',
      'docs/api/made.md: Answer of the fence of line 5',
    ]);
  });
});
