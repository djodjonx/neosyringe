import { readFileSync } from 'node:fs';
import path from 'node:path';
import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import type { NodeRef, Syntax } from '../../compiler';
import { assertAnalysisContext, type AnalysisContext } from '../../model/analysisContext';
import { NeoTokenError } from '../errors/NeoTokenError';
import { containerKeyFor } from '../shared/registrationGraph';
import { literalTokenList } from '../shared/literalTokenList';
import { NEO_SYRINGE_SPECIFIER, resolveNeoMarker } from '../shared/markerProvenance';
import { DEFAULT_EXPORT_CONTAINER_NAME } from '../shared/constants';
import { TokenResolverService } from '../shared/TokenResolverService';
import { child, children, isKind, parent as parentOf, textOfName } from '../shared/syntaxReads';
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
  const syntax = TSContext.syntax();
  const found: ResolutionUsage[] = [];
  const tokens = new TokenResolverService(checker, root);

  const visit = (node: ts.Node): void => {
    if (isKind<ts.CallExpression>(syntax, node, 'CallExpression')) {
      const marker = resolveNeoMarker(checker, node);
      if (marker === 'useInterface') {
        syntax.forEachChild(node, visit as (node: NodeRef) => void);
        return;
      }
      const callee = child<ts.Expression>(syntax, node, 'expression');
      const kind = resolutionKind(syntax, callee);
      if (kind) {
        const receiver = isKind<ts.PropertyAccessExpression>(syntax, callee, 'PropertyAccessExpression')
          ? child<ts.Expression>(syntax, callee, 'expression')
          : undefined;
        let target: ReceiverTarget = receiver ? classifyReceiver(syntax, receiver, checker, root) : { kind: 'ignore' };
        if (target.kind === 'ignore') return;
        if (kind === 'resolveMany') found.push(...manyUsages(syntax, node, target, tokens));
        else found.push(toUsage(syntax, node, kind, target, tokens));
      }
    }
    syntax.forEachChild(node, visit as (node: NodeRef) => void);
  };

  visit(sourceFile);
  return found;
}

/**
 * Local injections, partials in `extends`, parent containers, and legacy parent tokens.
 * Keyed by `containerKey`, not by the variable name. `expects` are not included.
 */
export function buildContainerTokenView(
  syntax: Syntax,
  config: ConfigGraph,
  allConfigs: Map<string, ConfigGraph>,
  lookup?: ViewLookup,
): ContainerTokenView {
  const view: ContainerTokenView = { single: new Set(), multi: new Set(), closedPrivate: new Set() };
  addView(syntax, config, allConfigs, view, new Set(), lookup);
  // The inputs of this container only: a scope input is not something a child reads from its parent.
  for (const input of config.scopeInputs ?? []) view.single.add(input.tokenId);
  return view;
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
  syntax: Syntax,
  node: ts.CallExpression,
  kind: 'resolve' | 'resolveAll',
  target: ReceiverTarget,
  tokens: TokenResolverService,
): ResolutionUsage {
  const arg = children<ts.Expression>(syntax, node, 'arguments')[0];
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
function manyUsages(
  syntax: Syntax,
  node: ts.CallExpression,
  target: ReceiverTarget,
  tokens: TokenResolverService,
): ResolutionUsage[] {
  const arg = children<ts.Expression>(syntax, node, 'arguments')[0];
  if (!arg) return [];
  if (target.kind !== 'container') return [{ node, at: node, kind: 'resolve' }];
  const list = literalTokenList(syntax, arg);
  if (list.kind === 'dynamic') return [{ node, at: list.node, kind: 'resolve', dynamicList: true }];
  return list.elements.map((element): ResolutionUsage => ({
    node,
    at: element,
    kind: 'resolve',
    containerKey: target.containerKey,
    ...readToken(element, tokens),
  }));
}

function resolutionKind(syntax: Syntax, expr: ts.Expression | undefined): 'resolve' | 'resolveAll' | 'resolveMany' | undefined {
  if (!isKind<ts.PropertyAccessExpression>(syntax, expr, 'PropertyAccessExpression')) return undefined;
  const name = child(syntax, expr, 'name');
  if (name !== undefined && syntax.literalTextOf(name) === 'resolve') return 'resolve';
  if (name !== undefined && syntax.literalTextOf(name) === 'resolveAll') return 'resolveAll';
  if (name !== undefined && syntax.literalTextOf(name) === 'resolveMany') return 'resolveMany';
  return undefined;
}

function classifyReceiver(syntax: Syntax, expr: ts.Expression, checker: ts.TypeChecker, root: string): ReceiverTarget {
  const call = resolveConfigCall(syntax, expr, checker, root);
  if (call) return { kind: 'container', containerKey: containerKeyFor(syntax, call, root) };
  if (isNeoContainerType(syntax, checker.getTypeAtLocation(expr), checker)) return { kind: 'unknown' };
  return { kind: 'ignore' };
}

function resolveConfigCall(
  syntax: Syntax,
  expr: ts.Expression,
  checker: ts.TypeChecker,
  root: string,
  depth = 0,
): ts.CallExpression | undefined {
  if (depth > 20) return undefined;
  const current = unwrap(syntax, expr);
  if (isKind<ts.CallExpression>(syntax, current, 'CallExpression')) {
    // createScope() returns that defineBuilderConfig call, so the key stays the same
    // (packages/core/src/analyzer/shared/registrationGraph.ts:31), with or without the values a builder with
    // scopeInputs asks for. createScope?.() is followed the same way when the receiver is a Neo container.
    const callee = child<ts.Expression>(syntax, current, 'expression');
    if (
      isKind<ts.PropertyAccessExpression>(syntax, callee, 'PropertyAccessExpression')
      && textOfName(syntax, child(syntax, callee, 'name')) === 'createScope'
    ) {
      const receiver = child<ts.Expression>(syntax, callee, 'expression')!;
      const receiverCall = resolveConfigCall(syntax, receiver, checker, root, depth + 1);
      if (
        receiverCall !== undefined
        && isNeoContainerType(syntax, checker.getTypeAtLocation(receiver), checker)
      ) {
        return receiverCall;
      }
    }
    return resolveNeoMarker(checker, current) === 'defineBuilderConfig' ? current : undefined;
  }
  if (syntax.is(current, 'ConditionalExpression')) {
    const whenTrue = resolveConfigCall(syntax, child<ts.Expression>(syntax, current, 'whenTrue')!, checker, root, depth + 1);
    const whenFalse = resolveConfigCall(syntax, child<ts.Expression>(syntax, current, 'whenFalse')!, checker, root, depth + 1);
    if (!whenTrue || !whenFalse) return undefined;
    return containerKeyFor(syntax, whenTrue, root) === containerKeyFor(syntax, whenFalse, root) ? whenTrue : undefined;
  }
  if (isKind<ts.Identifier>(syntax, current, 'Identifier')) {
    const next = initializerOf(syntax, current, checker);
    if (!next) return undefined;
    return resolveConfigCall(syntax, next, checker, root, depth + 1);
  }
  if (isKind<ts.PropertyAccessExpression>(syntax, current, 'PropertyAccessExpression')) {
    const next = propertyInitializer(syntax, current, checker);
    if (!next) return undefined;
    return resolveConfigCall(syntax, next, checker, root, depth + 1);
  }
  return undefined;
}

function unwrap(syntax: Syntax, expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    syntax.is(current, 'ParenthesizedExpression')
    || syntax.is(current, 'AsExpression')
    || syntax.is(current, 'SatisfiesExpression')
    || syntax.is(current, 'TypeAssertionExpression')
    || syntax.is(current, 'NonNullExpression')
  ) {
    current = child<ts.Expression>(syntax, current, 'expression')!;
  }
  return current;
}

function initializerOf(syntax: Syntax, node: ts.Identifier, checker: ts.TypeChecker): ts.Expression | undefined {
  const symbol = checker.getSymbolAtLocation(node);
  if (!symbol) return undefined;
  return expressionOfDeclaration(syntax, valueDeclaration(checker, symbol), checker);
}

function propertyInitializer(
  syntax: Syntax,
  access: ts.PropertyAccessExpression,
  checker: ts.TypeChecker,
): ts.Expression | undefined {
  const symbol = checker.getSymbolAtLocation(child(syntax, access, 'name')!) ?? checker.getSymbolAtLocation(access);
  if (!symbol) return undefined;
  return expressionOfDeclaration(syntax, valueDeclaration(checker, symbol), checker);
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
  syntax: Syntax,
  declaration: ts.Declaration | undefined,
  checker: ts.TypeChecker,
): ts.Expression | undefined {
  if (!declaration) return undefined;
  // `: typeof X` names the container: the build follows X and trusts the annotation, whatever the initializer is.
  const annotated = typeQueryTarget(syntax, declaration);
  if (annotated) return annotated;
  if (isKind<ts.VariableDeclaration>(syntax, declaration, 'VariableDeclaration')) {
    if (!keepsInitializer(syntax, declaration, checker)) return undefined;
    return child<ts.Expression>(syntax, declaration, 'initializer');
  }
  if (syntax.is(declaration, 'ExportAssignment') && !syntax.hasFact(declaration, 'isExportEquals')) {
    return child<ts.Expression>(syntax, declaration, 'expression');
  }
  return undefined;
}

/**
 * The name `X` of a `typeof X` annotation on a variable, a parameter, a class property or a property signature. For
 * `typeof ns.container` it is the last name, which the checker resolves to the exported variable.
 */
function typeQueryTarget(syntax: Syntax, declaration: ts.Declaration): ts.Identifier | undefined {
  if (
    !syntax.is(declaration, 'VariableDeclaration')
    && !syntax.is(declaration, 'Parameter')
    && !syntax.is(declaration, 'PropertyDeclaration')
    && !syntax.is(declaration, 'PropertySignature')
  ) {
    return undefined;
  }
  const annotation = child(syntax, declaration, 'type');
  if (!annotation || !syntax.is(annotation, 'TypeQuery')) return undefined;
  const name = child<ts.EntityName>(syntax, annotation, 'exprName')!;
  return syntax.is(name, 'QualifiedName') ? child<ts.Identifier>(syntax, name, 'right') : (name as ts.Identifier);
}

/** `const`, or `let` / `var` that is never written after its initializer. */
function keepsInitializer(syntax: Syntax, declaration: ts.VariableDeclaration, checker: ts.TypeChecker): boolean {
  const list = parentOf(syntax, declaration);
  if (list === undefined || !syntax.is(list, 'VariableDeclarationList')) return false;
  if (syntax.hasFact(list, 'isConst')) return true;
  const name = child<ts.BindingName>(syntax, declaration, 'name');
  if (!isKind<ts.Identifier>(syntax, name, 'Identifier')) return false;
  const symbol = checker.getSymbolAtLocation(name);
  if (!symbol) return false;
  return !writtenAfterInitializer(syntax, symbol, name, syntax.sourceFileOf(declaration) as ts.SourceFile, checker);
}

function writtenAfterInitializer(
  syntax: Syntax,
  symbol: ts.Symbol,
  name: ts.Identifier,
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
): boolean {
  let written = false;
  const visit = (node: ts.Node): void => {
    if (written) return;
    if (node !== name && isKind<ts.Identifier>(syntax, node, 'Identifier') && isAssignmentTarget(syntax, node)) {
      if (checker.getSymbolAtLocation(node) === symbol) written = true;
    }
    syntax.forEachChild(node, visit as (node: NodeRef) => void);
  };
  visit(sourceFile);
  return written;
}

function isAssignmentTarget(syntax: Syntax, node: ts.Identifier): boolean {
  const container = parentOf(syntax, node)!;
  if (syntax.is(container, 'BinaryExpression') && child(syntax, container, 'left') === node) {
    return syntax.hasFact(child(syntax, container, 'operatorToken')!, 'isAssignmentOperator');
  }
  if (
    (syntax.is(container, 'PrefixUnaryExpression') || syntax.is(container, 'PostfixUnaryExpression'))
    && child(syntax, container, 'operand') === node
  ) {
    const operator = syntax.tokenOf(container);
    return operator === 'PlusPlusToken' || operator === 'MinusMinusToken';
  }
  return false;
}

function isNeoContainerType(
  syntax: Syntax,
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
    return parts.length > 0 && parts.every((part) => isNeoContainerType(syntax, part, checker, seen));
  }
  // `BoundContainer<I, P>` is an intersection alias: its own name decides, its parts (`BoundCore`, `FullMembers`) are not container names.
  const aliasName = type.aliasSymbol?.getName();
  if (aliasName !== undefined && NEO_CONTAINER_NAMES.has(aliasName) && typeDeclaredByNeoSyringe(syntax, type, checker)) return true;
  if (type.isIntersection()) {
    return type.types.some((part) => isNeoContainerType(syntax, part, checker, seen));
  }
  const name = aliasName ?? type.getSymbol()?.getName();
  if (name === 'FactoryContext') return false;
  if (name && NEO_CONTAINER_NAMES.has(name)) return typeDeclaredByNeoSyringe(syntax, type, checker);
  const bases = type.getBaseTypes?.() ?? [];
  return bases.some((base) => isNeoContainerType(syntax, base, checker, seen));
}

function addView(
  syntax: Syntax,
  config: ConfigGraph,
  allConfigs: Map<string, ConfigGraph>,
  view: ContainerTokenView,
  seen: Set<string>,
  lookup: ViewLookup | undefined,
): void {
  const { single, multi, closedPrivate } = view;
  const mark = config.containerKey ?? `${syntax.fileNameOf(config.sourceFile)}:${syntax.spanOf(config.node).start}`;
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
    const partial = findNamedConfig(syntax, config, { name: ref, type: 'partial' }, allConfigs, lookup);
    if (partial) addView(syntax, partial, allConfigs, view, seen, lookup);
  }
  if (config.type !== 'builder') return;
  const parent = config.useContainerRef
    ? findNamedConfig(syntax, config, { name: config.useContainerRef, type: 'builder' }, allConfigs, lookup)
    : undefined;
  if (!parent) return;
  if (parent.optimizationMode === 'closed') {
    addClosedParent(parent, single, multi, closedPrivate);
    return;
  }
  addView(syntax, parent, allConfigs, view, seen, lookup);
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

/** The config a name refers to: the name written in the source, and the kind of config it must be. */
interface NamedConfigQuery {
  name: string;
  type: ConfigType;
}

function findNamedConfig(
  syntax: Syntax,
  from: ConfigGraph,
  { name, type }: NamedConfigQuery,
  allConfigs: Map<string, ConfigGraph>,
  lookup: ViewLookup | undefined,
): ConfigGraph | undefined {
  const sameFile = configsNamed(syntax, allConfigs, syntax.fileNameOf(from.sourceFile), name, type);
  if (sameFile.length === 1) return sameFile[0];
  if (sameFile.length > 1) return nearestPrior(syntax, sameFile, syntax.spanOf(from.node).start);
  if (lookup) {
    const viaSymbol = configBySymbol(syntax, from, { name, type }, allConfigs, lookup);
    if (viaSymbol) return viaSymbol;
  }
  const binding = importBinding(syntax, from.sourceFile, name);
  if (binding) {
    const file = fileForSpecifier(syntax, from.sourceFile, binding.specifier, allConfigs);
    if (!file) return undefined;
    const exportName = binding.exportName === 'default' ? DEFAULT_EXPORT_CONTAINER_NAME : binding.exportName;
    const imported = configsNamed(syntax, allConfigs, file, exportName, type);
    return imported.length === 1 ? imported[0] : undefined;
  }
  const global = [...allConfigs.values()].filter((config) => config.name === name && config.type === type);
  return global.length === 1 ? global[0] : undefined;
}

function configsNamed(
  syntax: Syntax,
  allConfigs: Map<string, ConfigGraph>,
  fileName: string,
  name: string,
  type: ConfigType,
): ConfigGraph[] {
  const wanted = fileName.replace(/\\/g, '/');
  return [...allConfigs.values()].filter((config) =>
    syntax.fileNameOf(config.sourceFile).replace(/\\/g, '/') === wanted
    && config.name === name
    && config.type === type,
  );
}

function nearestPrior(syntax: Syntax, configs: ConfigGraph[], start: number): ConfigGraph | undefined {
  const startOf = (config: ConfigGraph): number => syntax.spanOf(config.node).start;
  const prior = configs.filter((config) => startOf(config) < start);
  if (prior.length === 0) return undefined;
  return prior.reduce((best, config) => (startOf(config) > startOf(best) ? config : best));
}

function importBinding(
  syntax: Syntax,
  sourceFile: ts.SourceFile,
  localName: string,
): { specifier: string; exportName: string } | undefined {
  for (const statement of children(syntax, sourceFile, 'statements')) {
    if (!syntax.is(statement, 'ImportDeclaration')) continue;
    const moduleSpecifier = child(syntax, statement, 'moduleSpecifier');
    if (moduleSpecifier === undefined || !syntax.is(moduleSpecifier, 'StringLiteral')) continue;
    const specifier = textOfName(syntax, moduleSpecifier);
    const clause = child(syntax, statement, 'importClause');
    if (!clause || syntax.hasFact(clause, 'isTypeOnly')) continue;
    const defaultName = child(syntax, clause, 'name');
    if (defaultName !== undefined && syntax.literalTextOf(defaultName) === localName) return { specifier, exportName: 'default' };
    const named = child(syntax, clause, 'namedBindings');
    if (!named || !syntax.is(named, 'NamedImports')) continue;
    for (const element of children(syntax, named, 'elements')) {
      const elementName = child(syntax, element, 'name');
      if (syntax.hasFact(element, 'isTypeOnly') || textOfName(syntax, elementName) !== localName) continue;
      const propertyName = child(syntax, element, 'propertyName');
      const exported = propertyName === undefined ? undefined : syntax.literalTextOf(propertyName);
      return { specifier, exportName: exported ?? textOfName(syntax, elementName) };
    }
  }
  return undefined;
}

function fileForSpecifier(
  syntax: Syntax,
  from: ts.SourceFile,
  specifier: string,
  allConfigs: Map<string, ConfigGraph>,
): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const dir = path.posix.dirname(syntax.fileNameOf(from).replace(/\\/g, '/'));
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
    const file = syntax.fileNameOf(config.sourceFile).replace(/\\/g, '/');
    if (candidates.has(file)) return syntax.fileNameOf(config.sourceFile);
  }
  return undefined;
}

function configBySymbol(
  syntax: Syntax,
  from: ConfigGraph,
  { name, type }: NamedConfigQuery,
  allConfigs: Map<string, ConfigGraph>,
  { checker, root }: ViewLookup,
): ConfigGraph | undefined {
  const identifier = identifierNamed(syntax, from.sourceFile, name);
  if (!identifier) return undefined;
  const symbol = checker.getSymbolAtLocation(identifier);
  if (!symbol) return undefined;
  const expression = expressionOfDeclaration(syntax, valueDeclaration(checker, symbol), checker);
  if (!expression) return undefined;
  const call = configCallOf(syntax, expression, checker);
  if (!call) return undefined;
  const marker = type === 'builder' ? 'defineBuilderConfig' : 'definePartialConfig';
  if (resolveNeoMarker(checker, call) !== marker) return undefined;
  const config = allConfigs.get(containerKeyFor(syntax, call, root));
  if (!config || config.type !== type) return undefined;
  return config;
}

function configCallOf(
  syntax: Syntax,
  expr: ts.Expression,
  checker: ts.TypeChecker,
  depth = 0,
): ts.CallExpression | undefined {
  if (depth > 20) return undefined;
  const current = unwrap(syntax, expr);
  if (isKind<ts.CallExpression>(syntax, current, 'CallExpression')) {
    const marker = resolveNeoMarker(checker, current);
    if (marker === 'defineBuilderConfig' || marker === 'definePartialConfig') return current;
    return undefined;
  }
  if (isKind<ts.Identifier>(syntax, current, 'Identifier')) {
    const followed = initializerOf(syntax, current, checker);
    if (!followed) return undefined;
    return configCallOf(syntax, followed, checker, depth + 1);
  }
  if (isKind<ts.PropertyAccessExpression>(syntax, current, 'PropertyAccessExpression')) {
    const followed = propertyInitializer(syntax, current, checker);
    if (!followed) return undefined;
    return configCallOf(syntax, followed, checker, depth + 1);
  }
  return undefined;
}

function identifierNamed(syntax: Syntax, sourceFile: ts.SourceFile, name: string): ts.Identifier | undefined {
  let found: ts.Identifier | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (isKind<ts.Identifier>(syntax, node, 'Identifier') && syntax.literalTextOf(node) === name) {
      found = node;
      return;
    }
    syntax.forEachChild(node, visit as (node: NodeRef) => void);
  };
  visit(sourceFile);
  return found;
}

/** Name match is not enough: the declaration must come from `@djodjonx/neosyringe`. */
function typeDeclaredByNeoSyringe(syntax: Syntax, type: ts.Type, checker: ts.TypeChecker): boolean {
  const alias = type.aliasSymbol;
  const symbol = type.getSymbol();
  if (alias && symbolFromNeoSyringe(syntax, checker, alias)) return true;
  if (symbol && symbol !== alias && symbolFromNeoSyringe(syntax, checker, symbol)) return true;
  return false;
}

function symbolFromNeoSyringe(syntax: Syntax, checker: ts.TypeChecker, symbol: ts.Symbol): boolean {
  const seen = new Set<ts.Symbol>();
  let current: ts.Symbol | undefined = symbol;
  for (let hop = 0; current && hop < 20; hop += 1) {
    if (seen.has(current)) return false;
    seen.add(current);
    for (const decl of current.declarations ?? []) {
      if (moduleSpecifierText(syntax, decl) === NEO_SYRINGE_SPECIFIER) return true;
      if (packageNameOf(syntax.fileNameOf(syntax.sourceFileOf(decl))) === NEO_SYRINGE_SPECIFIER) return true;
    }
    if ((current.flags & TSContext.ts.SymbolFlags.Alias) === 0) return false;
    const next = checker.getAliasedSymbol(current);
    if (!next || next === current) return false;
    current = next;
  }
  return false;
}

function moduleSpecifierText(syntax: Syntax, decl: ts.Node): string | undefined {
  let current: ts.Node | undefined = decl;
  while (current) {
    if (syntax.is(current, 'ImportDeclaration') || syntax.is(current, 'ExportDeclaration')) {
      const specifier = child(syntax, current, 'moduleSpecifier');
      return specifier && syntax.is(specifier, 'StringLiteral') ? syntax.literalTextOf(specifier) : undefined;
    }
    current = parentOf<ts.Node>(syntax, current);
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
