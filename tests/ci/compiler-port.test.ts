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
  readonly reads: Record<string, readonly { readonly at: string; readonly operation: string }[]>;
}

function loadMapping(): Mapping {
  return JSON.parse(read('architecture/compiler-port.json')) as Mapping;
}

/** `Owner.member` of every member of `compilerSurface.analyzer` in the stored baseline. */
function surfaceMembers(): string[] {
  const baseline = JSON.parse(read('architecture/baseline.json')) as { compilerSurface: { analyzer: Record<string, Record<string, number>> } };
  return Object.entries(baseline.compilerSurface.analyzer).flatMap(([owner, members]) => Object.keys(members).map((member) => `${owner}.${member}`));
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

/** `syntax.x`, `semantics.x` and `view.x` for every member of the three interfaces of the port. */
function portOperations(): Set<string> {
  const owners: Record<string, string> = { Syntax: 'syntax', Semantics: 'semantics', ProgramView: 'view' };
  const found = new Set<string>();
  for (const file of ['syntax', 'semantics', 'view']) {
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
    else if (!operations.has(operation) && !/^deferred:#\d+$/.test(operation)) problems.push(`${member} -> ${operation}: no such operation`);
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

describe('compiler port', () => {
  it('every member has a row', () => {
    const surface = surfaceMembers();
    const mapping = loadMapping();
    expect(surface.length).toBeGreaterThan(200);
    expect(mappingProblems(surface, mapping, portOperations())).toEqual([]);
    // The two reads of `getSymbolsInScope` go to two operations: the lib `Symbol` read is `isDefaultLibSymbol`, not `namesInScope`.
    const reads = mapping.reads['TypeChecker.getSymbolsInScope'] ?? [];
    const byFile = Object.fromEntries(reads.map((read) => [read.at, read.operation]));
    expect(byFile['packages/core/src/analyzer/parsers/InjectionParser.ts:734']).toBe('semantics.isDefaultLibSymbol');
    expect(byFile['packages/core/src/generator/reservedNames.ts:22']).toBe('semantics.namesInScope');
    expect(mapping.rows['TypeChecker.getSymbolsInScope']).toBe('semantics.namesInScope');
    for (const [member, list] of Object.entries(mapping.reads)) {
      for (const entry of list) {
        const [file, line] = entry.at.split(':');
        expect(read(file ?? '').split('\n')[Number(line) - 1], `${member} read at ${entry.at}`).toContain(member.split('.')[1] ?? '');
        expect(portOperations().has(entry.operation), entry.operation).toBe(true);
      }
    }
  });

  it('a removed row is named', () => {
    const surface = surfaceMembers();
    const mapping = loadMapping();
    const operations = portOperations();
    expect(() => assertMapping(surface, mapping, operations)).not.toThrow();
    for (const removed of ['TypeChecker.typeToString', 'Symbol.getName', 'ts.isCallExpression']) {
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
