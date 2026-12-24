import type { NodeRef, ProgramView, Semantics, SymbolRef, Syntax } from '../../compiler';
import { isFunctionLiteral } from '../parsers/syntaxReaders';
import { resolveNeoMarkerOf } from './markerProvenance';
import { isKind } from './nodeKinds';
import { declarationNodes, originOf, type ConfigGraph, type LocatedError, type ts } from './plainFacts';
import { relativeToRoot } from './projectRelative';
import { child, children, parent } from './syntaxReads';
import type { TokenResolverService } from './TokenResolverService';

/**
 * A registration that names an import which names no module is an error: the class, the provider, or what its constructor
 * takes. An import no registration names is left alone. Two rules say what a registration names:
 * - a project whose runtime resolves the imports (Deno): every import of its text, with the reason the runtime gives;
 * - a tsconfig project: what the registration needs (token, provider class, `dependencies`, `useExisting`, what the built
 *   class takes), with the reason the compiler gives. An import of a factory body or of a `useValue` raises nothing: a
 *   bundler may resolve what the compiler does not.
 */

const MAX_HOPS = 32;

/** The reason when the compiler reports nothing at the import: the same on every version of TypeScript. */
const NO_DIAGNOSTIC = "The compiler finds no module for it: check 'module' and 'moduleResolution' in the tsconfig.";

/** What is read for the whole of one file. */
interface Read {
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  /** Why a specifier that stands for no symbol names no module, or `undefined` when it is not refused. */
  readonly reasonOf: (specifier: ts.Node) => string | undefined;
  readonly root: string;
  /** `useInterface` and `useProperty` are walked for what they are given, never for their own import. */
  readonly skipsMarkers: boolean;
  /** The files whose names were asked in one request. */
  readonly ahead: Set<NodeRef>;
}

/** One registration, or one other property of a configuration: the errors of its own text are replaced by these. */
interface Unit {
  readonly node: ts.Node;
  readonly found: LocatedError[];
}

/** What differs between the two kinds of project. */
interface Rule {
  readonly reasonOf: Read['reasonOf'];
  readonly skipsMarkers: boolean;
  /** False when no import of the program can be refused: nothing is then read. */
  applies(): boolean;
  unitsOf(read: Read, config: ConfigGraph): Unit[];
  /** Whether the errors of the imports of a unit take the place of `error`. */
  replaces(read: Read, error: LocatedError): boolean;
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

/** The error of a specifier that names no module, when the rule of the project refuses it. An ambient module has a symbol. */
function failureAt(read: Read, specifier: ts.Node): LocatedError | undefined {
  if (read.semantics.symbolAt(specifier) !== undefined) return undefined;
  const reason = read.reasonOf(specifier);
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

/** One request for the names of a whole file: the reads of its registrations find them on the view, however many they are. */
function readNamesAhead(read: Read, node: NodeRef): void {
  const file = read.syntax.sourceFileOf(node);
  if (read.ahead.has(file)) return;
  read.ahead.add(file);
  const names: NodeRef[] = [];
  const collect = (next: NodeRef): void => {
    if (read.syntax.is(next, 'Identifier')) names.push(next);
    read.syntax.forEachChild(next, collect);
  };
  collect(file);
  read.semantics.symbolsAt(names);
}

/** The parts of a node that can name an import: its children, without the function of a `useInterface` or `useProperty` call. */
function partsOf(read: Read, node: NodeRef): NodeRef[] {
  const marker = read.skipsMarkers ? resolveNeoMarkerOf(read.syntax, read.semantics, node) : null;
  if (marker === 'useInterface' || marker === 'useProperty') {
    return [...children<ts.Node>(read.syntax, node, 'typeArguments'), ...children<ts.Node>(read.syntax, node, 'arguments')];
  }
  const parts: NodeRef[] = [];
  // The port hands out the nodes of the compiler that gave `node`.
  read.syntax.forEachChild(node, (next) => {
    parts.push(next);
  });
  return parts;
}

function walk(read: Read, node: NodeRef, unit: Unit): void {
  readNamesAhead(read, node);
  if (read.syntax.is(node, 'Identifier')) {
    const symbol = read.semantics.symbolAt(node);
    if (symbol !== undefined) unit.found.push(...importsOf(read, symbol));
  }
  for (const part of partsOf(read, node)) walk(read, part, unit);
}

/** The class a declaration gives: a class declaration, or the class expression a variable holds. */
function classOf(syntax: Syntax, declaration: ts.Node): ts.Node | undefined {
  if (syntax.is(declaration, 'ClassDeclaration')) return declaration;
  if (!syntax.is(declaration, 'VariableDeclaration')) return undefined;
  const initializer = child<ts.Node>(syntax, declaration, 'initializer');
  return initializer !== undefined && syntax.is(initializer, 'ClassExpression') ? initializer : undefined;
}

/** What the constructors and the base classes of a class name: what the registration injects. */
function walkClass(read: Read, symbol: SymbolRef, unit: Unit, seen: Set<SymbolRef>): void {
  if (seen.has(symbol)) return;
  seen.add(symbol);
  for (const declared of declarationNodes(read.semantics, symbol)) {
    const declaration = classOf(read.syntax, declared);
    if (declaration === undefined) continue;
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

/** The values of the `key: value` properties of a registration. */
function propertiesOf(read: Read, registration: ts.Node): Map<string, ts.Expression> {
  const values = new Map<string, ts.Expression>();
  for (const property of children<ts.Node>(read.syntax, registration, 'properties')) {
    const name = child<ts.Node>(read.syntax, property, 'name');
    const value = child<ts.Expression>(read.syntax, property, 'initializer');
    if (name !== undefined && value !== undefined) values.set(read.syntax.textOf(name), value);
  }
  return values;
}

/** The class a registration builds: its provider, else its token. */
function walkBuilt(read: Read, values: ReadonlyMap<string, ts.Node>, unit: Unit): void {
  const built = values.get('provider') ?? values.get('token');
  const symbol = built === undefined ? undefined : read.semantics.symbolAt(built);
  if (symbol !== undefined) walkClass(read, targetOf(read, symbol), unit, new Set());
}

/** The elements of `injections`, and each other property of a configuration. */
function itemsOf(read: Read, config: ConfigGraph): { node: ts.Node; registration: boolean }[] {
  const [argument] = children<ts.Node>(read.syntax, config.node, 'arguments');
  if (argument === undefined || !read.syntax.is(argument, 'ObjectLiteralExpression')) return [];
  return children<ts.Node>(read.syntax, argument, 'properties').flatMap((property) => {
    const name = child<ts.Node>(read.syntax, property, 'name');
    const value = child<ts.Node>(read.syntax, property, 'initializer');
    const listed = name !== undefined && read.syntax.textOf(name) === 'injections' && value !== undefined && read.syntax.is(value, 'ArrayLiteralExpression');
    if (!listed) return [{ node: property, registration: false }];
    return children<ts.Node>(read.syntax, value, 'elements').map((node) => ({ node, registration: read.syntax.is(node, 'ObjectLiteralExpression') }));
  });
}

/** A project whose runtime resolves the imports: the whole text of a registration, and the class it constructs. */
function runtimeRule(view: ProgramView, importFailure: NonNullable<ProgramView['importFailure']>): Rule {
  return {
    skipsMarkers: false,
    reasonOf: (specifier) =>
      importFailure.call(view, view.syntax.fileNameOf(view.syntax.sourceFileOf(specifier)), view.syntax.literalTextOf(specifier) ?? ''),
    unitsOf: (read, config) =>
      itemsOf(read, config).map(({ node, registration }) => {
        const unit: Unit = { node, found: [] };
        walk(read, node, unit);
        if (!registration) return unit;
        const values = propertiesOf(read, node);
        // None is constructed when a value, a factory or an alias gives it.
        if (!['useValue', 'useFactory', 'useExisting'].some((name) => values.has(name))) walkBuilt(read, values, unit);
        return unit;
      }),
    applies: () => true,
    replaces: (_read, error) => error.code === 'NEO_TOKEN_UNSUPPORTED',
  };
}

/** A token, an alias target or a `dependencies` list: their text, and what a variable holds each token with. */
function walkTokens(read: Read, tokens: TokenResolverService, node: ts.Expression, unit: Unit): void {
  if (read.syntax.is(node, 'ArrayLiteralExpression')) {
    for (const element of children<ts.Expression>(read.syntax, node, 'elements')) walkTokens(read, tokens, element, unit);
    return;
  }
  if (read.syntax.is(node, 'ObjectLiteralExpression')) {
    for (const value of propertiesOf(read, node).values()) walkTokens(read, tokens, value, unit);
    return;
  }
  walk(read, node, unit);
  const held = tokens.resolveToInitializer(node);
  if (held !== undefined) walk(read, held, unit);
}

/** `useFactory: false`, written so or through a constant. */
function isFalse(read: Read, flag: ts.Node): boolean {
  if (read.syntax.is(flag, 'TrueKeyword')) return false;
  return read.syntax.is(flag, 'FalseKeyword') || read.semantics.typeText(read.semantics.typeAt(flag)) === 'false';
}

/** What a registration of a tsconfig project needs. */
function walkNeeded(read: Read, tokens: TokenResolverService, registration: ts.Node, unit: Unit): void {
  const values = propertiesOf(read, registration);
  for (const name of ['token', 'useExisting', 'dependencies']) {
    const value = values.get(name);
    if (value !== undefined) walkTokens(read, tokens, value, unit);
  }
  // As the parser reads it: neither a value nor a factory constructs anything from its provider.
  if (values.has('useValue') || isFactory(read, tokens, values)) return;
  const provider = values.get('provider');
  if (provider !== undefined) walk(read, provider, unit);
  if (!values.has('useExisting')) walkBuilt(read, values, unit);
}

/** The parser's rule: `useFactory`, a provider that is a function literal, or the provider of a property token. */
function isFactory(read: Read, tokens: TokenResolverService, values: ReadonlyMap<string, ts.Expression>): boolean {
  const flag = values.get('useFactory');
  if (flag !== undefined && !isFalse(read, flag)) return true;
  const provider = values.get('provider');
  if (provider === undefined) return false;
  if (isFunctionLiteral(read.syntax, provider)) return true;
  const token = values.get('token');
  return token !== undefined && tokens.isUsePropertyCall(tokens.resolveToInitializer(token) ?? token);
}

/** Whether what an error was read from names a refused import: the type of a parameter, a token, an `extends` clause. */
function namesRefused(read: Read, tokens: TokenResolverService, cause: NonNullable<LocatedError['causedAt']>): boolean {
  const probe: Unit = { node: cause, found: [] };
  if (isKind(read.syntax, cause, 'Parameter')) {
    const type = child<ts.TypeNode>(read.syntax, cause, 'type');
    if (type !== undefined) walk(read, type, probe);
  } else {
    walkTokens(read, tokens, cause, probe);
  }
  return probe.found.length > 0;
}

/** The specifiers of the `import` and `export ... from` that name something, in module blocks too. A side-effect import names nothing. */
function namingSpecifiers(syntax: Syntax, node: NodeRef, into: ts.Node[]): void {
  if (syntax.is(node, 'ImportDeclaration') || syntax.is(node, 'ExportDeclaration')) {
    const specifier = child<ts.Node>(syntax, node, 'moduleSpecifier');
    const sideEffect = syntax.is(node, 'ImportDeclaration') && child(syntax, node, 'importClause') === undefined;
    if (specifier !== undefined && !sideEffect) into.push(specifier);
    return;
  }
  if (syntax.is(node, 'SourceFile') || syntax.is(node, 'ModuleDeclaration') || syntax.is(node, 'ModuleBlock')) {
    syntax.forEachChild(node, (next) => namingSpecifiers(syntax, next, into));
  }
}

/** Whether an import of a program names no module. A program does not change: this is read once. */
const brokenPrograms = new WeakMap<ProgramView, boolean>();

/** The symbols of all the specifiers are asked in one request: a healthy project costs the same however many registrations it has. */
function hasBrokenImport(view: ProgramView): boolean {
  let broken = brokenPrograms.get(view);
  if (broken !== undefined) return broken;
  const specifiers: ts.Node[] = [];
  for (const file of view.sourceFiles()) namingSpecifiers(view.syntax, view.rootOf(file), specifiers);
  const symbols = view.semantics.symbolsAt(specifiers);
  broken = specifiers.some((specifier, index) => symbols[index] === undefined && view.resolutionOf(specifier) === 'unresolved');
  brokenPrograms.set(view, broken);
  return broken;
}

/** A tsconfig project: what a registration needs, with what the compiler says at the import. */
function compilerRule(view: ProgramView, tokens: TokenResolverService, compilerFailure: NonNullable<ProgramView['compilerFailure']>): Rule {
  return {
    skipsMarkers: true,
    applies: () => hasBrokenImport(view),
    // What the program recorded: a JavaScript file with no types is resolved, though its import stands for no symbol.
    reasonOf: (specifier) => (view.resolutionOf(specifier) === 'unresolved' ? compilerFailure.call(view, specifier) ?? NO_DIAGNOSTIC : undefined),
    unitsOf: (read, config) =>
      itemsOf(read, config)
        .filter((item) => item.registration)
        .map(({ node }) => {
          const unit: Unit = { node, found: [] };
          walkNeeded(read, tokens, node, unit);
          // The editor shows an import of another file on the registration that needs it.
          const neededBy = originOf(read.syntax, node);
          return { ...unit, found: unit.found.map((error) => ({ ...error, neededBy })) };
        }),
    // Only the errors of a position that names a broken import: those of another position stay.
    replaces: (read, error) => error.causedAt !== undefined && namesRefused(read, tokens, error.causedAt),
  };
}

function ruleOf(view: ProgramView, tokens: TokenResolverService): Rule | undefined {
  if (view.importFailure !== undefined) return runtimeRule(view, view.importFailure);
  return view.compilerFailure === undefined ? undefined : compilerRule(view, tokens, view.compilerFailure);
}

function within(syntax: Syntax, error: LocatedError, unit: Unit): boolean {
  const outer = syntax.spanOf(unit.node);
  const inner = syntax.spanOf(error.node);
  return inner.file === outer.file && inner.start >= outer.start && inner.end <= outer.end;
}

/**
 * The errors of the configurations of a file, with the refused imports first. A registration that names one says so, in place of
 * the errors its unresolved token gives.
 */
export function withUnresolvedImports(
  view: ProgramView,
  { root, tokens }: { root: string; tokens: TokenResolverService },
  configs: readonly ConfigGraph[],
  errors: readonly LocatedError[],
): LocatedError[] {
  const rule = ruleOf(view, tokens);
  if (rule === undefined || configs.length === 0 || !rule.applies()) return [...errors];
  const { syntax, semantics } = view;
  const read: Read = { syntax, semantics, reasonOf: rule.reasonOf, root, skipsMarkers: rule.skipsMarkers, ahead: new Set() };
  const refused = configs.flatMap((config) => rule.unitsOf(read, config)).filter((unit) => unit.found.length > 0);
  // One error for each import: the one of the first registration that names it.
  const found = new Map<string, LocatedError>();
  for (const error of refused.flatMap((unit) => unit.found)) {
    const at = read.syntax.spanOf(error.node);
    const key = `${at.file}:${at.start}`;
    if (!found.has(key)) found.set(key, error);
  }
  const kept = errors.filter((error) => !(refused.some((unit) => within(read.syntax, error, unit)) && rule.replaces(read, error)));
  return [...found.values(), ...kept];
}
