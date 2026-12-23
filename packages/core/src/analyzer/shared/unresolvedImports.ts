import type { NodeRef, ProgramView, Semantics, SymbolRef, Syntax } from '../../compiler';
import { declarationNodes, type ConfigGraph, type LocatedError, type ts } from './plainFacts';
import { relativeToRoot } from './projectRelative';
import { child, children, parent } from './syntaxReads';

/**
 * In a project whose runtime resolves the imports (Deno), a registration that names an import the runtime refuses is an error:
 * the class, the provider, or what its constructor takes. An import no registration names is left alone.
 */

const MAX_HOPS = 32;

/** What is read for the whole of one file. */
interface Read {
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  readonly importFailure: (fileName: string, specifier: string) => string | undefined;
  readonly root: string;
}

/** One registration, or one other property of a configuration: the errors of its own text are replaced by these. */
interface Unit {
  readonly node: ts.Node;
  readonly found: LocatedError[];
}

/** The `import` or `export ... from` a declaration belongs to. */
function moduleSpecifierOf(syntax: Syntax, declaration: ts.Node): ts.Node | undefined {
  for (let node: ts.Node | undefined = declaration; node !== undefined; node = parent<ts.Node>(syntax, node)) {
    if (syntax.is(node, 'ImportDeclaration') || syntax.is(node, 'ExportDeclaration')) return child<ts.Node>(syntax, node, 'moduleSpecifier');
  }
  return undefined;
}

function errorAt(read: Read, specifier: ts.Node, reason: string): LocatedError {
  const sourceFile = read.syntax.sourceFileOf(specifier);
  const { line, character } = read.syntax.positionOf(sourceFile, read.syntax.spanOf(specifier).start);
  const file = relativeToRoot(read.root, read.syntax.fileNameOf(sourceFile)).replace(/\\/g, '/');
  const text = read.syntax.literalTextOf(specifier) ?? '';
  return {
    type: 'unsupported',
    code: 'NEO_TOKEN_UNSUPPORTED',
    message: `NEO_TOKEN_UNSUPPORTED: unresolved-import "${text}" at ${file}:${line + 1}:${character + 1}. ${reason}`,
    node: specifier,
    sourceFile,
    context: { reason: 'unresolved-import' },
  };
}

/** The error of a specifier that names no module, when the runtime says why. */
function failureAt(read: Read, specifier: ts.Node): LocatedError | undefined {
  if (read.semantics.symbolAt(specifier) !== undefined) return undefined;
  const fileName = read.syntax.fileNameOf(read.syntax.sourceFileOf(specifier));
  const reason = read.importFailure(fileName, read.syntax.literalTextOf(specifier) ?? '');
  return reason === undefined ? undefined : errorAt(read, specifier, reason);
}

/** The refused imports behind the `export * from` of a module: a name it does not have may come from one of them. */
function starFailures(read: Read, specifier: ts.Node, seen: Set<SymbolRef>): LocatedError[] {
  const module = read.semantics.symbolAt(specifier);
  if (module === undefined || seen.has(module)) return [];
  seen.add(module);
  return declarationNodes(read.semantics, module)
    .flatMap((file) => children<ts.Node>(read.syntax, file, 'statements'))
    .filter((statement) => read.syntax.is(statement, 'ExportDeclaration') && child(read.syntax, statement, 'exportClause') === undefined)
    .flatMap((statement) => {
      const from = child<ts.Node>(read.syntax, statement, 'moduleSpecifier');
      if (from === undefined) return [];
      const refused = failureAt(read, from);
      return refused === undefined ? starFailures(read, from, seen) : [refused];
    });
}

/** Follows an imported name to what it stands for, and reports the first refused import on the way. */
function importsOf(read: Read, symbol: SymbolRef): LocatedError[] {
  let current = symbol;
  for (let hop = 0; hop < MAX_HOPS && read.semantics.symbolIs(current, 'alias'); hop += 1) {
    const specifiers = declarationNodes(read.semantics, current)
      .map((declaration) => moduleSpecifierOf(read.syntax, declaration))
      .filter((specifier): specifier is ts.Node => specifier !== undefined);
    const refused = specifiers.map((specifier) => failureAt(read, specifier)).filter((error) => error !== undefined);
    if (refused.length > 0) return refused;
    const next = read.semantics.immediateAliasOf(current);
    if (next === undefined || next === current || read.semantics.declarationsOf(next).length === 0) {
      return specifiers.flatMap((specifier) => starFailures(read, specifier, new Set()));
    }
    current = next;
  }
  return [];
}

/** The symbol an imported name stands for, through every alias. */
function targetOf(read: Read, symbol: SymbolRef): SymbolRef {
  return read.semantics.symbolIs(symbol, 'alias') ? read.semantics.aliasedSymbol(symbol) : symbol;
}

function walk(read: Read, node: NodeRef, unit: Unit): void {
  if (read.syntax.is(node, 'Identifier')) {
    const symbol = read.semantics.symbolAt(node);
    if (symbol !== undefined) unit.found.push(...importsOf(read, symbol));
  }
  // The port hands out the nodes of the compiler that gave `node`.
  read.syntax.forEachChild(node, (next) => walk(read, next, unit));
}

/** What the constructors and the base classes of a class name: what the registration injects. */
function walkClass(read: Read, symbol: SymbolRef, unit: Unit, seen: Set<SymbolRef>): void {
  if (seen.has(symbol)) return;
  seen.add(symbol);
  for (const declaration of declarationNodes(read.semantics, symbol)) {
    if (!read.syntax.is(declaration, 'ClassDeclaration')) continue;
    for (const member of children<ts.Node>(read.syntax, declaration, 'members')) {
      if (!read.syntax.is(member, 'Constructor')) continue;
      for (const parameter of children<ts.Node>(read.syntax, member, 'parameters')) {
        const type = child<ts.Node>(read.syntax, parameter, 'type');
        if (type !== undefined) walk(read, type, unit);
      }
    }
    for (const clause of children<ts.Node>(read.syntax, declaration, 'heritageClauses')) {
      if (read.syntax.tokenOf(clause) !== 'ExtendsKeyword') continue;
      for (const base of children<ts.Node>(read.syntax, clause, 'types')) walkBase(read, base, unit, seen);
    }
  }
}

function walkBase(read: Read, base: ts.Node, unit: Unit, seen: Set<SymbolRef>): void {
  walk(read, base, unit);
  const name = child<ts.Node>(read.syntax, base, 'expression');
  const symbol = name === undefined ? undefined : read.semantics.symbolAt(name);
  if (symbol !== undefined) walkClass(read, targetOf(read, symbol), unit, seen);
}

/** The class a registration constructs: its provider, else its token; none when a value, a factory or an alias gives it. */
function walkRegistration(read: Read, registration: ts.Node, unit: Unit): void {
  const values = new Map<string, ts.Node>();
  for (const property of children<ts.Node>(read.syntax, registration, 'properties')) {
    const name = child<ts.Node>(read.syntax, property, 'name');
    const value = child<ts.Node>(read.syntax, property, 'initializer');
    if (name !== undefined && value !== undefined) values.set(read.syntax.textOf(name), value);
  }
  if (['useValue', 'useFactory', 'useExisting'].some((name) => values.has(name))) return;
  const built = values.get('provider') ?? values.get('token');
  const symbol = built === undefined ? undefined : read.semantics.symbolAt(built);
  if (symbol !== undefined) walkClass(read, targetOf(read, symbol), unit, new Set());
}

/** The registrations of a configuration, and each of its other properties. */
function unitsOf(read: Read, config: ConfigGraph): Unit[] {
  const [argument] = children<ts.Node>(read.syntax, config.node, 'arguments');
  if (argument === undefined || !read.syntax.is(argument, 'ObjectLiteralExpression')) return [];
  return children<ts.Node>(read.syntax, argument, 'properties').flatMap((property) => {
    const name = child<ts.Node>(read.syntax, property, 'name');
    const value = child<ts.Node>(read.syntax, property, 'initializer');
    const listed = name !== undefined && read.syntax.textOf(name) === 'injections' && value !== undefined && read.syntax.is(value, 'ArrayLiteralExpression');
    const nodes = listed ? children<ts.Node>(read.syntax, value, 'elements') : [property];
    return nodes.map((node) => {
      const unit: Unit = { node, found: [] };
      walk(read, node, unit);
      if (listed && read.syntax.is(node, 'ObjectLiteralExpression')) walkRegistration(read, node, unit);
      return unit;
    });
  });
}

function within(syntax: Syntax, error: LocatedError, unit: Unit): boolean {
  const outer = syntax.spanOf(unit.node);
  const inner = syntax.spanOf(error.node);
  return inner.file === outer.file && inner.start >= outer.start && inner.end <= outer.end;
}

/**
 * The errors of the configurations of a file, with the refused imports first. A registration that names one says so, in place of
 * the `NEO_TOKEN_UNSUPPORTED` its unresolved token gives.
 */
export function withUnresolvedImports(view: ProgramView, root: string, configs: readonly ConfigGraph[], errors: readonly LocatedError[]): LocatedError[] {
  const importFailure = view.importFailure?.bind(view);
  if (importFailure === undefined) return [...errors];
  const read: Read = { syntax: view.syntax, semantics: view.semantics, importFailure, root };
  const refused = configs.flatMap((config) => unitsOf(read, config)).filter((unit) => unit.found.length > 0);
  const found = new Map(refused.flatMap((unit) => unit.found).map((error) => {
    const at = read.syntax.spanOf(error.node);
    return [`${at.file}:${at.start}`, error];
  }));
  const kept = errors.filter((error) => error.code !== 'NEO_TOKEN_UNSUPPORTED' || !refused.some((unit) => within(read.syntax, error, unit)));
  return [...found.values(), ...kept];
}
