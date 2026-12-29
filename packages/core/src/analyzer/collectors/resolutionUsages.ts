import path from 'node:path';
import type * as ts from 'typescript';
import type { NodeRef, Syntax, SourceFileRef } from '../../compiler';
import { assertAnalysisContext, type AnalysisContext } from '../../model/analysisContext';
import { NeoTokenError, readingAt } from '../errors/NeoTokenError';
import { containerKeyFor } from '../shared/registrationGraph';
import { literalTokenList } from '../shared/literalTokenList';
import { NEO_SYRINGE_SPECIFIER, resolveNeoMarkerOf } from '../shared/markerProvenance';
import { DEFAULT_EXPORT_CONTAINER_NAME } from '../shared/constants';
import { TokenResolverService } from '../shared/TokenResolverService';
import type { PartialReach } from '../resolvers/TokenResolver';
import { child, children, parent as parentOf, textOfName } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import type { ConfigGraph, ConfigType, TokenId } from '../types';
import type { Semantics, SymbolRef, TypeRef } from '../../compiler';
import { declarationNodes, valueDeclarationNode, type InjectionInfo } from '../shared/plainFacts';
import { readText } from '../../model/mappedFiles';

/**
 * One `resolve` / `resolveAll` call, or one token of a `resolveMany` call. `useInterface` is not a usage.
 *
 * `node` is the call. `at` is where a diagnostic about this usage points: the call for `resolve` and `resolveAll`,
 * the element for a token of a literal `resolveMany` list, the list for a `resolveMany` list that is not literal.
 * A `resolveMany` token is a `resolve` usage; an empty literal list makes none.
 *
 * `override` is a token of `override` or of a literal `overrideMany` entry on a known container, at the call or at the
 * token of the entry. Only its spelling is checked.
 */
export interface ResolutionUsage {
  node: ts.CallExpression;
  at: ts.Node;
  kind: 'resolve' | 'resolveAll' | 'override';
  containerKey?: string;
  tokenId?: string;
  /** The token is an interface token the build cannot follow to its `useInterface<T>()` call: refused, at the token. */
  refused?: NeoTokenError;
  /** The expression that names the token. Absent on a call with no argument and on a receiver that is not a known container. */
  written?: ts.Expression;
  /** A `resolveMany` list the analyzer cannot read: no token is known, and `at` is the part that is not literal. */
  dynamicList?: true;
}

/**
 * How a token is written where it is registered or used: by its class, or by `useInterface<T>()`. Both are one token id of two
 * keys, the constructor and the interface key: the built container answers the other one too, when it can name the class.
 */
export type TokenSpelling = 'class' | 'interface';

function isGenericClass(semantics: Semantics, type: TypeRef): boolean {
  const symbol = semantics.symbolOfType(type);
  return symbol !== undefined && semantics.symbolIs(symbol, 'class') && semantics.typeArgumentsOf(type).length > 0;
}

/** The spelling of an expression that names a class with type parameters. `undefined` for any other token. */
export function genericSpellingOf(
  reads: { syntax: Syntax; semantics: Semantics; tokens: TokenResolverService },
  expression: ts.Expression,
): TokenSpelling | undefined {
  const { syntax, semantics, tokens } = reads;
  const value = tokens.resolveToInitializer(expression) ?? expression;
  if (tokens.isUseInterfaceCall(value)) {
    const [typeArgument] = children(syntax, value, 'typeArguments');
    return typeArgument !== undefined && isGenericClass(semantics, semantics.typeFromTypeNode(typeArgument)) ? 'interface' : undefined;
  }
  const [construct] = semantics.signaturesOf(semantics.typeAt(expression), 'construct');
  return construct !== undefined && isGenericClass(semantics, semantics.returnTypeOf(construct)) ? 'class' : undefined;
}

/** What a lookup of a named container reads through the program: the semantics, and the root its keys are measured from. */
export interface ViewLookup {
  semantics: Semantics;
  root: string;
}

/** Tokens visible to one container, split the way resolve and resolveAll are. */
export interface ContainerTokenView {
  single: Set<TokenId>;
  multi: Set<TokenId>;
  /** Registered on a closed ancestor, outside its exported roots. */
  closedPrivate: Set<TokenId>;
  /** How the registrations of `single` and of `multi` write each token. A token of no registration has no entry. */
  spellings: { single: Map<TokenId, Set<TokenSpelling>>; multi: Map<TokenId, Set<TokenSpelling>> };
}

type ReceiverTarget =
  | { kind: 'container'; containerKey: string }
  | { kind: 'unknown' }
  | { kind: 'ignore' };

const NEO_CONTAINER_NAMES = new Set(['Container', 'CoreContainer', 'AsyncContainer', 'ContainerFor', 'ContainerTemplate', 'BoundContainer']);

/** True when the text calls `resolve`, `resolveAll`, `resolveMany`, `override` or `overrideMany`, including `resolve<T>(`. */
export function textCallsResolve(text: string): boolean {
  return /\.(resolve(All|Many)?|override(Many)?)\s*[<(]/.test(text);
}

/**
 * `resolve` / `resolveAll` calls in one file, and the tokens of `resolveMany`, `override` and `overrideMany` calls.
 * A receiver that is not a NeoSyringe container is omitted (`ignore`).
 * The public `collectResolutionUsages` of a classic checker is in the bindings.
 */
export function collectResolutionUsagesWith(
  sourceFile: SourceFileRef,
  semantics: Semantics,
  context: AnalysisContext,
  /** The syntax of the view the file comes from. */
  syntax: Syntax,
): ResolutionUsage[] {
  assertAnalysisContext(context);
  const { root } = context;
  const found: ResolutionUsage[] = [];
  const tokens = TokenResolverService.of(semantics, root, undefined, { syntax });

  const visit = (node: NodeRef): void => {
    if (isKind(syntax, node, 'CallExpression')) {
      const marker = resolveNeoMarkerOf(syntax, semantics, node);
      if (marker === 'useInterface') {
        syntax.forEachChild(node, visit);
        return;
      }
      const callee = child<ts.Expression>(syntax, node, 'expression');
      const kind = resolutionKind(syntax, callee);
      const receiver = isKind(syntax, callee, 'PropertyAccessExpression')
        ? child<ts.Expression>(syntax, callee, 'expression')
        : undefined;
      if (kind) {
        let target: ReceiverTarget = receiver ? classifyReceiver(syntax, receiver, semantics, root) : { kind: 'ignore' };
        if (target.kind === 'ignore') return;
        if (kind === 'resolveMany') found.push(...manyUsages(syntax, node, target, tokens));
        else found.push(toUsage(syntax, node, kind, target, tokens));
      } else if (receiver) {
        // Its arguments are walked below: a factory of an override may resolve.
        const name = textOfName(syntax, child(syntax, callee!, 'name'));
        if (name === 'override' || name === 'overrideMany') {
          found.push(...overrideUsages(syntax, node, name, classifyReceiver(syntax, receiver, semantics, root), tokens));
        }
      }
    }
    syntax.forEachChild(node, visit);
  };

  visit(sourceFile);
  return found;
}

/**
 * Local injections, partials in `extends`, parent containers, and legacy parent tokens.
 * Keyed by `containerKey`, not by the variable name. `expects` are not included.
 * `listedOnly` reads the partials a builder lists, and none that a partial extends.
 */
export function buildContainerTokenView(
  syntax: Syntax,
  config: ConfigGraph,
  allConfigs: Map<string, ConfigGraph>,
  lookup?: ViewLookup & PartialReach,
): ContainerTokenView {
  const view: ContainerTokenView = {
    single: new Set(),
    multi: new Set(),
    closedPrivate: new Set(),
    spellings: { single: new Map(), multi: new Map() },
  };
  addView(config, { syntax, allConfigs, lookup, view, seen: new Set() });
  // The inputs of this container only: a scope input is not something a child reads from its parent.
  for (const input of config.scopeInputs ?? []) {
    view.single.add(input.tokenId);
    // A scope input is a `useInterface<T>()` or a `useProperty` token: a class is refused there.
    spell(view.spellings.single, input.tokenId, 'interface');
  }
  return view;
}

/**
 * The token an expression names, or `undefined` when it names none the analyzer knows. An interface token the build
 * cannot follow is not "none": it comes back as `refused`, and the usage reports it.
 */
export function readToken(expression: ts.Expression, tokens: TokenResolverService): Pick<ResolutionUsage, 'tokenId' | 'refused'> {
  try {
    return { tokenId: readingAt(expression, () => tokens.resolveTokenId(expression)) ?? undefined };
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
  const read = arg && target.kind === 'container' ? { written: arg, ...readToken(arg, tokens) } : {};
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
  const arg = firstArgument(syntax, node);
  if (!arg) return [];
  if (target.kind !== 'container') return [{ node, at: node, kind: 'resolve' }];
  const list = literalTokenList(syntax, arg);
  if (list.kind === 'dynamic') return [{ node, at: list.node, kind: 'resolve', dynamicList: true }];
  return list.elements.map((element): ResolutionUsage => ({
    node,
    at: element,
    kind: 'resolve',
    containerKey: target.containerKey,
    written: element,
    ...readToken(element, tokens),
  }));
}

/**
 * The tokens of one `override` or `overrideMany` call on a known container. Any other receiver, a list that is not
 * literal and an entry that is not an array literal give none.
 */
function overrideUsages(
  syntax: Syntax,
  node: ts.CallExpression,
  name: 'override' | 'overrideMany',
  target: ReceiverTarget,
  tokens: TokenResolverService,
): ResolutionUsage[] {
  if (target.kind !== 'container') return [];
  const arg = firstArgument(syntax, node);
  if (!arg) return [];
  const usage = (written: ts.Expression, at: ts.Node): ResolutionUsage =>
    ({ node, at, kind: 'override', containerKey: target.containerKey, written, ...readToken(written, tokens) });
  if (name === 'override') return [usage(arg, node)];
  const elementsOf = (list: ts.Expression): readonly ts.Expression[] => {
    const read = literalTokenList(syntax, list);
    return read.kind === 'literal' ? read.elements : [];
  };
  return elementsOf(arg).flatMap((entry) => elementsOf(entry).slice(0, 1).map((token) => usage(token, token)));
}

function firstArgument(syntax: Syntax, node: ts.CallExpression): ts.Expression | undefined {
  return children<ts.Expression>(syntax, node, 'arguments')[0];
}

export function resolutionKind(syntax: Syntax, expr: ts.Expression | undefined): 'resolve' | 'resolveAll' | 'resolveMany' | undefined {
  if (!isKind(syntax, expr, 'PropertyAccessExpression')) return undefined;
  const name = child(syntax, expr, 'name');
  if (name !== undefined && syntax.literalTextOf(name) === 'resolve') return 'resolve';
  if (name !== undefined && syntax.literalTextOf(name) === 'resolveAll') return 'resolveAll';
  if (name !== undefined && syntax.literalTextOf(name) === 'resolveMany') return 'resolveMany';
  return undefined;
}

function classifyReceiver(syntax: Syntax, expr: ts.Expression, semantics: Semantics, root: string): ReceiverTarget {
  const call = resolveConfigCall(syntax, expr, semantics, root);
  if (call) return { kind: 'container', containerKey: containerKeyFor(syntax, call, root) };
  if (isNeoContainerType(syntax, semantics.typeAt(expr), semantics)) return { kind: 'unknown' };
  return { kind: 'ignore' };
}

function resolveConfigCall(
  syntax: Syntax,
  expr: ts.Expression,
  semantics: Semantics,
  root: string,
  depth = 0,
): ts.CallExpression | undefined {
  if (depth > 20) return undefined;
  const current = unwrap(syntax, expr);
  if (isKind(syntax, current, 'CallExpression')) {
    // createScope() returns that defineBuilderConfig call, so the key stays the same
    // (packages/core/src/analyzer/shared/registrationGraph.ts:31), with or without the values a builder with
    // scopeInputs asks for. createScope?.() is followed the same way when the receiver is a Neo container.
    const callee = child<ts.Expression>(syntax, current, 'expression');
    if (
      isKind(syntax, callee, 'PropertyAccessExpression')
      && textOfName(syntax, child(syntax, callee, 'name')) === 'createScope'
    ) {
      const receiver = child<ts.Expression>(syntax, callee, 'expression')!;
      const receiverCall = resolveConfigCall(syntax, receiver, semantics, root, depth + 1);
      if (
        receiverCall !== undefined
        && isNeoContainerType(syntax, semantics.typeAt(receiver), semantics)
      ) {
        return receiverCall;
      }
    }
    return resolveNeoMarkerOf(syntax, semantics, current) === 'defineBuilderConfig' ? current : undefined;
  }
  if (syntax.is(current, 'ConditionalExpression')) {
    const whenTrue = resolveConfigCall(syntax, child<ts.Expression>(syntax, current, 'whenTrue')!, semantics, root, depth + 1);
    const whenFalse = resolveConfigCall(syntax, child<ts.Expression>(syntax, current, 'whenFalse')!, semantics, root, depth + 1);
    if (!whenTrue || !whenFalse) return undefined;
    return containerKeyFor(syntax, whenTrue, root) === containerKeyFor(syntax, whenFalse, root) ? whenTrue : undefined;
  }
  if (isKind(syntax, current, 'Identifier')) {
    const next = initializerOf(syntax, current, semantics);
    if (!next) return undefined;
    return resolveConfigCall(syntax, next, semantics, root, depth + 1);
  }
  if (isKind(syntax, current, 'PropertyAccessExpression')) {
    const next = propertyInitializer(syntax, current, semantics);
    if (!next) return undefined;
    return resolveConfigCall(syntax, next, semantics, root, depth + 1);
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

function initializerOf(syntax: Syntax, node: ts.Identifier, semantics: Semantics): ts.Expression | undefined {
  const symbol = semantics.symbolAt(node);
  if (!symbol) return undefined;
  return expressionOfDeclaration(syntax, valueDeclaration(semantics, symbol), semantics);
}

function propertyInitializer(
  syntax: Syntax,
  access: ts.PropertyAccessExpression,
  semantics: Semantics,
): ts.Expression | undefined {
  const symbol = semantics.symbolAt(child(syntax, access, 'name')!) ?? semantics.symbolAt(access);
  if (!symbol) return undefined;
  return expressionOfDeclaration(syntax, valueDeclaration(semantics, symbol), semantics);
}

function valueDeclaration(semantics: Semantics, symbol: SymbolRef): ts.Declaration | undefined {
  let current = symbol;
  for (let hop = 0; hop < 20; hop += 1) {
    if (!semantics.symbolIs(current, 'alias')) break;
    current = semantics.aliasedSymbol(current);
  }
  return valueDeclarationNode(semantics, current) ?? declarationNodes(semantics, current)[0];
}

function expressionOfDeclaration(
  syntax: Syntax,
  declaration: ts.Declaration | undefined,
  semantics: Semantics,
): ts.Expression | undefined {
  if (!declaration) return undefined;
  // `: typeof X` names the container: the build follows X and trusts the annotation, whatever the initializer is.
  const annotated = typeQueryTarget(syntax, declaration);
  if (annotated) return annotated;
  if (isKind(syntax, declaration, 'VariableDeclaration')) {
    if (!keepsInitializer(syntax, declaration, semantics)) return undefined;
    return child<ts.Expression>(syntax, declaration, 'initializer');
  }
  if (syntax.is(declaration, 'ExportAssignment') && !syntax.hasFact(declaration, 'isExportEquals')) {
    return child<ts.Expression>(syntax, declaration, 'expression');
  }
  return undefined;
}

/**
 * The name `X` of a `typeof X` annotation on a variable, a parameter, a class property or a property signature. For
 * `typeof ns.container` it is the last name, which the semantics resolves to the exported variable.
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
  return isKind(syntax, name, 'QualifiedName') ? child<ts.Identifier>(syntax, name, 'right') : name;
}

/** `const`, or `let` / `var` that is never written after its initializer. */
function keepsInitializer(syntax: Syntax, declaration: ts.VariableDeclaration, semantics: Semantics): boolean {
  const list = parentOf(syntax, declaration);
  if (list === undefined || !syntax.is(list, 'VariableDeclarationList')) return false;
  if (syntax.hasFact(list, 'isConst')) return true;
  const name = child<ts.BindingName>(syntax, declaration, 'name');
  if (!isKind(syntax, name, 'Identifier')) return false;
  const symbol = semantics.symbolAt(name);
  if (!symbol) return false;
  return !writtenAfterInitializer(syntax, symbol, name, syntax.sourceFileOf(declaration), semantics);
}

function writtenAfterInitializer(
  syntax: Syntax,
  symbol: SymbolRef,
  name: ts.Identifier,
  sourceFile: SourceFileRef,
  semantics: Semantics,
): boolean {
  let written = false;
  const visit = (node: NodeRef): void => {
    if (written) return;
    if (node !== name && isKind(syntax, node, 'Identifier') && isAssignmentTarget(syntax, node)) {
      if (semantics.symbolAt(node) === symbol) written = true;
    }
    syntax.forEachChild(node, visit);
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

/** A receiver that resolves tokens: a container, a factory context, or a value the types say nothing about. */
export function mayResolveTokens(syntax: Syntax, type: TypeRef, semantics: Semantics): boolean {
  if (semantics.typeIs(type, 'any') || isNeoContainerType(syntax, type, semantics)) return true;
  const symbol = semantics.symbolOfType(type);
  return symbol !== undefined && semantics.nameOf(symbol) === 'FactoryContext' && typeDeclaredByNeoSyringe(syntax, type, semantics);
}

/** The read a function taken off a container or a factory context makes, as in `({ resolve }) => resolve(Foo)`. */
export function detachedResolutionKind(syntax: Syntax, type: TypeRef, semantics: Semantics): 'resolve' | 'resolveAll' | 'resolveMany' | undefined {
  const symbol = semantics.symbolOfType(type);
  const name = symbol === undefined ? undefined : semantics.nameOf(symbol);
  if (name !== 'resolve' && name !== 'resolveAll' && name !== 'resolveMany') return undefined;
  return typeDeclaredByNeoSyringe(syntax, type, semantics) ? name : undefined;
}

function isNeoContainerType(
  syntax: Syntax,
  type: TypeRef,
  semantics: Semantics,
  seen = new Set<TypeRef>(),
): boolean {
  if (seen.has(type)) return false;
  seen.add(type);
  // The compiler has no fact for an error type. An error type is Any.
  if (semantics.typeIs(type, 'any') || semantics.typeIs(type, 'unknown')) return false;
  if (semantics.typeIs(type, 'union')) {
    const parts = semantics.partsOf(type).filter((part) =>
      !semantics.typeIs(part, 'undefined') && !semantics.typeIs(part, 'null') && !semantics.typeIs(part, 'void'),
    );
    return parts.length > 0 && parts.every((part) => isNeoContainerType(syntax, part, semantics, seen));
  }
  // `BoundContainer<I, P>` is an intersection alias: its own name decides, its parts (`BoundCore`, `FullMembers`) are not container names.
  const aliasSymbol = semantics.aliasOf(type)?.symbol;
  const aliasName = aliasSymbol === undefined ? undefined : semantics.nameOf(aliasSymbol);
  if (aliasName !== undefined && NEO_CONTAINER_NAMES.has(aliasName) && typeDeclaredByNeoSyringe(syntax, type, semantics)) return true;
  if (semantics.typeIs(type, 'intersection')) {
    return semantics.partsOf(type).some((part) => isNeoContainerType(syntax, part, semantics, seen));
  }
  const ownSymbol = semantics.symbolOfType(type);
  const name = aliasName ?? (ownSymbol === undefined ? undefined : semantics.nameOf(ownSymbol));
  if (name === 'FactoryContext') return false;
  if (name && NEO_CONTAINER_NAMES.has(name)) return typeDeclaredByNeoSyringe(syntax, type, semantics);
  const bases = semantics.baseTypesOf(type);
  return bases.some((base) => isNeoContainerType(syntax, base, semantics, seen));
}

/** What the walk of one container view carries: where configs are looked up, the view it fills and the configs seen. */
interface ViewWalk {
  syntax: Syntax;
  allConfigs: Map<string, ConfigGraph>;
  lookup: (ViewLookup & PartialReach) | undefined;
  view: ContainerTokenView;
  seen: Set<string>;
}

function spell(spellings: Map<TokenId, Set<TokenSpelling>>, tokenId: TokenId, spelling: TokenSpelling): void {
  spellings.set(tokenId, (spellings.get(tokenId) ?? new Set<TokenSpelling>()).add(spelling));
}

function spellingOf({ definition }: InjectionInfo): TokenSpelling {
  return definition.isInterfaceToken ? 'interface' : 'class';
}

/** How the registrations of one config write the tokens a view reads from it: all of them, or a closed parent's roots. */
function addSpellings(config: ConfigGraph, view: ContainerTokenView, read: Pick<ContainerTokenView, 'single' | 'multi'>): void {
  for (const [tokenId, info] of config.localInjections) {
    if (read.single.has(tokenId)) spell(view.spellings.single, tokenId, spellingOf(info));
  }
  for (const [tokenId, infos] of config.multiInjections ?? []) {
    if (!read.multi.has(tokenId)) continue;
    for (const info of infos) spell(view.spellings.multi, tokenId, spellingOf(info));
  }
}

function addView(config: ConfigGraph, walk: ViewWalk): void {
  const { syntax, allConfigs, lookup, view, seen } = walk;
  const { single, multi, closedPrivate } = view;
  const mark = config.containerKey ?? `${syntax.fileNameOf(config.sourceFile)}:${syntax.spanOf(config.node).start}`;
  if (seen.has(mark)) return;
  seen.add(mark);
  for (const tokenId of config.localInjections.keys()) single.add(tokenId);
  if (config.multiInjections) {
    for (const tokenId of config.multiInjections.keys()) multi.add(tokenId);
  }
  addSpellings(config, view, view);
  if (config.legacyParentTokens) {
    for (const tokenId of config.legacyParentTokens) single.add(tokenId);
  }
  if (config.type === 'builder' || !lookup?.listedOnly) {
    for (const partial of listedPartials(config, walk)) addView(partial, walk);
  }
  if (config.type !== 'builder') return;
  const parent = config.useContainerRef
    ? findNamedConfig(syntax, config, { name: config.useContainerRef, type: 'builder' }, allConfigs, lookup)
    : undefined;
  if (!parent) return;
  if (parent.optimizationMode === 'closed') {
    addClosedParent(parent, single, multi, closedPrivate);
    addSpellings(parent, view, { single: new Set(parent.publicRoots), multi: new Set(parent.publicMultiRoots) });
    return;
  }
  addView(parent, walk);
}

/** The partials a config lists in `extends`: by identity, and by name for a builder without links. */
function listedPartials(config: ConfigGraph, { syntax, allConfigs, lookup }: ViewWalk): ConfigGraph[] {
  if (config.extendsLinks) return config.extendsLinks.flatMap((link) => allConfigs.get(link.key) ?? []);
  return config.extendsRefs.flatMap((name) => findNamedConfig(syntax, config, { name, type: 'partial' }, allConfigs, lookup) ?? []);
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
  sourceFile: SourceFileRef,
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
  from: SourceFileRef,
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
  { semantics, root }: ViewLookup,
): ConfigGraph | undefined {
  const identifier = identifierNamed(syntax, from.sourceFile, name);
  if (!identifier) return undefined;
  const symbol = semantics.symbolAt(identifier);
  if (!symbol) return undefined;
  const expression = expressionOfDeclaration(syntax, valueDeclaration(semantics, symbol), semantics);
  if (!expression) return undefined;
  const call = configCallOf(syntax, expression, semantics);
  if (!call) return undefined;
  const marker = type === 'builder' ? 'defineBuilderConfig' : 'definePartialConfig';
  if (resolveNeoMarkerOf(syntax, semantics, call) !== marker) return undefined;
  const config = allConfigs.get(containerKeyFor(syntax, call, root));
  if (!config || config.type !== type) return undefined;
  return config;
}

function configCallOf(
  syntax: Syntax,
  expr: ts.Expression,
  semantics: Semantics,
  depth = 0,
): ts.CallExpression | undefined {
  if (depth > 20) return undefined;
  const current = unwrap(syntax, expr);
  if (isKind(syntax, current, 'CallExpression')) {
    const marker = resolveNeoMarkerOf(syntax, semantics, current);
    if (marker === 'defineBuilderConfig' || marker === 'definePartialConfig') return current;
    return undefined;
  }
  if (isKind(syntax, current, 'Identifier')) {
    const followed = initializerOf(syntax, current, semantics);
    if (!followed) return undefined;
    return configCallOf(syntax, followed, semantics, depth + 1);
  }
  if (isKind(syntax, current, 'PropertyAccessExpression')) {
    const followed = propertyInitializer(syntax, current, semantics);
    if (!followed) return undefined;
    return configCallOf(syntax, followed, semantics, depth + 1);
  }
  return undefined;
}

function identifierNamed(syntax: Syntax, sourceFile: SourceFileRef, name: string): ts.Identifier | undefined {
  let found: ts.Identifier | undefined;
  const visit = (node: NodeRef): void => {
    if (found) return;
    if (isKind(syntax, node, 'Identifier') && syntax.literalTextOf(node) === name) {
      found = node;
      return;
    }
    syntax.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** Name match is not enough: the declaration must come from `@djodjonx/neosyringe`. */
function typeDeclaredByNeoSyringe(syntax: Syntax, type: TypeRef, semantics: Semantics): boolean {
  const alias = semantics.aliasOf(type)?.symbol;
  const symbol = semantics.symbolOfType(type);
  if (alias && symbolFromNeoSyringe(syntax, semantics, alias)) return true;
  if (symbol && symbol !== alias && symbolFromNeoSyringe(syntax, semantics, symbol)) return true;
  return false;
}

function symbolFromNeoSyringe(syntax: Syntax, semantics: Semantics, symbol: SymbolRef): boolean {
  const seen = new Set<SymbolRef>();
  let current: SymbolRef | undefined = symbol;
  for (let hop = 0; current && hop < 20; hop += 1) {
    if (seen.has(current)) return false;
    seen.add(current);
    for (const decl of declarationNodes(semantics, current)) {
      if (moduleSpecifierText(syntax, decl) === NEO_SYRINGE_SPECIFIER) return true;
      if (packageNameOf(syntax.fileNameOf(syntax.sourceFileOf(decl))) === NEO_SYRINGE_SPECIFIER) return true;
    }
    if (!semantics.symbolIs(current, 'alias')) return false;
    const next = semantics.aliasedSymbol(current);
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
      const parsed = JSON.parse(readText(`${dir}/package.json`)) as { name?: unknown };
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
