import type { NodeRef, ProgramView, Semantics, SourceFileRef, SymbolRef, Syntax } from '../../compiler';
import { isFunctionLiteral } from '../parsers/syntaxReaders';
import { TypeOnlyClasses, type TypeOnlyRefusal } from '../parsers/typeOnlyClass';
import { resolveNeoMarkerOf } from './markerProvenance';
import { ModuleExports } from './moduleExports';
import { isKind } from './nodeKinds';
import { declarationNodes, originOf, type ConfigGraph, type LocatedError, type ts } from './plainFacts';
import { relativeToRoot } from './projectRelative';
import { child, children, parent } from './syntaxReads';
import { TokenResolverService } from './TokenResolverService';
import { candidateNames, ownerOf, tokenNames, typeNames, typeOnlyReach, writesName, type TokenMarker } from './unresolvedNames';

/**
 * A registration that names an import which names no module is an error: the class, the provider, or what its constructor
 * takes. An import no registration names is left alone. Two rules say what a registration names:
 * - a project whose runtime resolves the imports (Deno): every import of its text, with the reason the runtime gives;
 * - a tsconfig project: what the registration needs (token, provider class, `dependencies`, `useExisting`, what the built
 *   class takes), with the reason the compiler gives. An import of a factory body or of a `useValue` raises nothing: a
 *   bundler may resolve what the compiler does not.
 * A tsconfig project also refuses a `useInterface<T>()` or a `useProperty` call, in a registration or not, whose type or class
 * comes from an import that names no module, or a name its module does not export: at the import, or at the name after a dot.
 * #637: it also refuses a provider or a `resolve` argument named by a name that holds no value at run time ({@link nameRefusals}).
 */

const MAX_HOPS = 32;

/** The reason when the compiler reports nothing at the import: the same on every version of TypeScript. */
const NO_DIAGNOSTIC = "The compiler finds no module for it: check 'module' and 'moduleResolution' in the tsconfig.";

/** The same, for a name its module does not export. */
const NO_SUCH_NAME = 'The module exports no such name.';

/** The reason for a name that stands for nothing. */
const NOT_DECLARED = 'The name is not declared or imported here.';

/**
 * The codes of "Cannot find name", with each of its hints. A name that is declared as the other kind has another code: an
 * interface written as a value, a value written as a type.
 */
const CANNOT_FIND_NAME: ReadonlySet<number> = new Set([2304, 2552, 2580, 2581, 2582, 2583, 2584, 2591, 2592, 2593, 2867, 2868]);

/** The refusals of a token whose name says nothing to the compiler. */
const UNNAMED_REFUSALS: ReadonlySet<string> = new Set(['NEO_TOKEN_UNSUPPORTED: anonymous-object', 'NEO_TOKEN_UNSUPPORTED: any']);

/** What is read for the whole of one file. */
interface Read {
  readonly syntax: Syntax;
  readonly semantics: Semantics;
  /** Why a specifier that stands for no symbol names no module, or `undefined` when it is not refused. */
  readonly reasonOf: (specifier: ts.Node) => string | undefined;
  /** What is said of a name its module does not export. Absent: the names of the token calls are not followed. */
  readonly nameReasonOf?: (name: ts.Node) => string;
  /** Whether the compiler finds nothing of that name, as a value or as a type. */
  readonly cannotFind: (name: ts.Node) => boolean;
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
  readonly nameReasonOf?: Read['nameReasonOf'];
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
  // The script of a component is a module of its own for the build: the file that is written is the component.
  const file = relativeToRoot(read.root, read.syntax.fileNameOf(sourceFile)).replace(/\\/g, '/').replace(/\?.*$/, '');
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
function starFailures(read: Read, module: SymbolRef | undefined, seen: Set<SymbolRef> = new Set()): LocatedError[] {
  if (module === undefined || seen.has(module)) return [];
  seen.add(module);
  return declarationNodes(read.semantics, module)
    .flatMap((file) => children<ts.Node>(read.syntax, file, 'statements'))
    .filter((statement) => read.syntax.is(statement, 'ExportDeclaration') && child(read.syntax, statement, 'exportClause') === undefined)
    .flatMap((statement) => {
      const from = child<ts.Node>(read.syntax, statement, 'moduleSpecifier');
      if (from === undefined) return [];
      const refused = failureAt(read, from);
      return refused === undefined ? starFailures(read, read.semantics.symbolAt(from), seen) : [refused];
    });
}

/**
 * Where the aliases of a name lead: to a refused import, or to the last symbol. `lost` holds the specifiers of that symbol
 * when it is an alias that stands for nothing.
 */
type Followed = { readonly refused: LocatedError[] } | { readonly end: SymbolRef; readonly lost?: readonly ts.Node[] };

/** Follows an imported name to what it stands for, and stops on the first refused import on the way. */
function follow(read: Read, symbol: SymbolRef): Followed {
  let current = symbol;
  for (let hop = 0; hop < MAX_HOPS && read.semantics.symbolIs(current, 'alias'); hop += 1) {
    const specifiers = declarationNodes(read.semantics, current)
      .map((declaration) => moduleSpecifierOf(read.syntax, declaration))
      .filter((specifier): specifier is ts.Node => specifier !== undefined);
    const refused = specifiers.map((specifier) => failureAt(read, specifier)).filter((error) => error !== undefined);
    if (refused.length > 0) return { refused };
    const next = read.semantics.immediateAliasOf(current);
    if (next === undefined || next === current || read.semantics.declarationsOf(next).length === 0) {
      return { end: current, lost: specifiers };
    }
    current = next;
  }
  return { end: current };
}

/** The refused imports behind the stars of the modules that an alias that stands for nothing is asked of. */
function lostInStars(read: Read, specifiers: readonly ts.Node[]): LocatedError[] {
  return specifiers.flatMap((specifier) => starFailures(read, read.semantics.symbolAt(specifier)));
}

/** The refused imports on the way of an imported name. */
function importsOf(read: Read, symbol: SymbolRef): LocatedError[] {
  const followed = follow(read, symbol);
  return 'refused' in followed ? followed.refused : lostInStars(read, followed.lost ?? []);
}

/** The error of a name that a module that is found does not export. A name written as a string is left to the compiler. */
function nameError(read: Read, name: NodeRef): LocatedError[] {
  return isKind(read.syntax, name, 'Identifier') ? [errorAt(read, name, read.nameReasonOf?.(name) ?? NO_SUCH_NAME)] : [];
}

/** The name an import or an export clause asks its module for. A namespace import asks for none. */
function askedName(syntax: Syntax, declaration: ts.Node): NodeRef | undefined {
  if (syntax.is(declaration, 'ImportClause')) return child(syntax, declaration, 'name');
  if (!syntax.is(declaration, 'ImportSpecifier') && !syntax.is(declaration, 'ExportSpecifier')) return undefined;
  return child(syntax, declaration, 'propertyName') ?? child(syntax, declaration, 'name');
}

/** The names an alias that stands for nothing asks of a module that is found. */
function unexported(read: Read, alias: SymbolRef): LocatedError[] {
  return declarationNodes(read.semantics, alias).flatMap((declaration) => {
    const specifier = moduleSpecifierOf(read.syntax, declaration);
    const name = askedName(read.syntax, declaration);
    return specifier !== undefined && name !== undefined && read.semantics.symbolAt(specifier) !== undefined ? nameError(read, name) : [];
  });
}

/** A module, as a file or a `declare module` block declares it. A namespace of the project is none. */
function isModule(read: Read, symbol: SymbolRef): boolean {
  return declarationNodes(read.semantics, symbol).some((declaration) => {
    if (read.syntax.is(declaration, 'SourceFile')) return true;
    const name = read.syntax.is(declaration, 'ModuleDeclaration') ? child(read.syntax, declaration, 'name') : undefined;
    return name !== undefined && read.syntax.is(name, 'StringLiteral');
  });
}

/** `name` asked of a module that does not have it. */
function absentFrom(read: Read, module: SymbolRef | undefined, name: NodeRef): LocatedError[] {
  if (module === undefined || !isModule(read, module)) return [];
  const stars = starFailures(read, module);
  return stars.length > 0 ? stars : nameError(read, name);
}

/** `K.Missing` and `import('./k.js').Missing`: what stops the module they are asked of from having them. */
function brokenMember(read: Read, name: NodeRef, seen: Set<SymbolRef>): LocatedError[] {
  const owner = ownerOf(read.syntax, name);
  if (owner === undefined) return [];
  if ('module' in owner) {
    const refused = isKind(read.syntax, owner.module, 'StringLiteral') ? failureAt(read, owner.module) : undefined;
    return refused === undefined ? absentFrom(read, read.semantics.symbolAt(owner.module), name) : [refused];
  }
  const refused = brokenName(read, owner.left, seen);
  if (refused.length > 0) return refused;
  const symbol = read.semantics.symbolAt(owner.left);
  return absentFrom(read, symbol === undefined ? undefined : targetOf(read, symbol), name);
}

/** The broken names of the types that the type aliases of a symbol write. */
function brokenAliases(read: Read, symbol: SymbolRef, seen: Set<SymbolRef>): LocatedError[] {
  const names: NodeRef[] = [];
  for (const declaration of declarationNodes(read.semantics, symbol)) {
    const type = read.syntax.is(declaration, 'TypeAliasDeclaration') ? child(read.syntax, declaration, 'type') : undefined;
    if (type !== undefined) typeNames(read.syntax, type, names);
  }
  return names.flatMap((name) => brokenName(read, name, seen));
}

/** What the compiler types is not missing, whatever a module lists: a missing name is typed `any`. */
function isUntyped(read: Read, name: NodeRef): boolean {
  return read.semantics.typeIs(read.semantics.typeAt(name), 'any');
}

/** The refused imports a name of a token call leads to, through the imports and the type aliases it goes through. */
function brokenName(read: Read, name: NodeRef, seen: Set<SymbolRef>): LocatedError[] {
  const symbol = read.semantics.symbolAt(name);
  // A name after a dot that its module does not have stands for no declaration.
  if (symbol === undefined || read.semantics.declarationsOf(symbol).length === 0) {
    return isUntyped(read, name) ? brokenMember(read, name, seen) : [];
  }
  if (seen.has(symbol)) return [];
  seen.add(symbol);
  const followed = follow(read, symbol);
  if ('refused' in followed) return followed.refused;
  if (followed.lost === undefined) return brokenAliases(read, followed.end, seen);
  const stars = lostInStars(read, followed.lost);
  if (stars.length > 0) return stars;
  return isUntyped(read, name) ? unexported(read, followed.end) : [];
}

/** The refused imports of what one token call is made of. */
function tokenFailures(read: Read, call: NodeRef, marker: TokenMarker): LocatedError[] {
  return tokenNames(read.syntax, call, marker).flatMap((name) => brokenName(read, name, new Set()));
}

/** The token marker a node calls, or `undefined`. */
function tokenMarkerOf(read: Read, node: NodeRef): TokenMarker | undefined {
  if (!read.syntax.is(node, 'CallExpression')) return undefined;
  const marker = resolveNeoMarkerOf(read.syntax, read.semantics, node);
  return marker === 'useInterface' || marker === 'useProperty' ? marker : undefined;
}

/** Whether a node names a shorthand `declare module 'x';`. */
function isShorthandModule(read: Read, node: NodeRef): boolean {
  const symbol = read.semantics.symbolAt(node);
  if (symbol === undefined) return false;
  return declarationNodes(read.semantics, targetOf(read, symbol))
    .some((declaration) => read.syntax.is(declaration, 'ModuleDeclaration') && child(read.syntax, declaration, 'body') === undefined);
}

/** Whether an owner of a member chain, at any depth, is a shorthand module: any member of it may exist. */
function readsAnyModule(read: Read, node: ts.Expression): boolean {
  let owner: NodeRef | undefined = node;
  while (owner !== undefined && read.syntax.is(owner, 'PropertyAccessExpression')) {
    owner = child(read.syntax, owner, 'expression');
    if (owner !== undefined && isShorthandModule(read, owner)) return true;
  }
  return false;
}

/**
 * The error of a name written as a value that the compiler gives no symbol: nothing declares it, or only a type does (an
 * interface, a type alias), and the sentence then says so.
 */
function valuelessName(read: Read, name: ts.Node): LocatedError {
  const error = errorAt(read, name, NOT_DECLARED);
  const text = read.syntax.textOf(name);
  if (!read.semantics.scopeSymbols(name).some((symbol) => read.semantics.nameOf(symbol) === text)) return error;
  return {
    ...error,
    message: `NEO_TOKEN_UNSUPPORTED: type-only-name '${text}' is declared as a type only, so this name holds no value at run time.`,
    context: { reason: 'type-only-name' },
  };
}

/**
 * The error of an expression that is a name nothing declares or only a type does, or one its module does not export. An import that names no module
 * is left alone: a bundler may resolve what the compiler does not.
 */
function absentName(read: Read, node: ts.Expression): LocatedError | undefined {
  let name: NodeRef | undefined = node;
  if (read.syntax.is(node, 'Identifier')) {
    if (read.semantics.symbolAt(node) === undefined) return valuelessName(read, node);
  } else {
    if (!isKind(read.syntax, node, 'PropertyAccessExpression') || readsAnyModule(read, node)) return undefined;
    name = child(read.syntax, node, 'name');
  }
  // An error at a name, not at a specifier: the module is found.
  return name === undefined ? undefined : brokenName(read, name, new Set()).find((error) => read.syntax.is(error.node, 'Identifier'));
}

/** What refuses the names a class is read by, outside the token calls and the token of a registration. */
export interface NameRefusals {
  /** A link of the way to the value is a name no module gives and nothing declares. At that name. */
  absent(written: ts.Expression): LocatedError | undefined;
  /** The class is named as a type only. The rule of the registrations, for an argument of `resolve`. */
  typeOnly(written: ts.Expression, at: ts.Node, sourceFile: SourceFileRef): TypeOnlyRefusal<ts.Node> | undefined;
}

/** `undefined` for a project the compiler does not resolve: its own rule stays. */
export function nameRefusals(view: ProgramView, tokens: TokenResolverService, root: string): NameRefusals | undefined {
  const { syntax, semantics, compilerFailure } = view;
  if (compilerFailure === undefined) return undefined;
  const read = readOf(view, compilerRule(view, tokens, compilerFailure), root);
  const names = TokenResolverService.nameReads(tokens);
  const exports = new ModuleExports(syntax, semantics, (symbol) => tokens.resolveSymbol(symbol));
  const classes = new TypeOnlyClasses(syntax, semantics, names, exports);
  let reach: ((name: string) => boolean) | undefined;
  return {
    absent: (written) => {
      for (const link of names.links(written)) {
        const found = absentName(read, link);
        if (found === undefined) continue;
        return found.context?.reason === 'type-only-name' ? found : { ...found, context: { reason: 'undeclared-name' } };
      }
      return undefined;
    },
    typeOnly: (written, at, sourceFile) => {
      const bound = (reach ??= typeOnlyReach(syntax, view.sourceFiles().map((file) => view.rootOf(file))));
      // A name no import or export of the program binds as a type only asks the compiler nothing.
      if (!names.links(written).some((link) => writesName(syntax, link, bound))) return undefined;
      return classes.refusal(written, at, sourceFile);
    },
  };
}

/** The token calls of a file, in a registration or not. A file that does not write an import shows its error on the call. */
function siteFailures(read: Read, file: SourceFileRef): LocatedError[] {
  const found: LocatedError[] = [];
  const visit = (node: NodeRef): void => {
    const marker = tokenMarkerOf(read, node);
    if (marker !== undefined && isKind(read.syntax, node, 'CallExpression')) {
      const neededBy = originOf(read.syntax, node);
      found.push(...tokenFailures(read, node, marker).map((error) => ({ ...error, neededBy })));
    }
    read.syntax.forEachChild(node, visit);
  };
  readNamesAhead(read, file);
  visit(file);
  return found;
}

/** Whether a node is the value of that property of a registration. */
function isValueOf(syntax: Syntax, node: NodeRef, key: 'token' | 'provider'): boolean {
  const property = parent(syntax, node);
  if (property === undefined || !syntax.is(property, 'PropertyAssignment')) return false;
  const name = child(syntax, property, 'name');
  return name !== undefined && syntax.textOf(name) === key;
}

/** The names behind the refusal of a registration: its token, the `T` of its `useInterface<T>()`, or its provider. */
function namesBehind(read: Read, tokens: TokenResolverService, error: LocatedError): NodeRef[] {
  const written = error.causedAt;
  if (written === undefined || isKind(read.syntax, written, 'Parameter')) return [];
  // The parser refuses a provider that stands for no symbol at the provider itself.
  if (written === error.node && isValueOf(read.syntax, written, 'provider')) {
    return read.syntax.is(written, 'Identifier') ? [written] : [];
  }
  if (!UNNAMED_REFUSALS.has(error.message) || !isValueOf(read.syntax, written, 'token')) return [];
  if (read.syntax.is(written, 'Identifier')) return [written];
  const resolved = tokens.resolveToInitializer(written) ?? written;
  if (!tokens.isUseInterfaceCall(resolved)) return [];
  // A name after a dot keeps the message of its type.
  return tokenNames(read.syntax, resolved, 'useInterface').filter((name) => ownerOf(read.syntax, name) === undefined);
}

/** What stops a name: nothing declares it, or the module it is imported from does not export it. */
function nameFailure(read: Read, name: NodeRef): LocatedError | undefined {
  const symbol = read.semantics.symbolAt(name);
  if (symbol === undefined || read.semantics.declarationsOf(symbol).length === 0) {
    return isKind(read.syntax, name, 'Identifier') && read.cannotFind(name) ? errorAt(read, name, NOT_DECLARED) : undefined;
  }
  return brokenName(read, name, new Set())[0];
}

/**
 * A registration that writes such a name says so, with the words of a token call, in place of what its type gives. The error
 * keeps its code and its place. Its reason is not `unresolved-import`, which stops the build of a component.
 */
function saidByName(read: Read, tokens: TokenResolverService, error: LocatedError): LocatedError {
  const [found] = namesBehind(read, tokens, error).flatMap((name) => nameFailure(read, name) ?? []);
  if (found === undefined || error.code === undefined) return error;
  const message = found.message.replace('NEO_TOKEN_UNSUPPORTED', error.code);
  return { ...error, message, context: { ...error.context, reason: 'undeclared-name' } };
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
function partsOf(read: Read, node: NodeRef, marker: TokenMarker | undefined): NodeRef[] {
  if (marker !== undefined) {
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
  const marker = read.skipsMarkers ? tokenMarkerOf(read, node) : undefined;
  if (marker !== undefined && read.nameReasonOf !== undefined) unit.found.push(...tokenFailures(read, node, marker));
  for (const part of partsOf(read, node, marker)) walk(read, part, unit);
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

/** Whether an import of a program can be refused. A program does not change: this is read once. */
const brokenPrograms = new WeakMap<ProgramView, boolean>();

/** The same for one file, by its stamp: the next programs of a session answer it here while the stamp stays. */
const brokenFiles = new WeakMap<object, boolean>();

/** What one file writes that can be over a broken import. */
interface Written {
  readonly stamp: object | undefined;
  readonly specifiers: ts.Node[];
  readonly names: NodeRef[];
}

function writtenBy(view: ProgramView, file: SourceFileRef, stamp: object | undefined): Written {
  const { syntax } = view;
  const specifiers: ts.Node[] = [];
  namingSpecifiers(syntax, view.rootOf(file), specifiers);
  const names = syntax.hasFact(file, 'isDeclarationFile') ? [] : candidateNames(syntax, view.rootOf(file));
  return { stamp, specifiers, names };
}

/** Says of each file whether `answers`, one for each of its `part`, holds a true one. */
function byFile(files: readonly Written[], part: (file: Written) => readonly unknown[], answers: readonly boolean[]): boolean[] {
  let end = 0;
  return files.map((file) => {
    const start = end;
    end += part(file).length;
    return answers.slice(start, end).includes(true);
  });
}

function keep(files: readonly Written[], broken: readonly boolean[]): void {
  files.forEach(({ stamp }, index) => {
    if (stamp !== undefined) brokenFiles.set(stamp, broken[index] === true);
  });
}

/**
 * The symbols of all the specifiers of the files are asked in one request, the types of all their names in another: a healthy
 * project costs the same however many files and registrations it has.
 */
function askBroken(view: ProgramView, files: readonly Written[]): boolean {
  const { semantics } = view;
  const specifiers = files.flatMap((file) => file.specifiers);
  const symbols = semantics.symbolsAt(specifiers);
  const unnamed = byFile(files, (file) => file.specifiers, specifiers.map((specifier, index) =>
    symbols[index] === undefined && view.resolutionOf(specifier) === 'unresolved'));
  // The names of the other files are not typed yet: only what is known is kept.
  if (unnamed.includes(true)) {
    keep(files.filter((_file, index) => unnamed[index]), unnamed.filter(Boolean));
    return true;
  }
  const untyped = semantics.typesAt(files.flatMap((file) => file.names)).map((type) => semantics.typeIs(type, 'any'));
  const broken = byFile(files, (file) => file.names, untyped);
  keep(files, broken);
  return broken.includes(true);
}

/**
 * A specifier that names no module, or a name a token can be made of that stands for no type, in a file of the view. A file whose
 * stamp is known is not read again.
 */
function hasBrokenImport(view: ProgramView): boolean {
  let broken = brokenPrograms.get(view);
  if (broken !== undefined) return broken;
  const unread: { file: SourceFileRef; stamp: object | undefined }[] = [];
  broken = false;
  for (const file of view.sourceFiles()) {
    const stamp = view.stampOf?.(file);
    const known = stamp === undefined ? undefined : brokenFiles.get(stamp);
    if (known === undefined) unread.push({ file, stamp });
    else broken ||= known;
  }
  if (!broken && unread.length > 0) broken = askBroken(view, unread.map(({ file, stamp }) => writtenBy(view, file, stamp)));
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
    nameReasonOf: (name) => compilerFailure.call(view, name) ?? NO_SUCH_NAME,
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

/** What the errors of a file are read with: the root of the project, its tokens, and the file when its token calls count. */
interface Reading {
  readonly root: string;
  readonly tokens: TokenResolverService;
  readonly file?: SourceFileRef;
}

/** What the reads of one call on a view share. */
function readOf(view: ProgramView, rule: Rule | undefined, root: string): Read {
  const { syntax, semantics } = view;
  const { reasonOf, nameReasonOf, skipsMarkers } = rule ?? { reasonOf: () => undefined, skipsMarkers: true };
  const cannotFind = (name: ts.Node): boolean => {
    const file = syntax.sourceFileOf(name);
    const { line, character } = syntax.positionOf(file, syntax.spanOf(name).start);
    return (view.compilerErrors?.(file) ?? []).some((error) => error.line === line && error.character === character && CANNOT_FIND_NAME.has(error.code));
  };
  return { syntax, semantics, reasonOf, nameReasonOf, cannotFind, root, skipsMarkers, ahead: new Set() };
}

/** One error for each import: the first one. */
function oneForEach(syntax: Syntax, errors: readonly LocatedError[]): LocatedError[] {
  const found = new Map<string, LocatedError>();
  for (const error of errors) {
    const at = syntax.spanOf(error.node);
    const key = `${at.file}:${at.start}`;
    if (!found.has(key)) found.set(key, error);
  }
  return [...found.values()];
}

/**
 * The refused imports of the token calls of one file, for a build that transforms it. As for the check, the calls are read only
 * when an import of the program can be refused.
 */
export function tokenImportErrors(view: ProgramView, { root, tokens, file }: Required<Reading>): LocatedError[] {
  const rule = ruleOf(view, tokens);
  if (rule?.nameReasonOf === undefined || !rule.applies()) return [];
  return oneForEach(view.syntax, siteFailures(readOf(view, rule, root), file));
}

/**
 * The errors of a file with the refused imports first: those the registrations of its configurations name, and those its token
 * calls are made of. A registration that names one says so, in place of the errors its unresolved token gives.
 */
export function withUnresolvedImports(
  view: ProgramView,
  { root, tokens, file }: Reading,
  configs: readonly ConfigGraph[],
  errors: readonly LocatedError[],
): LocatedError[] {
  const rule = ruleOf(view, tokens);
  const read = readOf(view, rule, root);
  const said = (list: readonly LocatedError[]): LocatedError[] => list.map((error) => saidByName(read, tokens, error));
  if (rule === undefined || (configs.length === 0 && file === undefined) || !rule.applies()) return said(errors);
  const refused = configs.flatMap((config) => rule.unitsOf(read, config)).filter((unit) => unit.found.length > 0);
  const sites = file === undefined || rule.nameReasonOf === undefined ? [] : siteFailures(read, file);
  // The error of the first registration that names an import, else of the first token call.
  const found = oneForEach(read.syntax, [...refused.flatMap((unit) => unit.found), ...sites]);
  const kept = errors.filter((error) => !(refused.some((unit) => within(read.syntax, error, unit)) && rule.replaces(read, error)));
  return [...found, ...said(kept)];
}
