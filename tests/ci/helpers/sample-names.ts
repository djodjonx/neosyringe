import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { proseLines } from '../../../scripts/docs/prose-words.mjs';

// Each name of a sample of a documentation page is declared for its reader: by a sample of the page, or of a page it
// links.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const FOLDERS = ['docs/guide', 'docs/api', 'docs/recipes'];

/** The samples cut out of a whole application: their names are said in the text of the page. */
const NAMED_IN_TEXT = ['examples/production-http/src/container.ts'];

/** The content of a file, by its path from the root of the repository; nothing when there is no such file. */
export type Read = (file: string) => string | undefined;

export const readRepo: Read = (file) => (existsSync(path.join(root, file)) ? readFileSync(path.join(root, file), 'utf8') : undefined);

/** Every page of the three folders, subfolders too. */
export function docPages(): string[] {
  return FOLDERS.flatMap((folder) =>
    readdirSync(path.join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.md'))
      .map((file) => `${folder}/${file.split(path.sep).join('/')}`),
  ).sort();
}

/** The lines of each example file that a page shows, by file: the lines of its regions, or all of them. */
function shownLines(markdown: string, read: Read): Map<string, Set<number>> {
  const shown = new Map<string, Set<number>>();
  for (const [, file = '', region] of markdown.matchAll(/^<<< @\/\.\.\/(examples\/[\w./-]+\.ts)(?:#([\w-]+))?/gm)) {
    const lines = (read(file) ?? '').split('\n').map((line) => line.trim());
    const from = region === undefined ? 0 : lines.indexOf(`// #region ${region}`);
    const to = region === undefined ? lines.length : lines.indexOf(`// #endregion ${region}`);
    if (from < 0) throw new Error(`${file} has no region ${region}`);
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
function undeclaredNames(file: string, content: string, shown: ReadonlySet<number>): string[] {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.ES2022, true);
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

/** The names of the samples of a page that nothing declares for its reader, one line each. */
export function problemsOf(page: string, read: Read = readRepo): string[] {
  const markdown = read(page) ?? '';
  const prose = proseLines(markdown).map(({ text }) => text).join('\n');
  const linked = [...markdown.matchAll(/\]\(\.\/([\w-]+)\.md(?:#[\w-]+)?\)/g)].map((match) =>
    shownLines(read(path.posix.join(path.posix.dirname(page), `${match[1]}.md`)) ?? '', read),
  );
  return [...shownLines(markdown, read)].flatMap(([file, lines]) => {
    const elsewhere = linked.flatMap((other) => [...(other.get(file) ?? [])]);
    return undeclaredNames(file, read(file) ?? '', new Set([...lines, ...elsewhere]))
      .filter((name) => !NAMED_IN_TEXT.includes(file) || !prose.includes(`\`${name}\``))
      .map((name) => `${page}: ${name} of ${file}`);
  });
}
