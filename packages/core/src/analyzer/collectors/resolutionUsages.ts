import { readFileSync } from 'node:fs';
import path from 'node:path';
import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import { assertAnalysisContext, type AnalysisContext } from '../../model/analysisContext';
import { NeoTokenError } from '../errors/NeoTokenError';
import { containerKeyFor } from '../shared/registrationGraph';
import { literalTokenList } from '../shared/literalTokenList';
import { NEO_SYRINGE_SPECIFIER, resolveNeoMarker } from '../shared/markerProvenance';
import { DEFAULT_EXPORT_CONTAINER_NAME } from '../shared/constants';
import { TokenResolverService } from '../shared/TokenResolverService';
import type { ConfigGraph, ConfigType, TokenId } from '../types';

/**
 * One `resolve` / `resolveAll` call, or one token of a `resolveMany` call. `useInterface` is not a usage.
 *
 * `node` is the call. `at` is where a diagnostic about this usage points: the call for `resolve` and `resolveAll`,
 * the element for a token of a literal `resolveMany` list, the list for a `resolveMany` list that is not literal.
 * A `resolveMany` token is a `resolve` usage; an empty literal list makes none.
 */
export interface ResolutionUsage {
  node: ts.CallExpression;
  at: ts.Node;
  kind: 'resolve' | 'resolveAll';
  containerKey?: string;
  tokenId?: string;
  /** The token is an interface token the build cannot follow to its `useInterface<T>()` call: refused, at the token. */
  refused?: NeoTokenError;
  /** A `resolveMany` list the analyzer cannot read: no token is known, and `at` is the part that is not literal. */
  dynamicList?: true;
}

/** What a lookup of a named container reads through the program: the checker, and the root its keys are measured from. */
export interface ViewLookup {
  checker: ts.TypeChecker;
  root: string;
}

/** Tokens visible to one container, split the way resolve and resolveAll are. */
export interface ContainerTokenView {
  single: Set<TokenId>;
  multi: Set<TokenId>;
  /** Registered on a closed ancestor, outside its exported roots. */
  closedPrivate: Set<TokenId>;
}

type ReceiverTarget =
  | { kind: 'container'; containerKey: string }
  | { kind: 'unknown' }
  | { kind: 'ignore' };

const NEO_CONTAINER_NAMES = new Set(['Container', 'CoreContainer', 'AsyncContainer', 'ContainerFor', 'ContainerTemplate', 'BoundContainer']);

/** True when the text calls `resolve`, `resolveAll` or `resolveMany`, including `resolve<T>(`. */
export function textCallsResolve(text: string): boolean {
  return /\.resolve(All|Many)?\s*[<(]/.test(text);
}

/**
 * `resolve` / `resolveAll` calls in one file, and the tokens of `resolveMany` calls.
 * A receiver that is not a NeoSyringe container is omitted (`ignore`).
 */
export function collectResolutionUsages(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  context: AnalysisContext,
): ResolutionUsage[] {
  assertAnalysisContext(context);
  const { root } = context;
  const found: ResolutionUsage[] = [];
  const tokens = new TokenResolverService(checker, root);

  const visit = (node: ts.Node): void => {
    if (TSContext.ts.isCallExpression(node)) {
      const marker = resolveNeoMarker(checker, node);
      if (marker === 'useInterface') {
        TSContext.ts.forEachChild(node, visit);
        return;
      }
      const kind = resolutionKind(node.expression);
      if (kind) {
        const receiver = TSContext.ts.isPropertyAccessExpression(node.expression)
          ? node.expression.expression
          : undefined;
        let target: ReceiverTarget = receiver ? classifyReceiver(receiver, checker, root) : { kind: 'ignore' };
        if (target.kind === 'ignore') return;
        if (kind === 'resolveMany') found.push(...manyUsages(node, target, tokens));
        else found.push(toUsage(node, kind, target, tokens));
      }
    }
    TSContext.ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
}

/**
 * Local injections, partials in `extends`, parent containers, and legacy parent tokens.
 * Keyed by `containerKey`, not by the variable name. `expects` are not included.
 */
export function buildContainerTokenView(
  config: ConfigGraph,
  allConfigs: Map<string, ConfigGraph>,
  lookup?: ViewLookup,
): ContainerTokenView {
  const single = new Set<TokenId>();
  const multi = new Set<TokenId>();
  const closedPrivate = new Set<TokenId>();
  addView(config, allConfigs, single, multi, closedPrivate, new Set(), lookup);
  // The inputs of this container only: a scope input is not something a child reads from its parent.
  for (const input of config.scopeInputs ?? []) single.add(input.tokenId);
  return { single, multi, closedPrivate };
}

/**
 * The token an expression names, or `undefined` when it names none the analyzer knows. An interface token the build
 * cannot follow is not "none": it comes back as `refused`, and the usage reports it.
 */
function readToken(expression: ts.Expression, tokens: TokenResolverService): Pick<ResolutionUsage, 'tokenId' | 'refused'> {
  try {
    return { tokenId: tokens.resolveTokenId(expression) ?? undefined };
  } catch (error) {
    if (!(error instanceof NeoTokenError)) throw error;
    return error.reason !== undefined ? { refused: error } : {};
  }
}

function toUsage(
  node: ts.CallExpression,
  kind: 'resolve' | 'resolveAll',
  target: ReceiverTarget,
  tokens: TokenResolverService,
): ResolutionUsage {
  const arg = node.arguments[0];
  const read = arg && target.kind === 'container' ? readToken(arg, tokens) : {};
  return {
    node,
    at: node,
    kind,
    containerKey: target.kind === 'container' ? target.containerKey : undefined,
    ...read,
  };
}

/**
 * The usages of one `resolveMany` call. A receiver that is not a known container is one usage, at the call, like a
 * `resolve` on it. On a known container, a literal list is one `resolve` usage per element, at that element, in call
 * order (an empty list is none). A list that is not literal is one usage with no container, at the part that is not
 * literal: the analyzer does not guess its tokens.
 */
function manyUsages(node: ts.CallExpression, target: ReceiverTarget, tokens: TokenResolverService): ResolutionUsage[] {
  const arg = node.arguments[0];
  if (!arg) return [];
  if (target.kind !== 'container') return [{ node, at: node, kind: 'resolve' }];
  const list = literalTokenList(arg);
  if (list.kind === 'dynamic') return [{ node, at: list.node, kind: 'resolve', dynamicList: true }];
  return list.elements.map((element): ResolutionUsage => ({
    node,
    at: element,
    kind: 'resolve',
    containerKey: target.containerKey,
    ...readToken(element, tokens),
  }));
}

function resolutionKind(expr: ts.Expression): 'resolve' | 'resolveAll' | 'resolveMany' | undefined {
  if (!TSContext.ts.isPropertyAccessExpression(expr)) return undefined;
  if (expr.name.text === 'resolve') return 'resolve';
  if (expr.name.text === 'resolveAll') return 'resolveAll';
  if (expr.name.text === 'resolveMany') return 'resolveMany';
  return undefined;
}

function classifyReceiver(expr: ts.Expression, checker: ts.TypeChecker, root: string): ReceiverTarget {
  const call = resolveConfigCall(expr, checker, root);
  if (call) return { kind: 'container', containerKey: containerKeyFor(call, root) };
  if (isNeoContainerType(checker.getTypeAtLocation(expr), checker)) return { kind: 'unknown' };
  return { kind: 'ignore' };
}

function resolveConfigCall(
  expr: ts.Expression,
  checker: ts.TypeChecker,
  root: string,
  depth = 0,
): ts.CallExpression | undefined {
  if (depth > 20) return undefined;
  const current = unwrap(expr);
  if (TSContext.ts.isCallExpression(current)) {
    // createScope() returns that defineBuilderConfig call, so the key stays the same
    // (packages/core/src/analyzer/shared/registrationGraph.ts:31), with or without the values a builder with
    // scopeInputs asks for. createScope?.() is followed the same way when the receiver is a Neo container.
    if (
      TSContext.ts.isPropertyAccessExpression(current.expression)
      && current.expression.name.text === 'createScope'
    ) {
      const receiver = current.expression.expression;
      const receiverCall = resolveConfigCall(receiver, checker, root, depth + 1);
      if (
        receiverCall !== undefined
        && isNeoContainerType(checker.getTypeAtLocation(receiver), checker)
      ) {
        return receiverCall;
      }
    }
    return resolveNeoMarker(checker, current) === 'defineBuilderConfig' ? current : undefined;
  }
  if (TSContext.ts.isConditionalExpression(current)) {
    const whenTrue = resolveConfigCall(current.whenTrue, checker, root, depth + 1);
    const whenFalse = resolveConfigCall(current.whenFalse, checker, root, depth + 1);
    if (!whenTrue || !whenFalse) return undefined;
    return containerKeyFor(whenTrue, root) === containerKeyFor(whenFalse, root) ? whenTrue : undefined;
  }
  if (TSContext.ts.isIdentifier(current)) {
    const next = initializerOf(current, checker);
    if (!next) return undefined;
    return resolveConfigCall(next, checker, root, depth + 1);
  }
  if (TSContext.ts.isPropertyAccessExpression(current)) {
    const next = propertyInitializer(current, checker);
    if (!next) return undefined;
    return resolveConfigCall(next, checker, root, depth + 1);
  }
  return undefined;
}

function unwrap(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    TSContext.ts.isParenthesizedExpression(current)
    || TSContext.ts.isAsExpression(current)
    || TSContext.ts.isSatisfiesExpression(current)
    || TSContext.ts.isTypeAssertionExpression(current)
    || TSContext.ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function initializerOf(node: ts.Identifier, checker: ts.TypeChecker): ts.Expression | undefined {
  const symbol = checker.getSymbolAtLocation(node);
  if (!symbol) return undefined;
  return expressionOfDeclaration(valueDeclaration(checker, symbol), checker);
}

function propertyInitializer(
  access: ts.PropertyAccessExpression,
  checker: ts.TypeChecker,
): ts.Expression | undefined {
  const symbol = checker.getSymbolAtLocation(access.name) ?? checker.getSymbolAtLocation(access);
  if (!symbol) return undefined;
  return expressionOfDeclaration(valueDeclaration(checker, symbol), checker);
}

function valueDeclaration(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Declaration | undefined {
  let current = symbol;
  for (let hop = 0; hop < 20; hop += 1) {
    if ((current.flags & TSContext.ts.SymbolFlags.Alias) === 0) break;
    current = checker.getAliasedSymbol(current);
  }
  return current.valueDeclaration ?? current.declarations?.[0];
}

function expressionOfDeclaration(
  declaration: ts.Declaration | undefined,
  checker: ts.TypeChecker,
): ts.Expression | undefined {
  if (!declaration) return undefined;
  // `: typeof X` names the container: the build follows X and trusts the annotation, whatever the initializer is.
  const annotated = typeQueryTarget(declaration);
  if (annotated) return annotated;
  if (TSContext.ts.isVariableDeclaration(declaration)) {
    if (!keepsInitializer(declaration, checker)) return undefined;
    return declaration.initializer;
  }
  if (TSContext.ts.isExportAssignment(declaration) && declaration.isExportEquals !== true) {
    return declaration.expression;
  }
  return undefined;
}

/**
 * The name `X` of a `typeof X` annotation on a variable, a parameter, a class property or a property signature. For
 * `typeof ns.container` it is the last name, which the checker resolves to the exported variable.
 */
function typeQueryTarget(declaration: ts.Declaration): ts.Identifier | undefined {
  if (
    !TSContext.ts.isVariableDeclaration(declaration)
    && !TSContext.ts.isParameter(declaration)
    && !TSContext.ts.isPropertyDeclaration(declaration)
    && !TSContext.ts.isPropertySignature(declaration)
  ) {
    return undefined;
  }
  const annotation = declaration.type;
  if (!annotation || !TSContext.ts.isTypeQueryNode(annotation)) return undefined;
  const name = annotation.exprName;
  return TSContext.ts.isQualifiedName(name) ? name.right : name;
}

/** `const`, or `let` / `var` that is never written after its initializer. */
function keepsInitializer(declaration: ts.VariableDeclaration, checker: ts.TypeChecker): boolean {
  const list = declaration.parent;
  if (!TSContext.ts.isVariableDeclarationList(list)) return false;
  if ((list.flags & TSContext.ts.NodeFlags.Const) !== 0) return true;
  if (!TSContext.ts.isIdentifier(declaration.name)) return false;
  const symbol = checker.getSymbolAtLocation(declaration.name);
  if (!symbol) return false;
  return !writtenAfterInitializer(symbol, declaration.name, declaration.getSourceFile(), checker);
}

function writtenAfterInitializer(
  symbol: ts.Symbol,
  name: ts.Identifier,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
): boolean {
  let written = false;
  const visit = (node: ts.Node): void => {
    if (written) return;
    if (node !== name && TSContext.ts.isIdentifier(node) && isAssignmentTarget(node)) {
      if (checker.getSymbolAtLocation(node) === symbol) written = true;
    }
    TSContext.ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return written;
}

function isAssignmentTarget(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (TSContext.ts.isBinaryExpression(parent) && parent.left === node) {
    const kind = parent.operatorToken.kind;
    return kind >= TSContext.ts.SyntaxKind.FirstAssignment
      && kind <= TSContext.ts.SyntaxKind.LastAssignment;
  }
  if (
    (TSContext.ts.isPrefixUnaryExpression(parent) || TSContext.ts.isPostfixUnaryExpression(parent))
    && parent.operand === node
  ) {
    return parent.operator === TSContext.ts.SyntaxKind.PlusPlusToken
      || parent.operator === TSContext.ts.SyntaxKind.MinusMinusToken;
  }
  return false;
}

function isNeoContainerType(
  type: ts.Type,
  checker: ts.TypeChecker,
  seen = new Set<ts.Type>(),
): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  const flags = TSContext.ts.TypeFlags;
  // The public TypeFlags enum has no Error member. An error type is Any.
  if ((type.flags & (flags.Any | flags.Unknown)) !== 0) return false;
  if (type.isUnion()) {
    const parts = type.types.filter((part) =>
      (part.flags & (flags.Undefined | flags.Null | flags.Void)) === 0,
    );
    return parts.length > 0 && parts.every((part) => isNeoContainerType(part, checker, seen));
  }
  // `BoundContainer<I, P>` is an intersection alias: its own name decides, its parts (`BoundCore`, `FullMembers`) are not container names.
  const aliasName = type.aliasSymbol?.getName();
  if (aliasName !== undefined && NEO_CONTAINER_NAMES.has(aliasName) && typeDeclaredByNeoSyringe(type, checker)) return true;
  if (type.isIntersection()) {
    return type.types.some((part) => isNeoContainerType(part, checker, seen));
  }
  const name = aliasName ?? type.getSymbol()?.getName();
  if (name === 'FactoryContext') return false;
  if (name && NEO_CONTAINER_NAMES.has(name)) return typeDeclaredByNeoSyringe(type, checker);
  const bases = type.getBaseTypes?.() ?? [];
  return bases.some((base) => isNeoContainerType(base, checker, seen));
}

function addView(
  config: ConfigGraph,
  allConfigs: Map<string, ConfigGraph>,
  single: Set<TokenId>,
  multi: Set<TokenId>,
  closedPrivate: Set<TokenId>,
  seen: Set<string>,
  lookup: ViewLookup | undefined,
): void {
  const mark = config.containerKey ?? `${config.sourceFile.fileName}:${config.node.getStart()}`;
  if (seen.has(mark)) return;
  seen.add(mark);
  for (const tokenId of config.localInjections.keys()) single.add(tokenId);
  if (config.multiInjections) {
    for (const tokenId of config.multiInjections.keys()) multi.add(tokenId);
  }
  if (config.legacyParentTokens) {
    for (const tokenId of config.legacyParentTokens) single.add(tokenId);
  }
  for (const ref of config.extendsRefs) {
    const partial = findNamedConfig(config, ref, allConfigs, 'partial', lookup);
    if (partial) addView(partial, allConfigs, single, multi, closedPrivate, seen, lookup);
  }
  if (config.type !== 'builder') return;
  const parent = config.useContainerRef
    ? findNamedConfig(config, config.useContainerRef, allConfigs, 'builder', lookup)
    : undefined;
  if (!parent) return;
  if (parent.optimizationMode === 'closed') {
    addClosedParent(parent, single, multi, closedPrivate);
    return;
  }
  addView(parent, allConfigs, single, multi, closedPrivate, seen, lookup);
}

/** A closed parent contributes its exported roots only. ADR006 lines 45-46. */
function addClosedParent(
  parent: ConfigGraph,
  single: Set<TokenId>,
  multi: Set<TokenId>,
  closedPrivate: Set<TokenId>,
): void {
  const roots = new Set(parent.publicRoots ?? []);
  const multiRoots = new Set(parent.publicMultiRoots ?? []);
  for (const tokenId of parent.localInjections.keys()) {
    if (roots.has(tokenId)) single.add(tokenId);
    else closedPrivate.add(tokenId);
  }
  if (!parent.multiInjections) return;
  for (const tokenId of parent.multiInjections.keys()) {
    if (multiRoots.has(tokenId)) multi.add(tokenId);
    else closedPrivate.add(tokenId);
  }
}

function findNamedConfig(
  from: ConfigGraph,
  name: string,
  allConfigs: Map<string, ConfigGraph>,
  type: ConfigType,
  lookup: ViewLookup | undefined,
): ConfigGraph | undefined {
  const sameFile = configsNamed(allConfigs, from.sourceFile.fileName, name, type);
  if (sameFile.length === 1) return sameFile[0];
  if (sameFile.length > 1) return nearestPrior(sameFile, from.node.getStart());
  if (lookup) {
    const viaSymbol = configBySymbol(from, name, allConfigs, type, lookup);
    if (viaSymbol) return viaSymbol;
  }
  const binding = importBinding(from.sourceFile, name);
  if (binding) {
    const file = fileForSpecifier(from.sourceFile, binding.specifier, allConfigs);
    if (!file) return undefined;
    const exportName = binding.exportName === 'default' ? DEFAULT_EXPORT_CONTAINER_NAME : binding.exportName;
    const imported = configsNamed(allConfigs, file, exportName, type);
    return imported.length === 1 ? imported[0] : undefined;
  }
  const global = [...allConfigs.values()].filter((config) => config.name === name && config.type === type);
  return global.length === 1 ? global[0] : undefined;
}

function configsNamed(
  allConfigs: Map<string, ConfigGraph>,
  fileName: string,
  name: string,
  type: ConfigType,
): ConfigGraph[] {
  const wanted = fileName.replace(/\\/g, '/');
  return [...allConfigs.values()].filter((config) =>
    config.sourceFile.fileName.replace(/\\/g, '/') === wanted
    && config.name === name
    && config.type === type,
  );
}

function nearestPrior(configs: ConfigGraph[], start: number): ConfigGraph | undefined {
  const prior = configs.filter((config) => config.node.getStart() < start);
  if (prior.length === 0) return undefined;
  return prior.reduce((best, config) => (config.node.getStart() > best.node.getStart() ? config : best));
}

function importBinding(
  sourceFile: ts.SourceFile,
  localName: string,
): { specifier: string; exportName: string } | undefined {
  for (const statement of sourceFile.statements) {
    if (!TSContext.ts.isImportDeclaration(statement)) continue;
    if (!TSContext.ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    if (clause.name?.text === localName) return { specifier, exportName: 'default' };
    const named = clause.namedBindings;
    if (!named || !TSContext.ts.isNamedImports(named)) continue;
    for (const element of named.elements) {
      if (element.isTypeOnly || element.name.text !== localName) continue;
      return { specifier, exportName: element.propertyName?.text ?? element.name.text };
    }
  }
  return undefined;
}

function fileForSpecifier(
  from: ts.SourceFile,
  specifier: string,
  allConfigs: Map<string, ConfigGraph>,
): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const dir = path.posix.dirname(from.fileName.replace(/\\/g, '/'));
  const joined = path.posix.normalize(path.posix.join(dir, specifier));
  const candidates = new Set([
    joined,
    `${joined}.ts`,
    `${joined}.tsx`,
    `${joined}.mts`,
    `${joined}.cts`,
    `${joined}/index.ts`,
    `${joined}/index.tsx`,
  ]);
  for (const config of allConfigs.values()) {
    const file = config.sourceFile.fileName.replace(/\\/g, '/');
    if (candidates.has(file)) return config.sourceFile.fileName;
  }
  return undefined;
}

function configBySymbol(
  from: ConfigGraph,
  name: string,
  allConfigs: Map<string, ConfigGraph>,
  type: ConfigType,
  { checker, root }: ViewLookup,
): ConfigGraph | undefined {
  const identifier = identifierNamed(from.sourceFile, name);
  if (!identifier) return undefined;
  const symbol = checker.getSymbolAtLocation(identifier);
  if (!symbol) return undefined;
  const expression = expressionOfDeclaration(valueDeclaration(checker, symbol), checker);
  if (!expression) return undefined;
  const call = configCallOf(expression, checker);
  if (!call) return undefined;
  const marker = type === 'builder' ? 'defineBuilderConfig' : 'definePartialConfig';
  if (resolveNeoMarker(checker, call) !== marker) return undefined;
  const config = allConfigs.get(containerKeyFor(call, root));
  if (!config || config.type !== type) return undefined;
  return config;
}

function configCallOf(
  expr: ts.Expression,
  checker: ts.TypeChecker,
  depth = 0,
): ts.CallExpression | undefined {
  if (depth > 20) return undefined;
  const current = unwrap(expr);
  if (TSContext.ts.isCallExpression(current)) {
    const marker = resolveNeoMarker(checker, current);
    if (marker === 'defineBuilderConfig' || marker === 'definePartialConfig') return current;
    return undefined;
  }
  if (TSContext.ts.isIdentifier(current)) {
    const followed = initializerOf(current, checker);
    if (!followed) return undefined;
    return configCallOf(followed, checker, depth + 1);
  }
  if (TSContext.ts.isPropertyAccessExpression(current)) {
    const followed = propertyInitializer(current, checker);
    if (!followed) return undefined;
    return configCallOf(followed, checker, depth + 1);
  }
  return undefined;
}

function identifierNamed(sourceFile: ts.SourceFile, name: string): ts.Identifier | undefined {
  let found: ts.Identifier | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (TSContext.ts.isIdentifier(node) && node.text === name) {
      found = node;
      return;
    }
    TSContext.ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** Name match is not enough: the declaration must come from `@djodjonx/neosyringe`. */
function typeDeclaredByNeoSyringe(type: ts.Type, checker: ts.TypeChecker): boolean {
  const alias = type.aliasSymbol;
  const symbol = type.getSymbol();
  if (alias && symbolFromNeoSyringe(checker, alias)) return true;
  if (symbol && symbol !== alias && symbolFromNeoSyringe(checker, symbol)) return true;
  return false;
}

function symbolFromNeoSyringe(checker: ts.TypeChecker, symbol: ts.Symbol): boolean {
  const seen = new Set<ts.Symbol>();
  let current: ts.Symbol | undefined = symbol;
  for (let hop = 0; current && hop < 20; hop += 1) {
    if (seen.has(current)) return false;
    seen.add(current);
    for (const decl of current.declarations ?? []) {
      if (moduleSpecifierText(decl) === NEO_SYRINGE_SPECIFIER) return true;
      if (packageNameOf(decl.getSourceFile().fileName) === NEO_SYRINGE_SPECIFIER) return true;
    }
    if ((current.flags & TSContext.ts.SymbolFlags.Alias) === 0) return false;
    const next = checker.getAliasedSymbol(current);
    if (!next || next === current) return false;
    current = next;
  }
  return false;
}

function moduleSpecifierText(decl: ts.Node): string | undefined {
  let current: ts.Node | undefined = decl;
  while (current) {
    if (TSContext.ts.isImportDeclaration(current) || TSContext.ts.isExportDeclaration(current)) {
      const specifier = current.moduleSpecifier;
      return specifier && TSContext.ts.isStringLiteral(specifier) ? specifier.text : undefined;
    }
    current = current.parent;
  }
  return undefined;
}

const packageNameByFile = new Map<string, string | undefined>();

function packageNameOf(fileName: string): string | undefined {
  const normalized = fileName.replace(/\\/g, '/');
  if (packageNameByFile.has(normalized)) return packageNameByFile.get(normalized);
  let dir = path.posix.dirname(normalized);
  const seen = new Set<string>();
  while (!seen.has(dir)) {
    seen.add(dir);
    try {
      const parsed = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { name?: unknown };
      const name = typeof parsed.name === 'string' ? parsed.name : undefined;
      packageNameByFile.set(normalized, name);
      return name;
    } catch {
      const parent = path.posix.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  packageNameByFile.set(normalized, undefined);
  return undefined;
}
