import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function read(file: string): string {
  expect(existsSync(path.join(root, file)), `${file} exists`).toBe(true);
  return readFileSync(path.join(root, file), 'utf8');
}
const fixture = (name: string): string => read(`tests/ci/fixtures/compiler-port/${name}`);

interface Mapping {
  readonly rows: Record<string, string>;
  readonly reads?: unknown;
}

/** A read of one member that goes to a different operation than its row, as the base (#320) spelled it. */
interface BaseRead {
  readonly member: string;
  readonly at: string;
  readonly text: string;
  readonly operation: string;
}

function loadMapping(): Mapping {
  return JSON.parse(read('architecture/compiler-port.json')) as Mapping;
}

/**
 * `Owner.member` of every member of `compilerSurface.analyzer` on the base (#320), frozen in a fixture: the mapping keeps one row
 * for each of them, whatever the analyzer reads today.
 */
function surfaceMembers(): string[] {
  const analyzer = JSON.parse(fixture('surface-base.json')) as Record<string, Record<string, number>>;
  return Object.entries(analyzer).flatMap(([owner, members]) => Object.keys(members).map((member) => `${owner}.${member}`));
}

/** The members of one `export type X = 'a' | 'b'` of a port file. */
function unionMembers(file: string, name: string): string[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  source.forEachChild((node) => {
    if (!ts.isTypeAliasDeclaration(node) || node.name.text !== name) return;
    const visit = (child: ts.Node): void => {
      if (ts.isStringLiteral(child)) found.push(child.text);
      child.forEachChild(visit);
    };
    visit(node.type);
  });
  return found;
}

const PORT = 'packages/core/src/compiler';

/** `syntax.x`, `semantics.x`, `view.x`, `binding.x` and `emitFolders.x` for every member of these interfaces of the port. */
function portOperations(): Set<string> {
  const owners: Record<string, string> = { Syntax: 'syntax', Semantics: 'semantics', ProgramView: 'view', CompilerBinding: 'binding', EmitFolders: 'emitFolders' };
  const found = new Set<string>();
  for (const file of ['syntax', 'semantics', 'view', 'binding']) {
    const source = ts.createSourceFile(`${file}.ts`, read(`${PORT}/${file}.ts`), ts.ScriptTarget.Latest, true);
    source.forEachChild((node) => {
      const prefix = ts.isInterfaceDeclaration(node) ? owners[node.name.text] : undefined;
      if (!ts.isInterfaceDeclaration(node) || prefix === undefined) return;
      for (const member of node.members) {
        if (member.name !== undefined && ts.isIdentifier(member.name)) found.add(`${prefix}.${member.name.text}`);
      }
    });
  }
  return found;
}

/** A message per member of the surface that has no row, or whose row names nothing that exists. */
function mappingProblems(surface: readonly string[], mapping: Mapping, operations: ReadonlySet<string>): string[] {
  const roles = new Set(unionMembers(`${PORT}/names.ts`, 'NodeRole'));
  const lists = new Set(unionMembers(`${PORT}/names.ts`, 'NodeListRole'));
  const problems: string[] = [];
  for (const member of surface) {
    const operation = mapping.rows[member];
    if (operation === undefined || operation === '') problems.push(`no row for ${member}`);
    else if (!operations.has(operation)) problems.push(`${member} -> ${operation}: no such operation`);
    else if (operation === 'syntax.childOf' && !roles.has(member.split('.')[1] ?? '')) problems.push(`${member} is not a NodeRole`);
    else if (operation === 'syntax.childrenOf' && !lists.has(member.split('.')[1] ?? '')) problems.push(`${member} is not a NodeListRole`);
  }
  return problems;
}

function assertMapping(surface: readonly string[], mapping: Mapping, operations: ReadonlySet<string>): void {
  const problems = mappingProblems(surface, mapping, operations);
  if (problems.length > 0) throw new Error(problems.join('; '));
}

/** The operations of a port source that take or return a raw number as a kind or a flag, as `Interface.operation`. */
function numericOperations(text: string): string[] {
  const source = ts.createSourceFile('port.ts', text, ts.ScriptTarget.Latest, true);
  const isNumber = (type: ts.TypeNode | undefined): boolean =>
    type !== undefined && (type.kind === ts.SyntaxKind.NumberKeyword || (ts.isUnionTypeNode(type) && type.types.some((member) => isNumber(member))));
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isInterfaceDeclaration(node)) {
      for (const member of node.members) {
        if (!ts.isMethodSignature(member)) continue;
        const operation = `${node.name.text}.${member.name.getText(source)}`;
        const kindOrFlag = /kind|flag/i;
        const badParameter = member.parameters.some((parameter) => kindOrFlag.test(parameter.name.getText(source)) && isNumber(parameter.type));
        if (badParameter || (kindOrFlag.test(member.name.getText(source)) && isNumber(member.type))) found.push(operation);
      }
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

/** Every module a source imports or re-exports or loads, with `import('x')` and `import type` included. */
function specifiersOf(text: string): string[] {
  const source = ts.createSourceFile('file.ts', text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] !== undefined && ts.isStringLiteralLike(node.arguments[0])) {
      found.push(node.arguments[0].text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      found.push(node.argument.literal.text);
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

/** `typescript`, `typescript/...`, and every package whose name starts with `typescript`, the alias `typescript-native` among them. */
const isCompilerSpecifier = (specifier: string): boolean => /^typescript([-/]|$)/.test(specifier);

function sourcesUnder(directory: string): string[] {
  expect(existsSync(path.join(root, directory)), `${directory} exists`).toBe(true);
  return readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return sourcesUnder(relative);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts') ? [relative] : [];
  });
}


interface Hit {
  readonly line: number;
  readonly form: string;
}

const lineOf = (source: ts.SourceFile, node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
const unwrap = (node: ts.Node): ts.Node => (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node) || ts.isAsExpression(node) ? unwrap(node.expression) : node);

const KIND_MEMBERS = new Set(['kind', 'flags', 'operator', 'token']);
const KIND_ENUMS = new Set(['SyntaxKind', 'NodeFlags', 'ModifierFlags']);
const COMBINED_FLAGS = new Set(['getCombinedModifierFlags', 'getCombinedNodeFlags', 'getEffectiveModifierFlags', 'getSyntacticModifierFlags']);
const KIND_OPERATORS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandToken, ts.SyntaxKind.BarToken,
]);

/**
 * The lines of a source that compare a node kind or a node flag with a number or with a member of `SyntaxKind`, `NodeFlags` or
 * `ModifierFlags` (also through an alias of the enum), and the lines that use such a member as a `case`. A local copied from a
 * kind, a token, an operator, a flag or a combined modifier flag counts as that read. `SymbolFlags` and `TypeFlags` members do not count.
 */
function numericKindReads(text: string): Hit[] {
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  const enumNames = new Set(KIND_ENUMS);
  const copies = new Set<string>();
  const declared: ts.VariableDeclaration[] = [];
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) {
      declared.push(node);
      const initializer = node.initializer === undefined ? undefined : unwrap(node.initializer);
      if (ts.isIdentifier(node.name) && initializer !== undefined && ts.isPropertyAccessExpression(initializer) && KIND_ENUMS.has(initializer.name.text)) {
        enumNames.add(node.name.text);
      }
    }
    node.forEachChild(collect);
  };
  collect(source);
  const isEnumObject = (node: ts.Node): boolean => {
    const target = unwrap(node);
    return (ts.isIdentifier(target) && enumNames.has(target.text)) || (ts.isPropertyAccessExpression(target) && KIND_ENUMS.has(target.name.text));
  };
  const isEnumMember = (node: ts.Node): boolean => {
    const target = unwrap(node);
    return ts.isPropertyAccessExpression(target) && isEnumObject(target.expression);
  };
  const isNumber = (node: ts.Node): boolean => {
    const target = unwrap(node);
    return ts.isNumericLiteral(target) || (ts.isPrefixUnaryExpression(target) && ts.isNumericLiteral(target.operand));
  };
  const isKindRead = (node: ts.Node): boolean => {
    const target = unwrap(node);
    if (ts.isPropertyAccessExpression(target)) return KIND_MEMBERS.has(target.name.text);
    if (ts.isIdentifier(target)) return copies.has(target.text);
    if (ts.isCallExpression(target)) {
      const callee = ts.isPropertyAccessExpression(target.expression) ? target.expression.name.text : ts.isIdentifier(target.expression) ? target.expression.text : '';
      return COMBINED_FLAGS.has(callee);
    }
    return false;
  };
  for (let pass = 0; pass < 3; pass += 1) {
    for (const declaration of declared) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined && isKindRead(declaration.initializer)) copies.add(declaration.name.text);
    }
  }
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isBinaryExpression(node) && KIND_OPERATORS.has(node.operatorToken.kind)) {
      const sides = [node.left, node.right];
      const bitwise = node.operatorToken.kind === ts.SyntaxKind.AmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarToken;
      const memberSide = sides.some((side) => isEnumMember(side));
      const numberSide = sides.some((side) => isNumber(side)) && sides.some((side) => isKindRead(side));
      if (memberSide || numberSide || (bitwise && sides.some((side) => isNumber(side)) && sides.some((side) => isKindRead(side)))) {
        hits.push({ line: lineOf(source, node), form: 'compare' });
      }
    }
    if (ts.isCaseClause(node) && (isEnumMember(node.expression) || isNumber(node.expression))) hits.push({ line: lineOf(source, node), form: 'case' });
    node.forEachChild(visit);
  };
  visit(source);
  return hits;
}

/** The module-scope `Syntax` forms: a: initialised from a call, b: typed `Syntax`, c: assigned from a call in a function, d: a `static` field. */
function moduleScopeSyntax(text: string): Hit[] {
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  const callsSyntax = (node: ts.Node | undefined): boolean => {
    if (node === undefined) return false;
    let found = false;
    const visit = (child: ts.Node): void => {
      if (ts.isFunctionLike(child)) return;
      if (ts.isCallExpression(child)) {
        const callee = child.expression;
        if (ts.isIdentifier(callee) && callee.text === 'createSyntax') found = true;
        if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'syntax' && ts.isIdentifier(callee.expression) && callee.expression.text === 'TSContext') found = true;
      }
      child.forEachChild(visit);
    };
    visit(node);
    return found;
  };
  const namesSyntax = (type: ts.TypeNode | undefined): boolean => {
    if (type === undefined) return false;
    let found = false;
    const visit = (child: ts.Node): void => {
      if (ts.isTypeReferenceNode(child) && ts.isIdentifier(child.typeName) && child.typeName.text === 'Syntax') found = true;
      child.forEachChild(visit);
    };
    visit(type);
    return found;
  };
  const holders = new Set<string>();
  const hits: Hit[] = [];
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) holders.add(declaration.name.text);
        if (callsSyntax(declaration.initializer)) hits.push({ line: lineOf(source, declaration), form: 'a' });
        else if (namesSyntax(declaration.type)) hits.push({ line: lineOf(source, declaration), form: 'b' });
      }
    } else if (ts.isClassDeclaration(statement)) {
      for (const member of statement.members) {
        const isStatic = ts.isPropertyDeclaration(member) && (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) !== 0;
        if (ts.isPropertyDeclaration(member) && isStatic && (namesSyntax(member.type) || callsSyntax(member.initializer))) hits.push({ line: lineOf(source, member), form: 'd' });
      }
    }
  }
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      && ts.isIdentifier(node.left)
      && holders.has(node.left.text)
      && callsSyntax(node.right)
    ) {
      hits.push({ line: lineOf(source, node), form: 'c' });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return hits.sort((a, b) => a.line - b.line);
}

/** Every `TSContext.<member>(` call of a source: the line, and the name of the function that holds it (`''` at module scope). */
function contextCalls(text: string, member: string): { readonly line: number; readonly inside: string }[] {
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  const found: { line: number; inside: string }[] = [];
  const visit = (node: ts.Node, inside: string): void => {
    let name = inside;
    if (ts.isFunctionLike(node) && !ts.isTypeNode(node)) {
      const own = (node as { name?: ts.Node }).name;
      name = own !== undefined ? own.getText(source) : ts.isConstructorDeclaration(node) ? 'constructor' : inside || '<anonymous>';
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === member && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'TSContext') {
      found.push({ line: lineOf(source, node), inside: name });
    }
    node.forEachChild((child) => visit(child, name));
  };
  visit(source, '');
  return found;
}

const syntaxCalls = (text: string): { readonly line: number; readonly inside: string }[] => contextCalls(text, 'syntax');

/** `x.flags & y`, also through a local copied from `flags` and through `objectFlags`: a flag tested as a number. */
function flagMasks(text: string): Hit[] {
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  const isFlags = (node: ts.Node, copies: ReadonlySet<string>): boolean => {
    const target = unwrap(node);
    if (ts.isPropertyAccessExpression(target)) return target.name.text === 'flags' || target.name.text === 'objectFlags';
    return ts.isIdentifier(target) && copies.has(target.text);
  };
  const copies = new Set<string>();
  const declared: ts.VariableDeclaration[] = [];
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) declared.push(node);
    node.forEachChild(collect);
  };
  collect(source);
  for (let pass = 0; pass < 3; pass += 1) {
    for (const declaration of declared) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined && isFlags(declaration.initializer, copies)) copies.add(declaration.name.text);
    }
  }
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandToken && (isFlags(node.left, copies) || isFlags(node.right, copies))) {
      hits.push({ line: lineOf(source, node), form: 'mask' });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return hits;
}

const COLLECTIONS = new Set(['Map', 'WeakMap', 'Set', 'WeakSet', 'ReadonlyMap', 'ReadonlySet']);
const COMPILER_NAMES = new Set(['TypeChecker', 'Program', 'Symbol', 'Type', 'Signature']);

/** A first type argument that names a compiler object: `ts.X`, a `Compiler*` alias, or one of the five bare names. */
function namesCompilerObject(node: ts.TypeNode | undefined): boolean {
  if (node === undefined || !ts.isTypeReferenceNode(node)) return false;
  const name = node.typeName;
  if (ts.isQualifiedName(name)) return ts.isIdentifier(name.left) && name.left.text === 'ts';
  return /^Compiler[A-Z]/.test(name.text) || COMPILER_NAMES.has(name.text);
}

/** The collections of a source (`new Map<K, V>()` and `Map<K, V>` as a type) whose key is a compiler object. */
function compilerKeyedCollections(text: string): Hit[] {
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && COLLECTIONS.has(node.expression.text) && namesCompilerObject(node.typeArguments?.[0])) {
      hits.push({ line: lineOf(source, node), form: 'new' });
    } else if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && COLLECTIONS.has(node.typeName.text) && namesCompilerObject(node.typeArguments?.[0])) {
      hits.push({ line: lineOf(source, node), form: 'type' });
    }
    node.forEachChild(visit);
  };
  visit(source);
  return hits.sort((a, b) => a.line - b.line);
}

/** The lines of a fixture that end in `// hit` or `// hit <form>`. */
function markedLines(text: string): Hit[] {
  return text.split('\n').flatMap((line, index) => {
    const marker = /\/\/ hit(?: (\w+))?$/.exec(line);
    return marker === null ? [] : [{ line: index + 1, form: marker[1] ?? '' }];
  });
}

const ANALYZER = 'packages/core/src/analyzer';

/** The files of the analyzer that may call `TSContext.syntax()`: none. Every function takes its `Syntax` as a parameter. */
const SYNTAX_ENTRIES: readonly string[] = [];
const MAX_SYNTAX_CALLS = 0;

/** The files of the analyzer that may call `TSContext.view()` (a program) or `TSContext.semantics()` (a checker): none. */
const VIEW_ENTRIES: readonly string[] = [];
const SEMANTICS_ENTRIES: readonly string[] = [];
const MAX_CONTEXT_CALLS = 0;

/** True when a source imports or re-exports `TSContext.ts`, or names `TSContext` in code. A comment does not count. */
function namesContext(text: string): boolean {
  if (specifiersOf(text).some((specifier) => /(^|\/)TSContext(\.[cm]?js|\.ts)?$|\/context$/.test(specifier))) return true;
  const source = ts.createSourceFile('analyzer.ts', text, ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === 'TSContext') found = true;
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

describe('compiler port', () => {
  it('every member has a row', () => {
    const surface = surfaceMembers();
    const mapping = loadMapping();
    expect(surface.length).toBeGreaterThan(90);
    expect(mappingProblems(surface, mapping, portOperations())).toEqual([]);
    // The reads of the base are frozen with the text of their line: the analyzer no longer holds them. Both reads of
    // `getSymbolsInScope` go to `scopeSymbols`.
    expect(mapping.reads, 'the reads moved to fixtures/compiler-port/reads-base.json').toBeUndefined();
    const reads = JSON.parse(fixture('reads-base.json')) as BaseRead[];
    expect(reads.map((entry) => `${entry.member} ${entry.at}`)).toEqual([
      'TypeChecker.getSymbolsInScope packages/core/src/analyzer/reservedNames.ts:37',
      'TypeChecker.getSymbolsInScope packages/core/src/analyzer/parsers/InjectionParser.ts:751',
      'Program.isSourceFileDefaultLibrary packages/core/src/analyzer/parsers/InjectionParser.ts:752',
    ]);
    expect(reads.filter((entry) => entry.member === 'TypeChecker.getSymbolsInScope').map((entry) => entry.operation)).toEqual(['semantics.scopeSymbols', 'semantics.scopeSymbols']);
    expect(mapping.rows['TypeChecker.getSymbolsInScope']).toBe('semantics.scopeSymbols');
    expect(mapping.rows['Program.isSourceFileDefaultLibrary']).toBe('semantics.isDefaultLibSymbol');
    for (const entry of reads) {
      expect(entry.text, `${entry.member} read at ${entry.at}`).toContain(entry.member.split('.')[1] ?? '');
      expect(portOperations().has(entry.operation), entry.operation).toBe(true);
    }
  });

  it('the port record holds no deferred row', () => {
    const record = JSON.parse(read('architecture/compiler-port.json')) as Record<string, string | Record<string, string>>;
    const texts = Object.values(record).flatMap((value) => (typeof value === 'string' ? [value] : Object.values(value)));
    // The note and the rows are there to be read.
    expect(texts.length).toBeGreaterThan(200);
    expect(texts.filter((text) => text.includes('deferred'))).toEqual([]);
    expect(mappingProblems(['ts.sys'], { rows: { 'ts.sys': 'deferred:#324' } }, portOperations())).toEqual(['ts.sys -> deferred:#324: no such operation']);
    // The reads of the project configuration and of the module resolution name a member of the view, of the binding or of the folders.
    const rows = loadMapping().rows;
    const members = [
      'CompilerOptions.declarationDir', 'CompilerOptions.outDir', 'CompilerOptions.rootDir',
      'DiagnosticCategory.Error', 'DiagnosticCategory.Message', 'DiagnosticCategory.Warning',
      'Program.getModeForUsageLocation', 'ResolvedModuleWithFailedLookupLocations.resolvedModule', 'ScriptKind.TS',
      'ScriptReferenceHost.getCompilerOptions', 'ScriptReferenceHost.getSourceFile', 'ScriptTarget.Latest',
      'ts.DiagnosticCategory', 'ts.ScriptKind', 'ts.ScriptTarget', 'ts.createSourceFile', 'ts.resolveModuleName', 'ts.sys',
    ];
    const operations = portOperations();
    expect(members.filter((member) => !operations.has(rows[member] ?? '') || !/^(view|binding|emitFolders)\./.test(rows[member] ?? ''))).toEqual([]);
  });

  it('a removed row is named', () => {
    const surface = surfaceMembers();
    const mapping = loadMapping();
    const operations = portOperations();
    expect(() => assertMapping(surface, mapping, operations)).not.toThrow();
    for (const removed of ['TypeChecker.typeToString', 'Symbol.getName', 'SymbolFlags.Alias']) {
      const { [removed]: _gone, ...rows } = mapping.rows;
      expect(() => assertMapping(surface, { ...mapping, rows }, operations)).toThrow(`no row for ${removed}`);
    }
    expect(() => assertMapping(surface, { ...mapping, rows: { ...mapping.rows, 'TypeChecker.typeToString': 'semantics.nothing' } }, operations)).toThrow('TypeChecker.typeToString -> semantics.nothing');
  });

  it('a numeric kind is rejected', () => {
    // The check runs on the real port files, and on a negative fixture that a `kind: number` operation must fail.
    expect(sourcesUnder(PORT).length).toBeGreaterThan(5);
    const real = sourcesUnder(PORT).flatMap((file) => numericOperations(read(file)));
    expect(real).toEqual([]);
    expect(numericOperations(fixture('numeric-kind.ts.txt'))).toEqual(['Syntax.kindOf', 'Syntax.is', 'Semantics.typeIs', 'Semantics.symbolFlags']);
    expect(numericOperations(fixture('clean.ts.txt'))).toEqual([]);
    // `kindOf` of the port answers a string: the union is closed, no `number` in it.
    expect(unionMembers(`${PORT}/names.ts`, 'SyntaxKindName')).toContain('EndOfFileToken');
  });

  it('the analyzer compares no node kind or flag with a number', () => {
    const files = sourcesUnder(ANALYZER);
    expect(files.length).toBeGreaterThan(30);
    // One fixture line per form, and a clean one: a symbol flag, a port kind name, a position.
    const negative = fixture('numeric-kind-reads.ts.txt');
    expect(numericKindReads(negative).map((hit) => hit.line)).toEqual(markedLines(negative).map((hit) => hit.line));
    expect(markedLines(negative).length).toBeGreaterThanOrEqual(17);
    expect(numericKindReads('const t = node.kind === 80;').map((hit) => hit.line)).toEqual([1]);
    expect(numericKindReads(fixture('clean.ts.txt'))).toEqual([]);
    const reads = files.flatMap((file) => numericKindReads(read(file)).map((hit) => `${file}:${hit.line}`));
    expect(reads).toEqual([]);
  });

  it('the analyzer tests no flag as a number', () => {
    const files = sourcesUnder(ANALYZER);
    expect(files.length).toBeGreaterThan(30);
    // One fixture line per form, and a clean one: a fact, a comparison, a mask that holds no flag.
    const negative = fixture('flags-mask.ts.txt');
    expect(flagMasks(negative).map((hit) => hit.line)).toEqual(markedLines(negative).map((hit) => hit.line));
    expect(markedLines(negative).length).toBeGreaterThanOrEqual(6);
    expect(flagMasks('const ok = type.flags & 1;').map((hit) => hit.line)).toEqual([1]);
    expect(flagMasks(fixture('clean.ts.txt'))).toEqual([]);
    const masks = files.flatMap((file) => flagMasks(read(file)).map((hit) => `${file}:${hit.line}`));
    expect(masks).toEqual([]);
  });

  it('the analyzer keys no map by a compiler object', () => {
    const files = sourcesUnder(ANALYZER);
    // One fixture line per form (`new`, alias, annotation, bare name, WeakSet); a value of a compiler type or a port handle passes.
    const negative = fixture('compiler-keyed-maps.ts.txt');
    expect(compilerKeyedCollections(negative).map((hit) => hit.line)).toEqual(markedLines(negative).map((hit) => hit.line));
    expect(new Set(markedLines(negative).map((hit) => hit.form))).toEqual(new Set(['new', 'alias', 'annotation', 'bare', 'weakset']));
    expect(compilerKeyedCollections(fixture('clean.ts.txt'))).toEqual([]);
    const keyed = files.flatMap((file) => compilerKeyedCollections(read(file)).map((hit) => `${file}:${hit.line}`));
    expect(keyed).toEqual([]);
    // The two caches that outlive one call: disposal keys by the `Semantics` that read them, snapshots by the view.
    expect(read(`${ANALYZER}/parsers/disposableDetection.ts`)).toMatch(/new WeakMap<Semantics, /);
    expect(read(`${ANALYZER}/snapshot.ts`)).toMatch(/new WeakMap<ProgramView, Map<string, ProjectSnapshot>>\(\)/);
  });

  it('the analyzer builds its view at entries only', () => {
    const files = sourcesUnder(ANALYZER);
    const negative = fixture('view-calls.ts.txt');
    expect(contextCalls(negative, 'view').map((call) => call.inside)).toEqual(['', 'constructor']);
    expect(contextCalls(negative, 'semantics').map((call) => call.inside)).toEqual(['entry']);
    // `TSContext` gives both, beside `syntax()`: the view of a program and the semantics of a checker, each kept by its key.
    const context = read('packages/core/src/TSContext.ts');
    expect(context).toMatch(/static view\(/);
    expect(context).toMatch(/static semantics\(/);
    const calls = (member: string) => files.flatMap((file) => contextCalls(read(file), member).map((call) => ({ file: file.slice(ANALYZER.length + 1), ...call })));
    const views = calls('view');
    const semantics = calls('semantics');
    expect(views.filter((call) => call.inside === '')).toEqual([]);
    expect(semantics.filter((call) => call.inside === '')).toEqual([]);
    expect(views.filter((call) => !VIEW_ENTRIES.includes(call.file))).toEqual([]);
    expect(semantics.filter((call) => !SEMANTICS_ENTRIES.includes(call.file))).toEqual([]);
    expect([...new Set(views.map((call) => call.file))].sort()).toEqual([...VIEW_ENTRIES].sort());
    expect([...new Set(semantics.map((call) => call.file))].sort()).toEqual([...SEMANTICS_ENTRIES].sort());
    expect(views.length + semantics.length).toBeLessThanOrEqual(MAX_CONTEXT_CALLS);
  });

  it('the analyzer holds no Syntax at module scope', () => {
    const files = sourcesUnder(ANALYZER);
    // One negative fixture line per form (a, b, c, d); a call in a function, kept in a local or a field, passes.
    const negative = fixture('module-scope-syntax.ts.txt');
    expect(moduleScopeSyntax(negative)).toEqual(markedLines(negative));
    expect(new Set(markedLines(negative).map((hit) => hit.form))).toEqual(new Set(['a', 'b', 'c', 'd']));
    expect(moduleScopeSyntax(fixture('local-syntax.ts.txt'))).toEqual([]);
    const held = files.flatMap((file) => moduleScopeSyntax(read(file)).map((hit) => `${file}:${hit.line} (${hit.form})`));
    expect(held).toEqual([]);

    expect(syntaxCalls(fixture('module-scope-syntax.ts.txt')).filter((call) => call.inside === '').length).toBeGreaterThan(0);
    expect(syntaxCalls(fixture('local-syntax.ts.txt')).map((call) => call.inside)).toEqual(['entry', 'constructor']);
    // No file of the analyzer calls `TSContext.syntax()`.
    const calls = files.flatMap((file) => syntaxCalls(read(file)).map((call) => ({ file: file.slice(ANALYZER.length + 1), ...call })));
    expect(calls).toEqual([]);
    expect(calls.filter((call) => !SYNTAX_ENTRIES.includes(call.file))).toEqual([]);
    expect(calls.length).toBeLessThanOrEqual(MAX_SYNTAX_CALLS);
  });

  it('analyzer free of context', () => {
    // The reader sees an import, a re-export and a use; a comment passes.
    expect(namesContext("import { TSContext as C } from '../TSContext';")).toBe(true);
    expect(namesContext("export { installedCompiler } from '../../TSContext';")).toBe(true);
    expect(namesContext('const k = TSContext.ts;')).toBe(true);
    expect(namesContext('/** `TSContext.ts.createProgram` */\nconst k = 1; // TSContext')).toBe(false);
    const files = sourcesUnder(ANALYZER);
    expect(files).toContain(`${ANALYZER}/index.ts`);
    expect(files.filter((file) => namesContext(read(file)))).toEqual([]);
  });

  it('compiler imports no typescript', () => {
    // The folder exists and holds files: a scan of a missing folder would pass on the base and prove nothing.
    const files = sourcesUnder(PORT);
    expect(files.length).toBeGreaterThan(5);
    expect(files.every((file) => read(file).length > 0)).toBe(true);
    const imports = files.flatMap((file) => specifiersOf(read(file)).filter(isCompilerSpecifier).map((specifier) => `${file} imports ${specifier}`));
    expect(imports).toEqual([]);
    // Negative fixtures: the check flags the alias `typescript-native` and `typescript`. The repository helper `isTypescriptSpecifier`
    // (scripts/ci/lib/architecture.mjs) matches `typescript` and `typescript/...` only, so it is not enough for the alias.
    expect(specifiersOf(fixture('native-import.ts.txt')).filter(isCompilerSpecifier)).toEqual(['typescript-native/sync']);
    expect(specifiersOf(fixture('classic-import.ts.txt')).filter(isCompilerSpecifier)).toEqual(['typescript']);
    expect(specifiersOf(fixture('clean.ts.txt')).filter(isCompilerSpecifier)).toEqual([]);
  });

  it('no core import of native', () => {
    const files = sourcesUnder('packages/core/src');
    expect(files.some((file) => file.startsWith(`${PORT}/`))).toBe(true);
    expect(files.some((file) => file.startsWith('packages/core/src/bindings/typescript-native/'))).toBe(true);
    const native = files.flatMap((file) =>
      specifiersOf(read(file))
        .filter((specifier) => specifier.startsWith('typescript-native') || /^typescript\/(sync|async|ast|unstable|fs|path|proto|wasm)/.test(specifier))
        .map((specifier) => `${file} imports ${specifier}`),
    );
    expect(native).toEqual([]);
    expect(specifiersOf(fixture('native-import.ts.txt'))).toContain('typescript-native/sync');
    // A binding takes the compiler module as its argument.
    for (const [file, name] of [['classic', 'createClassicBinding'], ['native', 'createNativeBinding']] as const) {
      const text = read(`packages/core/src/bindings/typescript-${file}/index.ts`);
      const source = ts.createSourceFile('index.ts', text, ts.ScriptTarget.Latest, true);
      const factory = source.statements.find((node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === name);
      expect(factory?.parameters.length, name).toBe(1);
    }
  });

  it('native alias pinned, prototype gone', () => {
    const manifest = JSON.parse(read('packages/core/package.json')) as { devDependencies: Record<string, string> };
    expect(manifest.devDependencies['typescript-native']).toBe('npm:typescript@7.1.2');
    expect(read('pnpm-lock.yaml')).toMatch(/typescript-native:\n\s+specifier: npm:typescript@7\.1\.2\n\s+version: typescript@7\.1\.2/);
    const dist = read('scripts/ci/consumer-dist.mjs');
    for (const gone of ['proveTypeScript7Prototype', 'recordedAbsentCalls', 'typescript/unstable']) expect(dist.includes(gone), gone).toBe(false);
    // The proof that a user on TypeScript 7 is refused stays, and so does the 7.0.2 step.
    expect(dist.includes('proveNoBundlerTypeScript7')).toBe(true);
    expect(dist.includes('`prototype ${version}`')).toBe(false);
    expect(read('.github/workflows/ci.yml').includes('node scripts/ci/consumer-dist.mjs --typescript 7.0.2')).toBe(true);
    // The report keeps the line the statement test reads, and no longer says the prototype runs in CI.
    const report = read('contributing/release/typescript-7.md');
    expect(report).toMatch(/^Calls absent by name on 7\.0\.2: /m);
    expect(report.includes('The prototype on 7.0.2 runs in CI')).toBe(false);
    expect(report.includes('packages/core/tests/compiler')).toBe(true);
  });
});
