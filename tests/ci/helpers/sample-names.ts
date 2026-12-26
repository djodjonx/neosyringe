import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { proseLines } from '../../../scripts/docs/prose-words.mjs';

// Each name of a sample of a documentation page is declared for its reader: by a sample of the page, or of a page it
// links. A sample is a `<<<` include of an example file, or a TypeScript or JavaScript fence.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const FOLDERS = ['docs/guide', 'docs/api', 'docs/recipes'];

/** The pages, and the example files, whose names may be said in backticks in the text of a page. */
const NAMED_IN_TEXT: Readonly<Record<string, string>> = {
  'docs/api/': 'a reference page: its samples are fragments',
  'docs/recipes/': 'a recipe is cut out of a whole application',
  'examples/production-http/src/container.ts': 'samples cut out of a whole application',
};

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

interface Sample {
  /** The example file of an include, or where the fence starts. */
  readonly origin: string;
  /** The names the sample shows a declaration of. */
  readonly declares: readonly string[];
  /** The names the sample needs a declaration of. */
  readonly uses: readonly string[];
  /** The names an include's own file declares: on a linked page, only a sample of that file shows them. */
  readonly own: ReadonlySet<string>;
}

/** The globals of the language, Node and the DOM, and the exports of the packages of the repository. */
let known: ReadonlySet<string> | undefined;

function knownNames(): ReadonlySet<string> {
  if (known) return known;
  const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile).config as { compilerOptions: { paths: Record<string, string[]> } };
  const entries = Object.values(config.compilerOptions.paths).map(([target = '']) => {
    const file = path.join(root, target);
    return file.endsWith('.ts') ? file : path.join(file, 'index.ts');
  });
  const { options } = ts.convertCompilerOptionsFromJson({ ...config.compilerOptions, lib: ['esnext', 'dom'], types: [], noEmit: true }, root);
  const program = ts.createProgram(entries, options);
  const checker = program.getTypeChecker();
  const lib = program.getSourceFiles().find((file) => file.fileName.endsWith('lib.es5.d.ts'));
  if (!lib) throw new Error('no TypeScript lib');
  const exported = entries.flatMap((entry) => {
    const source = program.getSourceFile(entry);
    const symbol = source && checker.getSymbolAtLocation(source);
    if (!symbol) throw new Error(`no module at ${entry}`);
    return checker.getExportsOfModule(symbol);
  });
  const globals = checker.getSymbolsInScope(lib, ts.SymbolFlags.Value | ts.SymbolFlags.Type | ts.SymbolFlags.Namespace);
  known = new Set([
    ...[...globals, ...exported].map((symbol) => symbol.name),
    ...Object.getOwnPropertyNames(globalThis),
    // Node names that are not properties of `globalThis`, and `as const`.
    'NodeJS', 'require', 'module', 'exports', '__dirname', '__filename', 'undefined', 'arguments', 'const',
  ]);
  return known;
}

const isRelative = (specifier: string): boolean => /^(\.|~|@\/|@@\/)/.test(specifier);

/** The names an import binds. */
function importedNames(statement: ts.ImportDeclaration): ts.Identifier[] {
  const clause = statement.importClause;
  const bindings = clause?.namedBindings;
  const named = !bindings ? [] : ts.isNamespaceImport(bindings) ? [bindings.name] : bindings.elements.map((element) => element.name);
  return [...(clause?.name ? [clause.name] : []), ...named];
}

/** The identifiers a declaration binds: its name, or the names of its pattern. */
function boundBy(name: ts.Node): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name];
  if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
    return name.elements.flatMap((element) => (ts.isBindingElement(element) ? boundBy(element.name) : []));
  }
  return [];
}

/** The names the statements declare, with the line of their statement. */
function topDeclarations(source: ts.SourceFile, statements: ts.NodeArray<ts.Statement> = source.statements): [string, number][] {
  return statements.flatMap((statement): [string, number][] => {
    if (ts.isModuleDeclaration(statement) && statement.body && ts.isModuleBlock(statement.body)) {
      return topDeclarations(source, statement.body.statements);
    }
    const line = source.getLineAndCharacterOfPosition(statement.getStart(source)).line;
    const names = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.flatMap(({ name }) => boundBy(name))
      : ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isFunctionDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement)
        ? statement.name
          ? [statement.name]
          : []
        : [];
    return names.map((name) => [name.text, line]);
  });
}

/** Whether an identifier declares a name, here or in an inner scope. */
function isBinding(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isTypeParameterDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isModuleDeclaration(parent) ||
      ts.isImportClause(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isNamespaceImport(parent)) &&
    parent.name === node
  );
}

/** Whether an identifier is the name of a property, a member or a label, and not of a value or a type. */
function isMemberName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (ts.isLabeledStatement(parent) || ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) return parent.label === node;
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return parent.propertyName === node;
  return (
    (ts.isPropertyAccessExpression(parent) ||
      ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent) ||
      ts.isNamedTupleMember(parent) ||
      ts.isMetaProperty(parent)) &&
    parent.name === node
  );
}

function identifiers(source: ts.SourceFile): ts.Identifier[] {
  const found: ts.Identifier[] = [];
  const visit = (node: ts.Node): void => {
    // An elision (`[...]`, `{...}`) parses to an identifier with no text: it names nothing.
    if (ts.isIdentifier(node) && node.text !== '') found.push(node);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return found;
}

/** The names the file imports from a relative path. */
function relativeImports(source: ts.SourceFile): Set<string> {
  return new Set(
    source.statements
      .filter(ts.isImportDeclaration)
      .filter((statement) => ts.isStringLiteral(statement.moduleSpecifier) && isRelative(statement.moduleSpecifier.text))
      .flatMap((statement) => importedNames(statement).map((name) => name.text)),
  );
}

/** An include: what its lines `shown` declare, and the names of the file, or imported from a neighbour, they use. */
function includeSample(file: string, content: string, shown: ReadonlySet<number>): Sample {
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.ESNext, true);
  const declared = topDeclarations(source);
  const imported = relativeImports(source);
  const own = new Set(declared.map(([name]) => name));
  const uses = identifiers(source)
    .filter((node) => shown.has(source.getLineAndCharacterOfPosition(node.getStart(source)).line))
    // A parameter or a local of the same name declares it: only an import binding names something of another file.
    .filter((node) => !isMemberName(node) && (imported.has(node.text) || (own.has(node.text) && !isBinding(node))))
    .map((node) => node.text);
  return { origin: file, declares: declared.filter(([, line]) => shown.has(line)).map(([name]) => name), uses, own };
}

/** A fence may be a fragment: an object literal, signatures, or the members of a class. */
function parseFence(fence: string): ts.SourceFile {
  // An object literal at the start of a line is a registration, never a block: beside statements, it must be read as one.
  const code = fence.replace(/^(\{.*\}),?[ \t]*(\/\/.*)?$/gm, '($1); $2').replace(/^\{[ \t]*\n([\s\S]*?)^\},?[ \t]*$/gm, '({\n$1});');
  const forms = [code, `(${code}\n)`, `interface _ {\n${code}\n}`, `class _ {\n${code}\n}`, `const _ = {\n${code}\n}`];
  const parsed = forms.map((form) => {
    const source = ts.createSourceFile('fence.ts', form, ts.ScriptTarget.ESNext, true);
    const errors = (source as ts.SourceFile & { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length;
    return { source, errors };
  });
  return parsed.reduce((best, next) => (next.errors < best.errors ? next : best)).source;
}

function fenceSample(line: number, code: string): Sample {
  const source = parseFence(code);
  const names = identifiers(source);
  const imported = relativeImports(source);
  const local = new Set(names.filter((node) => isBinding(node) && !imported.has(node.text)).map((node) => node.text));
  const uses = names
    .filter((node) => !isMemberName(node))
    .map((node) => node.text)
    .filter((name) => imported.has(name) || (!local.has(name) && !knownNames().has(name)));
  return { origin: `the fence of line ${line}`, declares: topDeclarations(source).map(([name]) => name), uses, own: new Set() };
}

const INCLUDE = /^\s*<<<\s+@\/\.\.\/([\w./-]+\.(?:ts|mts|js|mjs))(?![\w.])(?:#([\w-]+))?/;
const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)/;
const SAMPLE_LANGUAGES = new Set(['ts', 'typescript', 'mts', 'js', 'javascript', 'mjs']);

/** The samples of a page; the includes of one file make one sample. */
function samplesOf(page: string, markdown: string, read: Read): Sample[] {
  const fences: Sample[] = [];
  const shown = new Map<string, { content: string; lines: Set<number> }>();
  const lines = markdown.split('\n');
  for (let at = 0; at < lines.length; at += 1) {
    const text = lines[at] ?? '';
    const [, marks, language = ''] = FENCE.exec(text) ?? [];
    if (marks !== undefined) {
      const start = at;
      const closes = (line: string): boolean => line.trim().startsWith(marks) && [...line.trim()].every((char) => char === marks[0]);
      do at += 1;
      while (at < lines.length && !closes(lines[at] ?? ''));
      if (SAMPLE_LANGUAGES.has(language)) fences.push(fenceSample(start + 1, lines.slice(start + 1, at).join('\n')));
      continue;
    }
    const [, file, region] = INCLUDE.exec(text) ?? [];
    if (file === undefined) continue;
    const content = read(file);
    if (content === undefined) throw new Error(`${page} includes ${file}, which does not exist`);
    const source = content.split('\n').map((line) => line.trim());
    const from = region === undefined ? 0 : source.indexOf(`// #region ${region}`);
    const to = region === undefined ? source.length : source.indexOf(`// #endregion ${region}`);
    if (from < 0 || to < 0) throw new Error(`${file} has no region ${region}`);
    const kept = shown.get(file) ?? { content, lines: new Set<number>() };
    for (let line = from; line < to; line += 1) kept.lines.add(line);
    shown.set(file, kept);
  }
  return [...[...shown].map(([file, { content, lines: kept }]) => includeSample(file, content, kept)), ...fences];
}

/** The pages of the three folders that a page links: a relative link, or `/guide/…`, `/api/…`, `/recipes/…`. */
function linkedPages(page: string, prose: string): string[] {
  return [...prose.matchAll(/\]\(([^)\s#?]+)[^)\s]*\)/g)].flatMap(([, target = '']) => {
    if (/^[a-z]+:/i.test(target)) return [];
    const file = target.startsWith('/') ? `docs${target}` : path.posix.join(path.posix.dirname(page), target);
    const named = file.endsWith('/') ? `${file}index.md` : `${file.replace(/\.(md|html)$/, '')}.md`;
    return FOLDERS.some((folder) => named.startsWith(`${folder}/`)) && named !== page ? [named] : [];
  });
}

/** Whether the text of the page may name a name of a sample of `origin`. */
function saidInText(page: string, origin: string): boolean {
  return Object.keys(NAMED_IN_TEXT).some((key) => (key.endsWith('/') ? page.startsWith(key) : key === page || key === origin));
}

/** The names of the samples of a page that nothing declares for its reader, one line each. */
export function problemsOf(page: string, read: Read = readRepo): string[] {
  const markdown = read(page);
  if (markdown === undefined) throw new Error(`no page ${page}`);
  const prose = proseLines(markdown).map(({ text }) => text).join('\n');
  const samples = samplesOf(page, markdown, read);
  const linked = linkedPages(page, prose).flatMap((other) => {
    const content = read(other);
    return content === undefined ? [] : samplesOf(other, content, read);
  });
  const onPage = new Set(samples.flatMap((sample) => sample.declares));
  const problems = samples.flatMap(({ origin, uses, own }) =>
    uses
      .filter((name) => !onPage.has(name))
      .filter((name) => !linked.some((other) => other.declares.includes(name) && (!own.has(name) || other.origin === origin)))
      .filter((name) => !(saidInText(page, origin) && prose.includes(`\`${name}\``)))
      .map((name) => `${page}: ${name} of ${origin}`),
  );
  return [...new Set(problems)];
}
