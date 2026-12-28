import type { CompilerTableWriter } from '../compilerTable';
import type { ts } from '../shared/plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import { NeoTokenError } from '../errors/NeoTokenError';
import type { LocatedError, AnyGraph, DependencyNode, DiagnosticReason, RetentionReason, ScopeInput, TokenId, ValidationMode } from '../types';
import { child, children } from '../shared/syntaxReads';
import { isKind } from '../shared/nodeKinds';
import { getSimpleName } from '../utils/TokenUtils';

/*
 * Reading of the literal `optimization` and `runtime` blocks, and retention.
 * Discovery of builders and partials lives in ConfigCollector; the graph is built from its output
 * by graphAdapter.ts.
 */

const RETENTION_RANK: Record<RetentionReason['kind'], number> = {
  root: 5,
  eager: 4,
  'multi-contribution-of': 3,
  'dependency-of': 2,
  'parent-boundary': 1,
  unreachable: 0,
};

export interface OptimizationTarget {
  optimizationMode?: 'open' | 'closed';
  publicRoots?: TokenId[];
  publicMultiRoots?: TokenId[];
  eagerRoots?: TokenId[];
  runtimeProfile?: 'full' | 'minimal';
  initializationConcurrency?: number;
  scopeInputs?: ScopeInput[];
  errors?: LocatedError[];
}

function unwrapExpression(syntax: Syntax, expr: ts.Expression): ts.Expression {
  let current = expr;
  while (
    syntax.is(current, 'AsExpression')
    || syntax.is(current, 'ParenthesizedExpression')
    || syntax.is(current, 'SatisfiesExpression')
  ) {
    const inner = child<ts.Expression>(syntax, current, 'expression');
    if (inner === undefined) break;
    current = inner;
  }
  return current;
}

function isUndefinedIdentifier(syntax: Syntax, node: ts.Node): boolean {
  return syntax.is(node, 'Identifier') && syntax.literalTextOf(node) === 'undefined';
}

function namedInitializer(syntax: Syntax, obj: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const prop of children<ts.ObjectLiteralElementLike>(syntax, obj, 'properties')) {
    const propName = child<ts.PropertyName>(syntax, prop, 'name');
    if (!propName || !isKind(syntax, propName, 'Identifier') || syntax.literalTextOf(propName) !== name) continue;
    if (syntax.is(prop, 'PropertyAssignment')) return child<ts.Expression>(syntax, prop, 'initializer');
    if (syntax.is(prop, 'ShorthandPropertyAssignment')) return propName;
  }
  return undefined;
}

/** Tokens a root list is checked against: those registered, and for `eager` those that are aliases. */
export interface RootScope {
  known: ReadonlySet<TokenId>;
  aliases?: ReadonlySet<TokenId>;
}

function pushConfigError(target: OptimizationTarget, error: LocatedError): void {
  if (!target.errors) target.errors = [];
  target.errors.push(error);
}

/**
 * Literal optimization only. A resolve() call in the file is not a root.
 * ADR006 lines 9-14. 04-api-et-diagnostics.md line 202.
 */
export function readOptimization(
  syntax: Syntax,
  configObj: ts.ObjectLiteralExpression,
  target: OptimizationTarget,
  scope: RootScope,
  resolve: (expr: ts.Expression) => TokenId | null,
): void {
  const optimization = namedInitializer(syntax, configObj, 'optimization');
  if (!optimization) return;
  const sourceFile = syntax.sourceFileOf(configObj);
  const body = unwrapExpression(syntax, optimization);
  if (!isKind(syntax, body, 'ObjectLiteralExpression')) {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: "NEO_CONFIG_UNSUPPORTED: optimization roots must be a literal array of tokens or { all: token }.",
      node: optimization,
      sourceFile,
    });
    return;
  }
  const modeNode = namedInitializer(syntax, body, 'mode');
  const modeExpr = modeNode ? unwrapExpression(syntax, modeNode) : undefined;
  if (modeNode && !(modeExpr && syntax.is(modeExpr, 'StringLiteral'))) {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: "NEO_CONFIG_UNSUPPORTED: optimization mode must be the string literal 'open' or 'closed'.",
      node: modeNode,
      sourceFile,
    });
    return;
  }
  const modeText = modeExpr && syntax.is(modeExpr, 'StringLiteral') ? syntax.literalTextOf(modeExpr) : undefined;
  if (modeText !== undefined && modeText !== 'open' && modeText !== 'closed') {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `NEO_CONFIG_UNSUPPORTED: optimization mode '${modeText}' is not supported.`,
      node: modeNode ?? body,
      sourceFile,
      context: { reason: 'unsupported-mode' },
    });
    return;
  }
  const mode = modeText === 'closed' ? 'closed' : 'open';
  const rootsNode = namedInitializer(syntax, body, 'roots');
  const eagerNode = namedInitializer(syntax, body, 'eager');
  if (mode === 'open' && (rootsNode || eagerNode)) {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: "NEO_CONFIG_UNSUPPORTED: optimization mode 'open' cannot declare roots or eager.",
      node: rootsNode ?? eagerNode ?? body,
      sourceFile,
      context: { reason: 'open-mode-roots' },
    });
    return;
  }
  if (mode === 'open') {
    target.optimizationMode = 'open';
    return;
  }
  const site: RootSite = { resolve, sourceFile, target };
  const roots = readRootList(syntax, rootsNode, { known: scope.known }, site);
  const eager = readRootList(syntax, eagerNode, scope, site);
  if (!roots) return;
  target.optimizationMode = 'closed';
  target.publicRoots = roots.filter((item) => !item.all).map((item) => item.id);
  target.publicMultiRoots = roots.filter((item) => item.all).map((item) => item.id);
  target.eagerRoots = (eager ?? []).map((item) => item.id);
}

/** `name` and `'name'` are the same property. Anything else is not a literal name. */
function literalPropertyName(syntax: Syntax, name: ts.PropertyName): string | undefined {
  if (syntax.is(name, 'Identifier') || syntax.is(name, 'StringLiteral')) return syntax.literalTextOf(name);
  return undefined;
}

/**
 * Initializer of `name` in an object literal. A spread or computed member could hide the
 * property, so it is reported as `opaque` instead of being skipped.
 */
function literalMember(
  syntax: Syntax,
  obj: ts.ObjectLiteralExpression,
  name: string,
): { initializer?: ts.Expression; opaque?: ts.Node } {
  let initializer: ts.Expression | undefined;
  for (const prop of children<ts.ObjectLiteralElementLike>(syntax, obj, 'properties')) {
    if (syntax.is(prop, 'SpreadAssignment')) return { opaque: prop };
    const propName = child<ts.PropertyName>(syntax, prop, 'name');
    if (!propName) continue;
    if (isKind(syntax, propName, 'ComputedPropertyName')) return { opaque: prop };
    if (literalPropertyName(syntax, propName) !== name) continue;
    if (syntax.is(prop, 'PropertyAssignment')) initializer = child<ts.Expression>(syntax, prop, 'initializer');
    else if (syntax.is(prop, 'ShorthandPropertyAssignment')) initializer = propName;
    else return { opaque: prop };
  }
  return { initializer };
}

/**
 * Literal `runtime.profile` only. Absent or `undefined` (for `runtime` or `profile`) is the
 * full profile. 04-api-et-diagnostics.md "BuilderConfig et profils".
 */
export function readRuntimeProfile(
  syntax: Syntax,
  configObj: ts.ObjectLiteralExpression,
  target: OptimizationTarget,
): void {
  const runtime = literalMember(syntax, configObj, 'runtime').initializer;
  if (!runtime) return;
  const sourceFile = syntax.sourceFileOf(configObj);
  const body = unwrapExpression(syntax, runtime);
  const unsupported = (node: ts.Node, message: string): void => {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message,
      node,
      sourceFile,
    });
  };
  const profileMessage = "NEO_CONFIG_UNSUPPORTED: runtime.profile must be the string literal 'full' or 'minimal'.";
  if (isUndefinedIdentifier(syntax, body)) return;
  if (!isKind(syntax, body, 'ObjectLiteralExpression')) {
    unsupported(runtime, profileMessage);
    return;
  }
  const member = literalMember(syntax, body, 'profile');
  if (member.opaque) {
    unsupported(member.opaque, 'NEO_CONFIG_UNSUPPORTED: runtime must be an object literal without spread or computed members.');
    return;
  }
  const profileNode = member.initializer;
  if (!profileNode) return;
  const profile = unwrapExpression(syntax, profileNode);
  if (isUndefinedIdentifier(syntax, profile)) return;
  const profileText = syntax.is(profile, 'StringLiteral') ? syntax.literalTextOf(profile) : undefined;
  if (profileText !== 'full' && profileText !== 'minimal') {
    unsupported(profileNode, profileMessage);
    return;
  }
  target.runtimeProfile = profileText;
}

const INITIALIZATION_MESSAGE = 'NEO_CONFIG_UNSUPPORTED: initialization.concurrency must be a positive integer literal';

/** `initialization` of a partial. The type refuses it too (`PartialConfig` has no such member). */
export const PARTIAL_INITIALIZATION_MESSAGE =
  'NEO_CONFIG_UNSUPPORTED: initialization is not supported in a partial config: declare it on the builder.';

/**
 * Literal `initialization.concurrency` only: a positive integer literal, in an object literal with no spread or computed
 * member. Absent, or `undefined` (for `initialization` or `concurrency`), is the sequential default. Anything else is
 * `NEO_CONFIG_UNSUPPORTED` at the position of what is wrong: zero, a negative number (a prefix expression), a number
 * with a fraction or beyond the safe integers, a variable, a string, a spread or computed member, an `initialization` that
 * is not an object literal. The value is read at build time: it is never an argument of `initialize()`.
 */
export function readInitialization(
  syntax: Syntax,
  configObj: ts.ObjectLiteralExpression,
  target: OptimizationTarget,
): void {
  const initialization = literalMember(syntax, configObj, 'initialization').initializer;
  if (!initialization) return;
  const sourceFile = syntax.sourceFileOf(configObj);
  const unsupported = (node: ts.Node, reason: string): void => {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `${INITIALIZATION_MESSAGE}: ${reason}.`,
      node,
      sourceFile,
    });
  };
  const body = unwrapExpression(syntax, initialization);
  if (isUndefinedIdentifier(syntax, body)) return;
  if (!isKind(syntax, body, 'ObjectLiteralExpression')) {
    unsupported(initialization, 'initialization must be an object literal');
    return;
  }
  const member = literalMember(syntax, body, 'concurrency');
  if (member.opaque) {
    unsupported(member.opaque, 'initialization must be an object literal without spread or computed members');
    return;
  }
  const valueNode = member.initializer;
  if (!valueNode) return;
  const value = unwrapExpression(syntax, valueNode);
  if (isUndefinedIdentifier(syntax, value)) return;
  if (!syntax.is(value, 'NumericLiteral')) {
    unsupported(valueNode, 'a number literal is required');
    return;
  }
  const count = Number(syntax.literalTextOf(value));
  if (!Number.isSafeInteger(count) || count < 1) {
    unsupported(valueNode, 'the number must be an integer of at least 1');
    return;
  }
  target.initializationConcurrency = count;
}

const SCOPE_INPUTS_MESSAGE =
  'NEO_CONFIG_UNSUPPORTED: scopeInputs must be a literal list of useInterface<T>() or useProperty(...) tokens.';

/** The message of an input that is an object: `{ token, multi }` is the form of a registration, not of an input. */
const SCOPE_INPUT_OBJECT_MESSAGE =
  'NEO_CONFIG_UNSUPPORTED: a scope input is a token, not an object: an input is never multi and has no option.';

/** `scopeInputs` of a partial. The type refuses it too (`PartialConfig` has no such member). */
export const PARTIAL_SCOPE_INPUTS_MESSAGE =
  'NEO_CONFIG_UNSUPPORTED: scopeInputs is not supported in a partial config in this version: declare it on the builder.';

/**
 * Literal `scopeInputs` only: an array literal with no spread whose elements are `useInterface<T>()` or
 * `useProperty(...)` tokens. A list that is not literal, a class token and an object element (`{ token, multi }`)
 * are `NEO_CONFIG_UNSUPPORTED`, each at its own position. A token listed twice, and a token a local or a folded
 * registration also provides, are duplicates: the second input, or the registration, is the position. The entries
 * that are refused are not inputs. `classify` answers the token id of an interface or property token, `undefined`
 * for anything else. `registered` maps each token a registration provides to the registration. `misfit` answers why a
 * property token does not fit its constructor parameter: a `type-mismatch` at the element, and the input stays one.
 */
export function readScopeInputs(
  syntax: Syntax,
  configObj: ts.ObjectLiteralExpression,
  target: OptimizationTarget,
  reads: {
    classify: (expr: ts.Expression) => TokenId | undefined;
    misfit: (expr: ts.Expression) => string | undefined;
    registered: ReadonlyMap<TokenId, ts.Node>;
    /** Keeps the node of each input beside it: the input holds none. */
    table: CompilerTableWriter;
  },
): void {
  const { classify, misfit, registered, table } = reads;
  const initializer = literalMember(syntax, configObj, 'scopeInputs').initializer;
  if (!initializer) return;
  const sourceFile = syntax.sourceFileOf(configObj);
  const list = unwrapExpression(syntax, initializer);
  const items = syntax.is(list, 'ArrayLiteralExpression') ? children<ts.Expression>(syntax, list, 'elements') : undefined;
  if (!items || items.some((element) => syntax.is(element, 'SpreadElement'))) {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: SCOPE_INPUTS_MESSAGE,
      node: initializer,
      sourceFile,
    });
    return;
  }
  const inputs: ScopeInput[] = [];
  const seen = new Set<TokenId>();
  for (const element of items) {
    const expr = unwrapExpression(syntax, element);
    const tokenId = classify(expr);
    if (tokenId === undefined) {
      pushConfigError(target, {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: syntax.is(expr, 'ObjectLiteralExpression') ? SCOPE_INPUT_OBJECT_MESSAGE : SCOPE_INPUTS_MESSAGE,
        node: element,
        sourceFile,
      });
      continue;
    }
    if (seen.has(tokenId)) {
      pushConfigError(target, {
        type: 'duplicate',
        code: 'NEO_DUPLICATE_PROVIDER',
        message: `Duplicate scope input: '${getSimpleName(tokenId)}' is already declared in scopeInputs.`,
        node: element,
        sourceFile,
      });
      continue;
    }
    seen.add(tokenId);
    const refused = misfit(expr);
    if (refused !== undefined) pushConfigError(target, { type: 'type-mismatch', message: refused, node: element, sourceFile });
    const registration = registered.get(tokenId);
    if (registration) {
      pushConfigError(target, {
        type: 'duplicate',
        code: 'NEO_DUPLICATE_PROVIDER',
        message: `Duplicate registration: '${getSimpleName(tokenId)}' is a scope input, and this registration provides it too.`,
        node: registration,
        sourceFile: syntax.sourceFileOf(registration),
      });
      continue;
    }
    const input: ScopeInput = { tokenId, slot: inputs.length };
    table.recordScopeInput(input, element);
    inputs.push(input);
  }
  if (inputs.length > 0) target.scopeInputs = inputs;
}

/** Where the roots of one builder are read: how a token is resolved, the file, and the target the errors go to. */
interface RootSite {
  resolve: (expr: ts.Expression) => TokenId | null;
  sourceFile: SourceFileRef;
  target: OptimizationTarget;
}

function readRootList(
  syntax: Syntax,
  node: ts.Expression | undefined,
  scope: RootScope,
  site: RootSite,
): Array<{ id: TokenId; all: boolean }> | undefined {
  const { resolve, sourceFile, target } = site;
  if (!node) return undefined;
  const list = unwrapExpression(syntax, node);
  if (!syntax.is(list, 'ArrayLiteralExpression')) {
    pushConfigError(target, {
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: 'NEO_CONFIG_UNSUPPORTED: optimization roots must be a literal array of tokens or { all: token }.',
      node,
      sourceFile,
    });
    return undefined;
  }
  const refs: Array<{ id: TokenId; all: boolean }> = [];
  for (const element of children<ts.Expression>(syntax, list, 'elements')) {
    if (syntax.is(element, 'SpreadElement')) {
      pushConfigError(target, {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: 'NEO_CONFIG_UNSUPPORTED: optimization roots must be a literal array of tokens or { all: token }.',
        node: element,
        sourceFile,
      });
      return undefined;
    }
    let ref: ReturnType<typeof readOneRoot>;
    try {
      ref = readOneRoot(syntax, element, resolve);
    } catch (error) {
      // An interface token the build cannot follow is refused at the token, like every other read site.
      if (!(error instanceof NeoTokenError) || error.reason === undefined) throw error;
      pushConfigError(target, {
        type: 'unsupported',
        code: error.code,
        message: error.message,
        node: error.node ?? element,
        sourceFile,
        context: { reason: error.reason as DiagnosticReason },
      });
      return undefined;
    }
    if (!ref) {
      pushConfigError(target, {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: 'NEO_CONFIG_UNSUPPORTED: optimization roots must be a literal array of tokens or { all: token }.',
        node: element,
        sourceFile,
      });
      return undefined;
    }
    if (!scope.known.has(ref.id)) {
      pushConfigError(target, {
        type: 'missing',
        code: 'NEO_MISSING_PROVIDER',
        message: `NEO_MISSING_PROVIDER: root '${getSimpleName(ref.id)}' is not registered.`,
        node: element,
        sourceFile,
      });
      continue;
    }
    // An alias is not built by the container: it has no provider an eager root could construct. List its target.
    if (!ref.all && scope.aliases?.has(ref.id)) {
      pushConfigError(target, {
        type: 'unsupported',
        code: 'NEO_CONFIG_UNSUPPORTED',
        message: `NEO_CONFIG_UNSUPPORTED: eager root '${getSimpleName(ref.id)}' is an alias (useExisting): an alias builds nothing, so list the target in eager instead.`,
        node: element,
        sourceFile,
        context: { reason: 'eager-alias' },
      });
      continue;
    }
    refs.push(ref);
  }
  return refs;
}

function readOneRoot(
  syntax: Syntax,
  element: ts.Expression,
  resolve: (expr: ts.Expression) => TokenId | null,
): { id: TokenId; all: boolean } | undefined {
  const expr = unwrapExpression(syntax, element);
  if (isKind(syntax, expr, 'ObjectLiteralExpression')) {
    const allNode = namedInitializer(syntax, expr, 'all');
    if (!allNode || children(syntax, expr, 'properties').length !== 1) return undefined;
    const id = resolve(unwrapExpression(syntax, allNode));
    return id ? { id, all: true } : undefined;
  }
  const id = resolve(expr);
  return id ? { id, all: false } : undefined;
}

export function opaqueFactoryNames(graph: AnyGraph): string[] {
  const names: string[] = [];
  const visit = (node: DependencyNode) => {
    if (node.service.opaque === true) names.push(getSimpleName(node.service.tokenId));
  };
  for (const node of graph.nodes.values()) visit(node);
  if (graph.multiNodes) {
    for (const nodes of graph.multiNodes.values()) nodes.forEach(visit);
  }
  return names;
}

/** Closed rejects compatible mode and opaque factories. ADR002 line 29. ADR006 line 57. */
export function closedModeDiagnostics(
  mode: 'open' | 'closed' | undefined,
  validation: ValidationMode,
  opaqueNames: readonly string[],
  node: ts.Node,
  sourceFile: SourceFileRef,
): LocatedError[] {
  if (mode !== 'closed') return [];
  const errors: LocatedError[] = [];
  if (validation === 'compatible') {
    errors.push({
      type: 'unsupported',
      code: 'NEO_CLOSED_REQUIRES_STRICT',
      severity: 'error',
      message: "NEO_CLOSED_REQUIRES_STRICT: closed mode requires validation: 'strict'.",
      node,
      sourceFile,
    });
  }
  for (const name of opaqueNames) {
    errors.push({
      type: 'unsupported',
      code: 'NEO_FACTORY_DEPENDENCIES_REQUIRED',
      severity: 'error',
      message: `NEO_FACTORY_DEPENDENCIES_REQUIRED: factory '${name}' is opaque; closed mode requires a dependencies list.`,
      node,
      sourceFile,
    });
  }
  return errors;
}

function registrationKey(node: DependencyNode, tokenId: TokenId): string {
  return node.service.registrationId ?? tokenId;
}

function remember(reasons: Map<string, RetentionReason>, key: string, next: RetentionReason): void {
  const current = reasons.get(key);
  if (!current || RETENTION_RANK[next.kind] > RETENTION_RANK[current.kind]) reasons.set(key, next);
}

function markBoundary(graph: AnyGraph, reasons: Map<string, RetentionReason>): void {
  for (const [tokenId, node] of graph.nodes) remember(reasons, registrationKey(node, tokenId), { kind: 'parent-boundary' });
  if (!graph.multiNodes) return;
  for (const [tokenId, nodes] of graph.multiNodes) {
    for (const node of nodes) remember(reasons, registrationKey(node, tokenId), { kind: 'parent-boundary' });
  }
}

function retainClosed(graph: AnyGraph, reasons: Map<string, RetentionReason>): void {
  seedClosed(graph, reasons);
}

function seedClosed(graph: AnyGraph, reasons: Map<string, RetentionReason>): void {
  for (const id of graph.publicRoots ?? []) markRoot(graph, reasons, id);
  for (const id of graph.publicMultiRoots ?? []) {
    const nodes = graph.multiNodes?.get(id) ?? [];
    for (const node of nodes) remember(reasons, registrationKey(node, id), { kind: 'root' });
  }
  for (const id of graph.eagerRoots ?? []) markEager(graph, reasons, id);
  const pending: Array<{ tokenId: TokenId; node: DependencyNode }> = [];
  for (const [tokenId, node] of graph.nodes) {
    const reason = reasons.get(registrationKey(node, tokenId));
    if (reason && reason.kind !== 'unreachable') pending.push({ tokenId, node });
  }
  if (graph.multiNodes) {
    for (const [tokenId, nodes] of graph.multiNodes) {
      for (const node of nodes) {
        const reason = reasons.get(registrationKey(node, tokenId));
        if (reason && reason.kind !== 'unreachable') pending.push({ tokenId, node });
      }
    }
  }
  const retention: Retention = { graph, reasons, pending };
  const seen = new Set<string>();
  while (pending.length > 0) {
    const current = pending.shift();
    if (!current) break;
    const mark = registrationKey(current.node, current.tokenId);
    if (seen.has(mark)) continue;
    seen.add(mark);
    followOne(retention, current.node);
  }
  for (const [tokenId, node] of graph.nodes) {
    const key = registrationKey(node, tokenId);
    if (!reasons.has(key)) remember(reasons, key, { kind: 'unreachable' });
  }
  if (!graph.multiNodes) return;
  for (const [tokenId, nodes] of graph.multiNodes) {
    for (const node of nodes) {
      const key = registrationKey(node, tokenId);
      if (!reasons.has(key)) remember(reasons, key, { kind: 'unreachable' });
    }
  }
}

function markRoot(graph: AnyGraph, reasons: Map<string, RetentionReason>, id: TokenId): void {
  const node = graph.nodes.get(id);
  if (node) remember(reasons, registrationKey(node, id), { kind: 'root' });
}

function markEager(graph: AnyGraph, reasons: Map<string, RetentionReason>, id: TokenId): void {
  const node = graph.nodes.get(id);
  if (node) remember(reasons, registrationKey(node, id), { kind: 'eager' });
  const nodes = graph.multiNodes?.get(id);
  if (!nodes) return;
  for (const item of nodes) remember(reasons, registrationKey(item, id), { kind: 'eager' });
}

/** What the walk of a closed graph carries: the graph, one reason per registration, and the registrations still to follow. */
interface Retention {
  graph: AnyGraph;
  reasons: Map<string, RetentionReason>;
  pending: Array<{ tokenId: TokenId; node: DependencyNode }>;
}

function followOne(retention: Retention, node: DependencyNode): void {
  const requester = node.service.tokenId;
  const seenDeps = new Set<TokenId>();
  for (const dep of node.service.factoryDependencies ?? []) {
    seenDeps.add(dep.tokenId);
    retainDependency(retention, requester, dep.tokenId, dep.all);
  }
  for (const depId of node.dependencies) {
    if (seenDeps.has(depId)) continue;
    retainDependency(retention, requester, depId, false);
  }
}

function retainDependency(retention: Retention, requester: TokenId, depId: TokenId, all: boolean): void {
  const { graph, reasons, pending } = retention;
  const multi = graph.multiNodes?.get(depId);
  if (all || multi) {
    for (const contribution of multi ?? []) {
      const key = registrationKey(contribution, depId);
      const before = reasons.get(key)?.kind;
      remember(reasons, key, { kind: 'multi-contribution-of', token: requester });
      if (reasons.get(key)?.kind !== before) pending.push({ tokenId: depId, node: contribution });
      else if (!before) pending.push({ tokenId: depId, node: contribution });
    }
  }
  const simple = graph.nodes.get(depId);
  if (!simple || all) return;
  const key = registrationKey(simple, depId);
  const before = reasons.get(key)?.kind;
  remember(reasons, key, { kind: 'dependency-of', token: requester });
  if (!before || reasons.get(key)?.kind !== before) pending.push({ tokenId: depId, node: simple });
}

/** One reason per registration. Open is a conservative boundary. ADR006 lines 16-24 and 47-50. */
export function assignRetention(graph: AnyGraph): void {
  const reasons = new Map<string, RetentionReason>();
  if (graph.optimizationMode !== 'closed') {
    // Absent mode is sealed back to a boundary. Explicit open is already one.
    markBoundary(graph, reasons);
  } else {
    retainClosed(graph, reasons);
  }
  graph.retention = reasons;
}

/**
 * The boundary reason is written by {@link assignRetention}. Nothing is rewritten here.
 * ADR006 line 49.
 */
export function sealOpenParent(graph: AnyGraph): void {
  if (graph.optimizationMode === 'closed' || graph.optimizationMode === 'open') return;
}

// `exportedRootIds` lives in `model/exportedRoots.ts`. This path keeps its name.
export { exportedRootIds } from '../../model/exportedRoots';
