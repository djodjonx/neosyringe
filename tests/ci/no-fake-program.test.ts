import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = (name: string): string => {
  const file = path.join(root, 'tests/ci/fixtures/no-fake-program', name);
  expect(existsSync(file), `${name} exists`).toBe(true);
  return readFileSync(file, 'utf8');
};

/** Every `.ts` file under `dir`, without dependencies and build output. */
function sourcesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) found.push(...sourcesUnder(file));
    else if (name.endsWith('.ts')) found.push(file);
  }
  return found;
}

const packages = readdirSync(path.join(root, 'packages')).filter((name) => existsSync(path.join(root, 'packages', name, 'package.json')));
const srcFiles = packages.flatMap((name) => sourcesUnder(path.join(root, 'packages', name, 'src')));
const testFiles = ['unplugin', 'lsp'].flatMap((name) => sourcesUnder(path.join(root, 'packages', name, 'tests')));

function parse(text: string): ts.SourceFile {
  return ts.createSourceFile('scan.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}
const lineOf = (source: ts.SourceFile, node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

const GUARDED_MEMBERS = new Set(['getSymbolAtLocation', 'getSourceFile', 'symbolAt']);

/** The lines that test a member of a program, a checker or semantics for existence: `typeof x.getSymbolAtLocation`. */
function guardsIn(text: string): number[] {
  const source = parse(text);
  const found: number[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeOfExpression(node) && ts.isPropertyAccessExpression(node.expression) && GUARDED_MEMBERS.has(node.expression.name.text)) {
      found.push(lineOf(source, node));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

type FakeRule = 'cast' | 'partial' | 'expect-error' | 'get-program-literal' | 'program-literal';

const FAKED_TYPES = new Set(['Program', 'TypeChecker', 'LanguageService']);
const isTsType = (type: ts.TypeNode): type is ts.TypeReferenceNode =>
  ts.isTypeReferenceNode(type) && ts.isQualifiedName(type.typeName) && type.typeName.left.getText() === 'ts' && FAKED_TYPES.has(type.typeName.right.text);

const memberName = (member: ts.ObjectLiteralElementLike): string | undefined =>
  member.name !== undefined && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)) ? member.name.text : undefined;

/** The object literal a function returns, if its body is one (`() => ({...})` or `{ return {...}; }`). */
function returnedLiteral(fn: ts.Node): ts.ObjectLiteralExpression | undefined {
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn) && !ts.isMethodDeclaration(fn)) return undefined;
  let body: ts.Node | undefined = fn.body;
  while (body !== undefined && ts.isParenthesizedExpression(body)) body = body.expression;
  if (body !== undefined && ts.isObjectLiteralExpression(body)) return body;
  if (body === undefined || !ts.isBlock(body)) return undefined;
  for (const statement of body.statements) {
    if (!ts.isReturnStatement(statement) || statement.expression === undefined) continue;
    let value: ts.Expression = statement.expression;
    while (ts.isParenthesizedExpression(value)) value = value.expression;
    if (ts.isObjectLiteralExpression(value)) return value;
  }
  return undefined;
}

/** Where a test stands a hand-made object in for a program, a checker or a language service. */
function fakesIn(text: string): Array<{ rule: FakeRule; line: number }> {
  const source = parse(text);
  const found: Array<{ rule: FakeRule; line: number }> = [];
  const add = (rule: FakeRule, node: ts.Node): void => {
    found.push({ rule, line: lineOf(source, node) });
  };
  const visit = (node: ts.Node): void => {
    // `x as unknown as ts.Program`
    if (ts.isAsExpression(node) && isTsType(node.type) && ts.isAsExpression(node.expression)) {
      const via = node.expression.type;
      if (via.kind === ts.SyntaxKind.UnknownKeyword) add('cast', node);
    }
    // `Partial<ts.TypeChecker>`
    if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && node.typeName.text === 'Partial') {
      const [argument] = node.typeArguments ?? [];
      if (argument !== undefined && ts.isTypeReferenceNode(argument) && isTsType(argument) && argument.typeName.getText() === 'ts.TypeChecker') add('partial', node);
    }
    // A literal returned by `getProgram`
    if ((ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) && memberName(node) === 'getProgram') {
      const fn = ts.isPropertyAssignment(node) ? node.initializer : node;
      if (returnedLiteral(fn) !== undefined) add('get-program-literal', node);
    }
    // A literal that has a `getTypeChecker` of its own: a program made by hand
    if (ts.isObjectLiteralExpression(node) && node.properties.some((member) => memberName(member) === 'getTypeChecker')) add('program-literal', node);
    ts.forEachChild(node, visit);
  };
  visit(source);

  // `// @ts-expect-error` on the line before `createProgram).mockReturnValue`, or inside its arguments
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (!line.includes('@ts-expect-error')) return;
    const next = lines.slice(index + 1, index + 3).join('\n');
    const before = lines.slice(Math.max(0, index - 1), index + 1).join('\n');
    if (/createProgram\)\.mockReturnValue/.test(next) || /createProgram\)\.mockReturnValue\($/.test(before.split('\n')[0] ?? '')) {
      found.push({ rule: 'expect-error', line: index + 1 });
    }
  });
  return found.sort((a, b) => a.line - b.line);
}

const rulesOf = (text: string): FakeRule[] => fakesIn(text).map((entry) => entry.rule).sort();

describe('no fake program, checker or semantics', () => {
  it('no method-existence guard on the program, checker or semantics in packages/*/src', () => {
    expect(srcFiles.length, 'the scan reads the sources').toBeGreaterThan(50);
    const found = srcFiles.flatMap((file) => guardsIn(readFileSync(file, 'utf8')).map((line) => `${path.relative(root, file)}:${line}`));
    expect(found).toEqual([]);
  });

  it('no program or checker fake in the unplugin and lsp tests', () => {
    expect(testFiles.length, 'the scan reads the tests').toBeGreaterThan(10);
    const found = testFiles.flatMap((file) =>
      fakesIn(readFileSync(file, 'utf8')).map((entry) => `${path.relative(root, file)}:${entry.line} ${entry.rule}`),
    );
    expect(found).toEqual([]);
  });

  it('the guard scan fails on a re-added guard and the cast scan on a re-added cast', () => {
    // Guards: one of each member, in a ternary, an if and a second ternary.
    expect(guardsIn(fixture('guard-readded.ts.txt'))).toEqual([5, 7, 8]);
    expect(guardsIn(fixture('guard-clean.ts.txt'))).toEqual([]);
    expect(guardsIn('')).toEqual([]);

    // Casts: each shape is found, twice or more in one file, and a clean file and an empty one pass.
    expect(rulesOf(fixture('cast-unknown.ts.txt'))).toEqual(['cast', 'cast', 'cast']);
    expect(rulesOf(fixture('cast-partial.ts.txt'))).toEqual(['partial', 'partial']);
    expect(rulesOf(fixture('cast-expect-error.ts.txt'))).toEqual(['expect-error', 'expect-error']);
    expect(rulesOf(fixture('cast-get-program.ts.txt'))).toEqual(['get-program-literal', 'get-program-literal', 'get-program-literal', 'program-literal']);
    expect(rulesOf(fixture('cast-program-literal.ts.txt'))).toEqual(['program-literal', 'program-literal']);
    expect(rulesOf(fixture('cast-clean.ts.txt'))).toEqual([]);
    expect(rulesOf('')).toEqual([]);
  });
});
