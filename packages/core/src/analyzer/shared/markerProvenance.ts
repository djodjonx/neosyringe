import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import { programOf, type NodeRef, type ProgramView, type Semantics, type SourceFileRef, type SymbolRef, type Syntax } from '../../compiler';
import { child, children, isKind, parent, textOfName } from './syntaxReads';
import { declarationNodes } from './plainFacts';

/** Public package whose exports are the NeoSyringe markers. */
export const NEO_SYRINGE_SPECIFIER = '@djodjonx/neosyringe';

/** The five markers of the package: the one declaration of their names. */
export const NEO_MARKER_NAMES = [
  'defineBuilderConfig',
  'definePartialConfig',
  'declareContainerTokens',
  'useInterface',
  'useProperty',
] as const;

export type NeoMarkerName = (typeof NEO_MARKER_NAMES)[number];

export type NeoMarkerResolution = NeoMarkerName | { code: 'NEO_CONFIG_UNSUPPORTED' } | null;

const MARKER_SET: ReadonlySet<string> = new Set(NEO_MARKER_NAMES);

function asMarker(name: string): NeoMarkerName | null {
  return MARKER_SET.has(name) ? (name as NeoMarkerName) : null;
}

function moduleSpecifierNode(syntax: Syntax, decl: ts.Node): ts.Expression | undefined {
  let current: ts.Node | undefined = decl;
  while (current) {
    if (syntax.is(current, 'ImportDeclaration') || syntax.is(current, 'ExportDeclaration')) {
      return child<ts.Expression>(syntax, current, 'moduleSpecifier');
    }
    current = parent<ts.Node>(syntax, current);
  }
  return undefined;
}

function moduleSpecifierOf(syntax: Syntax, decl: ts.Node): string | undefined {
  const specifier = moduleSpecifierNode(syntax, decl);
  if (specifier && syntax.is(specifier, 'StringLiteral')) return syntax.literalTextOf(specifier);
  return undefined;
}

function moduleSourceFile(syntax: Syntax, semantics: Semantics, specifier: ts.Expression): ts.SourceFile | undefined {
  const symbol = semantics.symbolAt(specifier);
  if (!symbol) return undefined;
  for (const decl of declarationNodes(semantics, symbol)) {
    if (isKind<ts.SourceFile>(syntax, decl, 'SourceFile')) return decl;
  }
  return undefined;
}

/**
 * True when `sourceFile` re-exports `@djodjonx/neosyringe` through `export *`.
 * The match is the module specifier, never a user-written identifier.
 */
function starReexportsPackage(
  syntax: Syntax,
  semantics: Semantics,
  sourceFile: ts.SourceFile,
  seen: Set<NodeRef>,
): boolean {
  if (seen.has(sourceFile)) return false;
  seen.add(sourceFile);
  for (const stmt of children(syntax, sourceFile, 'statements')) {
    if (!syntax.is(stmt, 'ExportDeclaration') || child(syntax, stmt, 'exportClause')) continue;
    const spec = child<ts.Expression>(syntax, stmt, 'moduleSpecifier');
    if (!spec || !syntax.is(spec, 'StringLiteral')) continue;
    if (syntax.literalTextOf(spec) === NEO_SYRINGE_SPECIFIER) return true;
    const inner = moduleSourceFile(syntax, semantics, spec);
    if (inner && starReexportsPackage(syntax, semantics, inner, seen)) return true;
  }
  return false;
}

function aliasEnd(semantics: Semantics, symbol: SymbolRef): SymbolRef | undefined {
  const seen = new Set<SymbolRef>();
  let current: SymbolRef | undefined = symbol;
  while (current && semantics.symbolIs(current, 'alias') && !seen.has(current)) {
    seen.add(current);
    const next = immediateAlias(semantics, current);
    if (!next) return undefined;
    current = next;
  }
  return current;
}

function isLocalValue(syntax: Syntax, semantics: Semantics, symbol: SymbolRef, file: ts.SourceFile): boolean {
  for (const decl of declarationNodes(semantics, symbol)) {
    if (syntax.sourceFileOf(decl) !== file) continue;
    if (
      syntax.is(decl, 'FunctionDeclaration') ||
      syntax.is(decl, 'ClassDeclaration') ||
      syntax.is(decl, 'VariableDeclaration')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Named import or export whose target module is `export *` from the package.
 * A local value declared in that module hides the star re-export.
 */
function starBarrelMarker(syntax: Syntax, semantics: Semantics, symbol: SymbolRef): NeoMarkerName | null {
  for (const decl of declarationNodes(semantics, symbol)) {
    if (!syntax.is(decl, 'ImportSpecifier') && !syntax.is(decl, 'ExportSpecifier')) continue;
    const marker = asMarker(exportedName(syntax, decl));
    if (!marker) continue;
    if (moduleSpecifierOf(syntax, decl) === NEO_SYRINGE_SPECIFIER) continue;
    const specNode = moduleSpecifierNode(syntax, decl);
    if (!specNode) continue;
    const source = moduleSourceFile(syntax, semantics, specNode);
    if (!source || !starReexportsPackage(syntax, semantics, source, new Set())) continue;
    const end = aliasEnd(semantics, symbol);
    if (end && isLocalValue(syntax, semantics, end, source)) return null;
    return marker;
  }
  return null;
}

function exportedName(syntax: Syntax, decl: ts.Node): string {
  const property = child(syntax, decl, 'propertyName');
  if (property && syntax.is(property, 'Identifier')) return textOfName(syntax, property);
  return textOfName(syntax, child(syntax, decl, 'name'));
}

function immediateAlias(semantics: Semantics, symbol: SymbolRef): SymbolRef | undefined {
  const next = semantics.immediateAliasOf(symbol);
  return next && next !== symbol ? next : undefined;
}

/**
 * Follows import aliases, namespace imports and re-exports to a canonical
 * marker exported by `@djodjonx/neosyringe`. A local declaration wins when
 * the symbol is not that import.
 */
function markerFromSymbol(syntax: Syntax, semantics: Semantics, symbol: SymbolRef): NeoMarkerName | null {
  const seen = new Set<SymbolRef>();
  let current: SymbolRef | undefined = symbol;
  for (let hop = 0; current && hop < 20; hop += 1) {
    if (seen.has(current)) return null;
    seen.add(current);
    for (const decl of declarationNodes(semantics, current)) {
      if (syntax.is(decl, 'ImportSpecifier') || syntax.is(decl, 'ExportSpecifier')) {
        if (moduleSpecifierOf(syntax, decl) === NEO_SYRINGE_SPECIFIER) {
          return asMarker(exportedName(syntax, decl));
        }
      }
    }
    const viaStar = starBarrelMarker(syntax, semantics, current);
    if (viaStar) return viaStar;
    const next = immediateAlias(semantics, current);
    if (!next) return null;
    current = next;
  }
  return null;
}

function isNeoNamespace(syntax: Syntax, semantics: Semantics, expression: ts.Expression): boolean {
  const symbol = semantics.symbolAt(expression);
  if (!symbol) return false;
  const seen = new Set<SymbolRef>();
  let current: SymbolRef | undefined = symbol;
  for (let hop = 0; current && hop < 20; hop += 1) {
    if (seen.has(current)) return false;
    seen.add(current);
    for (const decl of declarationNodes(semantics, current)) {
      if (
        syntax.is(decl, 'NamespaceImport') &&
        moduleSpecifierOf(syntax, decl) === NEO_SYRINGE_SPECIFIER
      ) {
        return true;
      }
      if (syntax.is(decl, 'NamespaceExport') && moduleSpecifierOf(syntax, decl) === NEO_SYRINGE_SPECIFIER) {
        return true;
      }
      if (syntax.is(decl, 'NamespaceImport')) {
        const specNode = moduleSpecifierNode(syntax, decl);
        const source = specNode && moduleSourceFile(syntax, semantics, specNode);
        if (source && starReexportsPackage(syntax, semantics, source, new Set())) return true;
      }
    }
    const next = immediateAlias(semantics, current);
    if (!next) return false;
    current = next;
  }
  return false;
}

/**
 * Classifies a call by the provenance of its callee.
 * `null` leaves the call untouched. A computed access on the NeoSyringe
 * namespace that is not a string literal is not analysable.
 */
export function resolveNeoMarker(checker: ts.TypeChecker, node: ts.Node): NeoMarkerResolution {
  return resolveNeoMarkerWith(TSContext.syntax(), checker, node);
}

/** `resolveNeoMarker` reading the tree through `syntax`, for the callers that already hold one. */
export function resolveNeoMarkerWith(syntax: Syntax, checker: ts.TypeChecker, node: ts.Node): NeoMarkerResolution {
  return resolveNeoMarkerOf(syntax, semanticsOf(checker), node);
}

/** The reads of a checker. The one place of this file that asks `TSContext` for them; a function that holds `Semantics` calls `resolveNeoMarkerOf`. */
function semanticsOf(checker: ts.TypeChecker): Semantics {
  // The public entry takes any value a JavaScript caller passes: the guard reads the member by name, not as a typed `TypeChecker` member.
  if (!checker || typeof Reflect.get(Object(checker), 'getSymbolAtLocation') !== 'function') {
    throw new TypeError('resolveNeoMarker requires a TypeChecker.getSymbolAtLocation');
  }
  return TSContext.semantics(checker);
}

/** The nodes `resolveNeoMarkerOf` asks the checker about for one call: the callee, or the target and the name of a property access. */
function calleeNodesOf(syntax: Syntax, node: NodeRef): NodeRef[] {
  const expr = child<ts.Expression>(syntax, node, 'expression');
  if (expr === undefined) return [];
  if (syntax.is(expr, 'Identifier')) return [expr];
  if (syntax.is(expr, 'PropertyAccessExpression')) {
    const target = child<ts.Expression>(syntax, expr, 'expression');
    const name = child<ts.Node>(syntax, expr, 'name');
    return target === undefined || name === undefined ? [] : [target, name];
  }
  if (syntax.is(expr, 'ElementAccessExpression')) {
    const target = child<ts.Expression>(syntax, expr, 'expression');
    return target === undefined ? [] : [target];
  }
  return [];
}

/**
 * Asks the checker once for the symbols `resolveNeoMarkerOf` reads on these calls. The resolutions that follow find them on the view,
 * so a file of many calls costs one request, and a file with no call costs none.
 */
export function readCalleesAhead(syntax: Syntax, semantics: Semantics, calls: readonly NodeRef[]): void {
  const nodes = calls.flatMap((call) => calleeNodesOf(syntax, call));
  if (nodes.length > 0) semantics.symbolsAt(nodes);
}

/** `resolveNeoMarker` for a caller that holds the reads of its checker. */
export function resolveNeoMarkerOf(syntax: Syntax, semantics: Semantics, node: NodeRef): NeoMarkerResolution {
  if (!syntax.is(node, 'CallExpression')) return null;

  const expr = child<ts.Expression>(syntax, node, 'expression');
  if (expr === undefined) return null;
  if (syntax.is(expr, 'Identifier')) {
    const symbol = semantics.symbolAt(expr);
    return symbol ? markerFromSymbol(syntax, semantics, symbol) : null;
  }

  if (syntax.is(expr, 'PropertyAccessExpression')) {
    const target = child<ts.Expression>(syntax, expr, 'expression');
    const name = child<ts.Node>(syntax, expr, 'name');
    if (target === undefined || name === undefined) return null;
    if (isNeoNamespace(syntax, semantics, target)) return asMarker(textOfName(syntax, name));
    const symbol = semantics.symbolAt(name);
    return symbol ? markerFromSymbol(syntax, semantics, symbol) : null;
  }

  if (syntax.is(expr, 'ElementAccessExpression')) {
    const target = child<ts.Expression>(syntax, expr, 'expression');
    if (target === undefined || !isNeoNamespace(syntax, semantics, target)) return null;
    const argument = child(syntax, expr, 'argumentExpression');
    if (argument && syntax.is(argument, 'StringLiteral')) return asMarker(textOfName(syntax, argument));
    return { code: 'NEO_CONFIG_UNSUPPORTED' };
  }

  return null;
}

function typeOnlyImport(syntax: Syntax, decl: ts.Node): boolean {
  if (syntax.is(decl, 'ImportSpecifier')) {
    if (syntax.hasFact(decl, 'isTypeOnly')) return true;
    const named = parent(syntax, decl);
    const clause = named === undefined ? undefined : parent(syntax, named);
    return clause !== undefined && syntax.is(clause, 'ImportClause') && syntax.hasFact(clause, 'isTypeOnly');
  }
  if (syntax.is(decl, 'NamespaceImport')) {
    const clause = parent(syntax, decl);
    return clause !== undefined && syntax.is(clause, 'ImportClause') && syntax.hasFact(clause, 'isTypeOnly');
  }
  return false;
}

function recordedResolution(
  program: ts.Program,
  sourceFile: ts.SourceFile,
  moduleName: string,
  mode: ts.ResolutionMode,
): { resolvedModule?: unknown } | undefined {
  const lookup = program as ts.Program & {
    getResolvedModule?(
      file: ts.SourceFile,
      moduleName: string,
      mode: ts.ResolutionMode,
    ): { resolvedModule?: unknown } | undefined;
  };
  if (typeof lookup.getResolvedModule !== 'function') return undefined;
  return lookup.getResolvedModule(sourceFile, moduleName, mode);
}

/** True when module resolution finds no file. A file with no types still counts as found. */
function specifierResolvesToNoFile(syntax: Syntax, program: ts.Program, spec: ts.StringLiteral): boolean {
  const sourceFile = syntax.sourceFileOf(spec) as ts.SourceFile;
  const specText = textOfName(syntax, spec);
  const mode = program.getModeForUsageLocation(sourceFile, spec);
  const recorded = recordedResolution(program, sourceFile, specText, mode);
  if (recorded !== undefined) return recorded.resolvedModule === undefined;
  const compiler = TSContext.ts;
  return compiler.resolveModuleName(
    specText,
    syntax.fileNameOf(sourceFile),
    program.getCompilerOptions(),
    compiler.sys,
    undefined,
    undefined,
    mode,
  ).resolvedModule === undefined;
}

/** True when the module the specifier names resolves to no file. */
type ResolvesToNoFile = (specifier: ts.StringLiteral) => boolean;

interface UnresolvedMarker {
  call: ts.CallExpression;
  specifier: ts.StringLiteral;
  marker: NeoMarkerName;
}

function unresolvedSpecifier(
  syntax: Syntax,
  noFile: ResolvesToNoFile,
  call: ts.CallExpression,
  decl: ts.Node,
  marker: NeoMarkerName,
): { call: ts.CallExpression; specifier: ts.StringLiteral; marker: NeoMarkerName } | undefined {
  const spec = moduleSpecifierNode(syntax, decl);
  if (!isKind<ts.StringLiteral>(syntax, spec, 'StringLiteral')) return undefined;
  if (textOfName(syntax, spec) === NEO_SYRINGE_SPECIFIER) return undefined;
  if (!noFile(spec)) return undefined;
  return { call, specifier: spec, marker };
}

function unresolvedOf(
  syntax: Syntax,
  noFile: ResolvesToNoFile,
  semantics: Semantics,
  call: ts.CallExpression,
): { call: ts.CallExpression; specifier: ts.StringLiteral; marker: NeoMarkerName } | undefined {
  const expr = child<ts.Expression>(syntax, call, 'expression');
  let root: ts.Identifier | undefined;
  let member: string | undefined;
  if (isKind<ts.Identifier>(syntax, expr, 'Identifier')) {
    root = expr;
  } else if (expr !== undefined && syntax.is(expr, 'PropertyAccessExpression')) {
    const target = child<ts.Expression>(syntax, expr, 'expression');
    if (!isKind<ts.Identifier>(syntax, target, 'Identifier')) return undefined;
    root = target;
    member = textOfName(syntax, child(syntax, expr, 'name'));
  } else {
    return undefined;
  }
  const symbol = semantics.symbolAt(root);
  if (!symbol) return undefined;
  for (const decl of declarationNodes(semantics, symbol)) {
    if (typeOnlyImport(syntax, decl)) continue;
    if (syntax.is(decl, 'ImportSpecifier')) {
      const marker = asMarker(exportedName(syntax, decl));
      if (!marker) continue;
      const hit = unresolvedSpecifier(syntax, noFile, call, decl, marker);
      if (hit) return hit;
    } else if (syntax.is(decl, 'NamespaceImport') && member !== undefined) {
      const marker = asMarker(member);
      if (!marker) continue;
      const hit = unresolvedSpecifier(syntax, noFile, call, decl, marker);
      if (hit) return hit;
    }
  }
  return undefined;
}

/**
 * The first call whose callee is a marker imported from a module that
 * resolution does not find. A type-only import is skipped. A specifier that
 * resolves to a file is not a hit, even when that file has no types.
 */
export function unresolvedMarkerCall(
  checker: ts.TypeChecker,
  sourceFile: ts.SourceFile,
  program: ts.Program,
): { call: ts.CallExpression; specifier: ts.StringLiteral; marker: NeoMarkerName } | undefined {
  const syntax = TSContext.syntax();
  return unresolvedMarkerIn(syntax, semanticsOf(checker), sourceFile, (spec) => specifierResolvesToNoFile(syntax, program, spec));
}

/** `unresolvedMarkerCall` for a caller that holds the reads of its checker and says how a specifier resolves. */
function unresolvedMarkerIn(syntax: Syntax, semantics: Semantics, sourceFile: NodeRef, noFile: ResolvesToNoFile): UnresolvedMarker | undefined {
  const calls: NodeRef[] = [];
  const collect = (node: NodeRef): void => {
    if (isKind<ts.CallExpression>(syntax, node, 'CallExpression')) calls.push(node);
    syntax.forEachChild(node, collect);
  };
  collect(sourceFile);
  // One request for the callees of every call: the reads that follow, and the ones of `markerFacts`, find them on the view.
  readCalleesAhead(syntax, semantics, calls);
  for (const call of calls) {
    const hit = unresolvedOf(syntax, noFile, semantics, call as ts.CallExpression);
    if (hit) return hit;
  }
  return undefined;
}

/** True when any call in the file resolves to a NeoSyringe marker. */
export function sourceFileUsesMarker(checker: ts.TypeChecker, sourceFile: ts.SourceFile): boolean {
  const syntax = TSContext.syntax();
  let found = false;
  const visit = (node: NodeRef): void => {
    if (found) return;
    if (isKind<ts.CallExpression>(syntax, node, 'CallExpression') && resolveNeoMarkerWith(syntax, checker, node)) found = true;
    syntax.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/**
 * Stable text for a non-analysable marker call. Includes file and line. A caller that holds the view of the node passes its
 * `syntax`: the default reads the classic module, which TypeScript 7.1 does not ship.
 */
export function formatUnsupportedMarker(node: NodeRef, syntax: Syntax = TSContext.syntax()): string {
  const sourceFile = syntax.sourceFileOf(node);
  const position = syntax.spanOf(node).start;
  const { line, character } = syntax.positionOf(sourceFile, position);
  return (
    `NEO_CONFIG_UNSUPPORTED: non-analysable config form at ${syntax.fileNameOf(sourceFile)}:${line + 1}:${character + 1}. ` +
    'Supported alternative: a direct call, an import alias, or a property access such as neo.defineBuilderConfig({ ... }).'
  );
}

/**
 * The text of the error for the first call whose marker is imported from a module that resolution does not find, or `undefined`.
 * `tsconfig` names the project in the text. A classic view asks its program, a native view the session program it records.
 */
export function unresolvedMarkerText(view: ProgramView, file: SourceFileRef, tsconfig: string): string | undefined {
  const hit = unresolvedMarkerOf(view, file);
  if (!hit) return undefined;
  const { syntax } = view;
  const specifierFile = syntax.sourceFileOf(hit.specifier);
  const { line, character } = syntax.positionOf(specifierFile, syntax.spanOf(hit.specifier).start);
  return (
    `NEO_CONFIG_UNSUPPORTED: cannot resolve '${syntax.literalTextOf(hit.specifier)}' imported at ` +
    `${syntax.fileNameOf(specifierFile)}:${line + 1}:${character + 1} with ${tsconfig}; ` +
    `${hit.marker}() would be left untransformed. ` +
    'Declare the alias in that tsconfig "paths", or pass the plugin option project.'
  );
}

/** The first marker call of the file whose import resolves to no file, read from the program that the view records. */
function unresolvedMarkerOf(view: ProgramView, file: SourceFileRef): UnresolvedMarker | undefined {
  const program = programOf<ts.Program>(view);
  const checkerOf: unknown = Reflect.get(program, 'getTypeChecker');
  if (typeof checkerOf === 'function') return unresolvedMarkerCall(checkerOf.call(program) as ts.TypeChecker, file as ts.SourceFile, program);
  // A native program: the compiler process resolves the specifier, from the node of the import.
  const resolve: unknown = Reflect.get(program, 'getResolvedModuleFromModuleSpecifier');
  if (typeof resolve !== 'function') return undefined;
  const fileName = view.syntax.fileNameOf(file);
  return unresolvedMarkerIn(view.syntax, view.semantics, file, (spec) => {
    const resolved = resolve.call(program, spec, fileName) as { resolvedFileName?: string } | undefined;
    return resolved?.resolvedFileName === undefined;
  });
}
