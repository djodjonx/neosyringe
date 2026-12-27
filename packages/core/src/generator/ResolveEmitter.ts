import { forwardingLines, otherSpelledTokens, parentTokenKey, resolveTokenKey } from './tokenKeys';
import type { DependencyGraph, DependencyNode, ServiceDefinition, TokenId } from '../model/graph';
import { getFactoryName, multiRegistrationKey } from './FactoryEmitter';
import type { EmitContext, GetImport } from './emitContext';
import { dispatchIsLinear, emitDispatchRead, emitLinearRead, type DispatchEntry } from './dispatchEmitter';
import { boundGuard } from './inputEmitter';
import { noProviderTypes, type GetProviderTypes } from './providerTypes';
import { aliasPlanOf } from '../model/aliasPlan';
import { getSimpleName } from '../model/tokenName';
import { realm } from './fragments';
import { READABLE_NAMES, type MemberNames } from './memberNames';

/**
 * Public resolution relates the result to the token type. The compatibility overload and
 * implementation return unknown; only private compiler-controlled reads retain the generic
 * unknown signature (TYPES-SAFETY.md, "Méthodes générées").
 *
 * `tokenType` is the generated `Token<T>` alias. When it is set, a typed overload is emitted first,
 * `name<T>(token: Token<T>): T`, so a class, an interface token or a property token infers `T`.
 * A raw string id returns unknown. A public generic fallback over unknown would let an incompatible
 * explicit type argument bypass the token/value relation after program transformation.
 * The caller indents only the first line, so a typed line ends with a newline and two spaces.
 */
export function singleOverload(access: 'public' | 'private', name: string, tokenType?: string): string {
  if (access === 'public' && tokenType === undefined) throw new Error('public resolve requires a token type');
  const signatures = access === 'public'
    ? `${access} ${name}<T>(token: ${tokenType}<T>): T;\n  ${access} ${name}(token: unknown): unknown;`
    : `${access} ${name}<T>(token: unknown): T;`;
  return `${signatures}
  ${access} ${name}(token: unknown): unknown {`;
}

/** Same as {@link singleOverload}, for the methods that answer a list. */
export function listOverload(access: 'public' | 'private', name: string, tokenType?: string): string {
  if (access === 'public' && tokenType === undefined) throw new Error('public resolveAll requires a token type');
  const signatures = access === 'public'
    ? `${access} ${name}<T>(token: ${tokenType}<T>): T[];\n  ${access} ${name}(token: unknown): unknown[];`
    : `${access} ${name}<T>(token: unknown): T[];`;
  return `${signatures}
  ${access} ${name}(token: unknown): unknown[] {`;
}

/**
 * `on('resolve', listener)` as an overload over an `unknown` implementation. The container stores and calls
 * every listener with a token of any kind, so the implementation takes `unknown`. A consumer types its listener
 * with the public shape (`(token: Token<unknown>, instance: unknown) => void`, packages/neosyringe/src/types.ts),
 * and on the transformer path the exported container is typed by this class, so a listener with an `unknown`
 * token only would force a consumer cast. The overload is generic in the token (`K`) instead: tsc erases a type
 * parameter when it compares an overload with its implementation, so the pair is accepted without `any`, and a
 * call infers `K` from the consumer's listener. `Token` itself is not declared in the generated file.
 */
export function resolveListenerOverload(): string {
  return `public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {`;
}

/**
 * The part of a `useContainer` parent the generated container reads: a NeoSyringe container or an adapter
 * from `declareContainerTokens`. Every member is optional because an adapter may answer none of them.
 * The closed flag and the name are read through one local assertion in `_assertParents`: on a container
 * they are private, so they cannot be part of a shape a container is assigned to.
 * An adapter is typed with the tokens it declares, so it may share no member with this shape. `object &` allows that:
 * TypeScript refuses it (TS2559) for a type whose members are all optional.
 */
export function legacyParentInterface(name: string): string {
  return `type ${name} = object & {
  resolve?(token: unknown): unknown;
  resolveAll?(token: unknown): unknown;
  initialize?(): unknown;
};`;
}

/** useValue and an explicit borrowed factory stay out of the disposal journal. A value is never owned. */
export function isBorrowedInstance(service: ServiceDefinition): boolean {
  return service.ownership === 'borrowed' || service.type === 'value';
}

/** Cache a singleton. The journal keeps the token key, not the instance (T07-B07). */
export function afterStore(valueExpr: string, tokenKey: string, hasAsync: boolean, borrowed: boolean): string {
  const mark = borrowed ? ` this._neoBorrow(${valueExpr});` : '';
  const journal = hasAsync ? ` if (this._initRunning) this._initJournal.push(${tokenKey});` : '';
  return `this.instances.set(${tokenKey}, ${valueExpr});${mark}${journal}`;
}

/**
 * The sync class singletons whose row answers a number: a registration that is a class (it has an implementation class), a singleton,
 * built by the container itself (not async, not borrowed, not a scope input). The number is the cell of the token in the cache of reads
 * (`_s`); `instances` still holds the instance. An alias, a factory, a value, a transient and a parent token keep their accessor row.
 * `sorted` order gives the numbers, from 0, with no gap.
 */
export function slotNumbers(graph: DependencyGraph, sorted: readonly TokenId[]): Map<TokenId, number> {
  const slots = new Map<TokenId, number>();
  for (const tokenId of sorted) {
    const service = graph.nodes.get(tokenId)?.service;
    if (service === undefined) continue;
    if (service.type !== 'explicit' && service.type !== 'autowire') continue;
    if (service.implementationClass === undefined || service.lifecycle !== 'singleton') continue;
    if (service.isAsync || service.inputSlot !== undefined || isBorrowedInstance(service)) continue;
    slots.set(tokenId, slots.size);
  }
  return slots;
}

/**
 * True when the generated class can read a parent. An empty `legacyContainers` is not one: the analyzer
 * stores that array as soon as a builder exists, even when `useContainer` names nothing.
 */
export function containerHasParent(graph: DependencyGraph): boolean {
  if ((graph.legacyContainers?.length ?? 0) > 0) return true;
  if ((graph.parentProvidedTokens?.size ?? 0) > 0) return true;
  if (graph.parentHasAsyncInitialize === true) return true;
  for (const node of graph.nodes.values()) {
    if (node.service.type === 'parent') return true;
  }
  if (graph.multiNodes !== undefined) {
    for (const nodes of graph.multiNodes.values()) {
      for (const node of nodes) {
        if (node.service.type === 'parent') return true;
      }
    }
  }
  return false;
}

export function parentOpenCheck(hasAsync: boolean, minimal = false, reconfigurable = !minimal, parents = true): string {
  const syncGate = hasAsync
    ? ''
    : `${reconfigurable ? "if (this._reconfiguring) throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');\n    " : ''}if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    `;
  const self = hasAsync
    ? `if (!this._initRunning && this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');`
    : `if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');`;
  const parentCheck = parents ? '\n    this._assertParents();' : '';
  return `${syncGate}${self}${parentCheck}`;
}

/**
 * The guard `resolveMany` runs before it reads its list, whatever the list holds: the checks `resolve` makes, so an
 * empty batch is refused as a batch of one token is. A sync container has the same open check as the interior of
 * `resolve` ({@link parentOpenCheck}). An async one checks its initialization state first, as its public `resolve`
 * does with `_guardPublic`, then the parents.
 */
export function manyEntryGuard(hasAsync: boolean, minimal: boolean, reconfigurable = !minimal, parents = true): string {
  if (!hasAsync) return parentOpenCheck(false, minimal, reconfigurable, parents);
  const parentCheck = parents ? '\n    this._assertParents();' : '';
  return `this._guardPublic('resolveMany()');${parentCheck}`;
}

/**
 * The refusals of a token that `override` and `overrideMany` share, one text per rule: the same token keys as
 * {@link generateMultiResolveGuard}. Checked before any state change. `override` answers a rejected promise (`reject`),
 * the batch loop throws (`throw`): its try block turns a throw into the rejection, so no `return` leaves the loop.
 */
export function overrideTokenChecks(graph: DependencyGraph, getImport: GetImport, form: 'reject' | 'throw'): string {
  const refuse = (failure: string): string => (form === 'reject' ? `return ${realm('Promise')}.reject(${failure})` : `throw ${failure}`);
  const checks: string[] = [];
  for (const nodes of graph.multiNodes?.values() ?? []) {
    const tokenKey = resolveTokenKey(nodes[0].service, getImport);
    checks.push(`if (token === ${tokenKey}) ${refuse(`this._neoFail('NEO_OVERRIDE_MULTI_UNSUPPORTED', 'cannot override a multi token')`)};`);
  }
  // An alias answers what its target answers and keeps nothing: the override is the target's. The message names the
  // end of the chain, the registration a test replaces.
  const plan = aliasPlanOf(graph);
  if (plan !== undefined) {
    for (const [tokenId, node] of graph.nodes) {
      if (!plan.isAlias(tokenId)) continue;
      const message = JSON.stringify(`cannot override an alias: override its target '${getSimpleName(plan.canonicalOf(tokenId))}'`);
      checks.push(`if (token === ${resolveTokenKey(node.service, getImport)}) ${refuse(`this._neoFail('NEO_OVERRIDE_ALIAS_UNSUPPORTED', ${message})`)};`);
    }
  }
  return checks.join(form === 'reject' ? '\n    ' : '\n        ');
}

/**
 * Returns the guard statement injected at the top of resolve() and resolveAll()
 * when the container has async services that require initialization before use.
 * Returns an empty string when `hasAsync` is false.
 */
export function buildAsyncResolveGuard(hasAsync: boolean): string {
  if (!hasAsync) return '';
  return 'this._guardPublic();';
}

/** resolve() on a multi token is refused. Sync containers have no _neoFail helper. */
export function generateMultiResolveGuard(
  graph: DependencyGraph,
  getImport: GetImport,
  hasAsync: boolean,
): string {
  if (!graph.multiNodes || graph.multiNodes.size === 0) return '';
  const checks: string[] = [];
  for (const nodes of graph.multiNodes.values()) {
    const tokenKey = resolveTokenKey(nodes[0].service, getImport);
    if (hasAsync) {
      checks.push(`if (token === ${tokenKey}) { throw this._neoFail('NEO_MULTI_REQUIRES_RESOLVE_ALL', 'use resolveAll'); }`);
    } else {
      checks.push(`if (token === ${tokenKey}) { const __neoMulti = new ${realm('Error')}('NEO_MULTI_REQUIRES_RESOLVE_ALL: [' + this.name + '] use resolveAll') as Error & { code: string }; __neoMulti.code = 'NEO_MULTI_REQUIRES_RESOLVE_ALL'; throw __neoMulti; }`);
    }
  }
  return checks.join('\n    ');
}

/**
 * The tokens `resolveLocal()` answers with a fresh value at every call and never stores: the transient ones. For these the
 * reference `resolve()` cannot tell "this token is not registered here" (fall through to the parent) from "the factory
 * returned `undefined`" by looking at the value or at `instances`, so it asks `token === key`. Empty text when the
 * container has no transient token.
 */
export function transientTokenTest(graph: DependencyGraph, sorted: TokenId[], getImport: GetImport): string {
  const tests: string[] = [];
  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (node?.service.lifecycle !== 'transient') continue;
    tests.push(`token === ${resolveTokenKey(node.service, getImport)}`);
  }
  return tests.map((test) => ` || ${test}`).join('');
}

/** Generates resolve switch cases for each service in topological order. */
export function generateResolveCases(
  graph: DependencyGraph,
  sorted: TokenId[],
  getImport: GetImport,
  hasAsync = false,
  formatToken = 'String',
): string[] {
  const resolveCases: string[] = [];

  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (!node) continue;
    if (node.service.type === 'parent' || node.service.type === 'alias') continue;

    const factoryId = getFactoryName(tokenId);
    const isTransient = node.service.lifecycle === 'transient';
    const tokenKey = resolveTokenKey(node.service, getImport);
    const tokenCheck = `if (token === ${tokenKey})`;
    const asyncSingleton = hasAsync && !!node.service.isAsync && !isTransient;
    const borrowed = isBorrowedInstance(node.service);
    const stored = afterStore('instance', tokenKey, hasAsync, borrowed);

    const creationLogic = isTransient
      ? `return this.${factoryId}();`
      : asyncSingleton
        ? `
            if (!this.instances.has(${tokenKey})) {
                throw new ${realm('Error')}('async singleton is not prepared: ' + ${formatToken}(token));
            }
            return this.instances.get(${tokenKey});
          `
        : `
            if (!this.instances.has(${tokenKey})) {
                const instance = this.${factoryId}();
                ${stored}
                return instance;
            }
            return this.instances.get(${tokenKey});
          `;

    resolveCases.push(`${tokenCheck} { ${creationLogic} }`);
  }

  return resolveCases;
}

function contributionCall(
  node: DependencyNode,
  tokenId: TokenId,
  index: number,
  factoryBase: string,
  hasAsync: boolean,
): string {
  const factoryId = `${factoryBase}_${index}`;
  if (node.service.lifecycle === 'transient') {
    return `this.${factoryId}()`;
  }
  const key = multiRegistrationKey(node, tokenId, index);
  if (hasAsync && node.service.isAsync) {
    return `this.instances.get(${key})`;
  }
  const stored = afterStore('inst', 'k', hasAsync, isBorrowedInstance(node.service));
  return `(() => { const k = ${key}; if (!this.instances.has(k)) { const inst = this.${factoryId}(); ${stored} } return this.instances.get(k); })()`;
}

function orderedContributions(nodes: DependencyNode[]): DependencyNode[] {
  return nodes.slice();
}

function freshList(expr: string): string {
  return `{ const __neoAll = [${expr}]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }`;
}

function legacyResolveAll(notify = true, parents = true): string {
  if (!parents) return 'return [];';
  const noted = notify ? ' for (const __neoItem of __neoListed) this.notifyResolve(token, __neoItem);' : '';
  return `if (this.legacy) {
      for (const __neoLegacy of this.legacy) {
        if (typeof __neoLegacy?.resolveAll === 'function') {
          const __neoListed = __neoLegacy.resolveAll(token);
          if (${realm('Array')}.isArray(__neoListed)) { for (const __neoItem of __neoListed) this._neoBorrow(__neoItem);${noted} return __neoListed.slice(); }
        }
      }
    }
    return [];`;
}

/** Generates the resolveAll() method with one branch per multi-token. */
export function generateResolveAllMethod(context: EmitContext): string {
  const { graph, getImport, hasAsync, closed, reconfigurable, parents } = context;
  const tokenType = context.manyNames.token;
  // A list of a parent is asked by its primary key too: a child forwards every second key it holds, not only its own lists'.
  const spelled = otherSpelledTokens(graph, getImport, context.getForeignImport).filter((token) => parents || graph.multiNodes?.has(token.id));
  const forwards = forwardingLines(spelled, hasAsync || closed ? '_resolveAllInternal' : 'resolveAll', context.className);
  const tail = `${forwards === '' ? '' : `${forwards.trimStart()}\n    `}${legacyResolveAll(true, parents)}`;
  const open = parentOpenCheck(hasAsync, false, reconfigurable, parents);
  const bound = boundGuard(graph, 'resolveAll()');
  if (closed) return closedResolveAll(context, open, tail);
  if (!graph.multiNodes || graph.multiNodes.size === 0) {
    if (!hasAsync) {
      return `${listOverload('public', 'resolveAll', tokenType)}
    ${bound}${open}
    ${tail}
  }`;
    }
    return `${listOverload('public', 'resolveAll', tokenType)}
    ${bound}this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  ${listOverload('private', '_resolveAllInternal')}
    ${open}
    ${tail}
  }`;
  }

  const cases: string[] = [];

  for (const [tokenId, nodes] of graph.multiNodes) {
    const contributions = orderedContributions(nodes);
    const tokenKey = resolveTokenKey(contributions[0].service, getImport);
    const tokenCheck = `if (token === ${tokenKey})`;
    const factoryBase = getFactoryName(tokenId);
    const callExprs = contributions.map((node, index) => contributionCall(node, tokenId, index, factoryBase, hasAsync));
    cases.push(`${tokenCheck} ${freshList(callExprs.join(', '))}`);
  }

  if (!hasAsync) {
    return `${listOverload('public', 'resolveAll', tokenType)}
    ${bound}${open}
    ${cases.join('\n    ')}
    ${tail}
  }`;
  }

  return `${listOverload('public', 'resolveAll', tokenType)}
    ${bound}this._guardPublic('resolveAll()');
    return this._resolveAllInternal(token);
  }

  ${listOverload('private', '_resolveAllInternal')}
    ${open}
    ${cases.join('\n    ')}
    ${tail}
  }`;
}

/** Public resolveAll checks the exported multi roots, then the internal list. ADR006 lines 29-33. */
function closedResolveAll(context: EmitContext, open: string, tail: string): string {
  const { graph, getImport, hasAsync } = context;
  const tokenType = context.manyNames.token;
  const cases: string[] = [];
  if (graph.multiNodes) {
    for (const [tokenId, nodes] of graph.multiNodes) {
      const contributions = orderedContributions(nodes);
      const tokenKey = resolveTokenKey(contributions[0].service, getImport);
      const factoryBase = getFactoryName(tokenId);
      const callExprs = contributions.map((node, index) => contributionCall(node, tokenId, index, factoryBase, hasAsync));
      cases.push(`if (token === ${tokenKey}) ${freshList(callExprs.join(', '))}`);
    }
  }
  const body = cases.length === 0 ? `${open}\n    ${tail}` : `${open}\n    ${cases.join('\n    ')}\n    ${tail}`;
  const guard = `${boundGuard(graph, 'resolveAll()')}${hasAsync ? `this._guardPublic('resolveAll()');\n    ` : ''}`;
  return `${listOverload('public', 'resolveAll', tokenType)}
    ${guard}this._assertRoot(token, true);
    return this._resolveAllInternal(token);
  }

  ${listOverload('private', '_resolveAllInternal')}
    ${body}
  }`;
}

/** What the optimized accessors need to know about the profile. */
export interface DirectProfile {
  /** Minimal drops the resolve event and the overrides table. */
  minimal: boolean;
  /** Full profile with test overrides: an internal read must honour a mock too. */
  honourOverrides: boolean;
  /** Full profile, open mode: one `_get_` accessor per registration, with no `_direct_` twin. */
  single: boolean;
}

interface SingleAccessor {
  name: string;
  returns: string;
  tokenKey: string;
  /** The expression that builds the value, asserted to the accessor's type. */
  created: string;
  asType: string;
  mockType: string;
  transient: boolean;
  asyncSingleton: boolean;
  /** A sync class built in place (`inlined`): the value is an object, so one cache read tells a hit from a miss. */
  builtInPlace: boolean;
  honourOverrides: boolean;
  stored: string;
  /** A sync class of a slotted table: the read and the store in one expression, `(read) ?? $$(...)`. */
  fused?: string;
  formatToken: string;
}

/**
 * Registrations from which a sync class built in place is read and stored in one expression. A smaller container keeps the
 * block that reads line by line, the one docs/guide/how-it-works.md shows: a few lines have nothing to save.
 */
const FUSED_FROM = 16;

/**
 * The `_get_` accessor of open mode: the read of `_direct_` and the resolve event in one method. An override answers
 * through `_mock` and fires the event, a cache hit fires it, a fresh value is stored then fires it.
 */
function singleAccessor(a: SingleAccessor): string {
  const mock = a.honourOverrides
    ? `if (this.overrides.has(${a.tokenKey})) {
      const __neoMocked = this._mock${a.mockType}(${a.tokenKey});
      this.notifyResolve(${a.tokenKey}, __neoMocked);
      return __neoMocked;
    }
    `
    : '';
  // The one expression of a fused read is told to the listeners as it is returned: the accessor names its token once more, not twice.
  if (a.fused !== undefined && !a.transient && !a.asyncSingleton) {
    return `
  private ${a.name}(): ${a.returns} {
    ${mock}return this.notifyResolve(${a.tokenKey}, ${a.fused});
  }`;
  }
  const read = a.transient
    ? `const __neoValue: ${a.returns} = ${a.created};`
    : a.asyncSingleton
      ? `if (!this.instances.has(${a.tokenKey})) throw new ${realm('Error')}('async singleton is not prepared: ' + ${a.formatToken}(${a.tokenKey}));
    const __neoValue: ${a.returns} = this.instances.get(${a.tokenKey})${a.asType};`
      : a.builtInPlace
        ? `let __neoValue: ${a.returns} = this.instances.get(${a.tokenKey})${a.asType};
    if (__neoValue === undefined) {
      __neoValue = ${a.created};
      ${a.stored}
    }`
        : `let __neoValue: ${a.returns};
    if (this.instances.has(${a.tokenKey})) __neoValue = this.instances.get(${a.tokenKey})${a.asType};
    else {
      __neoValue = ${a.created};
      ${a.stored}
    }`;
  return `
  private ${a.name}(): ${a.returns} {
    ${mock}${read}
    this.notifyResolve(${a.tokenKey}, __neoValue);
    return __neoValue;
  }`;
}

/**
 * The accessors of an alias: the target read (`_direct_`) and, in the full profile, the read that fires the resolve event
 * of the alias token (`_get_`). A single container gets the one accessor `singleAccessor` writes.
 */
function aliasAccessors(
  context: EmitContext,
  profile: DirectProfile,
  tokenId: TokenId,
  aliased: string,
  tokenKey: string,
): string[] {
  const { graph, providerTypes, members } = context;
  const node = graph.nodes.get(tokenId)!;
  const returns = providerTypes(node).accessor ?? 'unknown';
  if (profile.single) {
    return [singleAccessor({
      name: members.read(tokenId), returns, tokenKey, created: aliased, asType: '', mockType: '',
      transient: true, asyncSingleton: false, builtInPlace: false, honourOverrides: false, stored: '', formatToken: context.refs.formatToken,
    })];
  }
  const accessors = [`
  private ${members.direct(tokenId)}(): ${returns} {
    return ${aliased};
  }`];
  if (!profile.minimal) {
    accessors.push(`
  private ${members.read(tokenId)}(): ${returns} {
    const __neoValue = this.${members.direct(tokenId)}();
    this.notifyResolve(${tokenKey}, __neoValue);
    return __neoValue;
  }`);
  }
  return accessors;
}

/**
 * One accessor per registration, reading its own container state.
 * The cache flag is the presence of the key in `instances`, never the value, so a
 * factory that returns undefined or null runs once. Full profile adds a `_get_` twin
 * that fires the resolve event on every read, cache hit included. In open mode the twin is the only accessor:
 * `_get_` reads, creates and fires the event itself, and a class provider in `inlined` is built in its body
 * (the text is the `new Class(args)` of its creator, which is then not emitted).
 *
 * An accessor answers the type of its provider (`providerTypes`), `unknown` where the output cannot name it.
 * Its body is checked against that type. Three reads need one `as <type>` each, and only those:
 * - a cache hit: `instances` is a `Map<unknown, unknown>`, and the only writers of a key are this accessor
 *   (it stores what its own creator returned) and `_mock` (an override: a test double stands for the type);
 * - the creator of a factory, which answers `unknown` (a user's factory text, a promise for an async one);
 * - an override read through `_mock`, which is generic over its answer (an overload over an `unknown` body).
 * Class providers and hoisted values need none for the value they build: their creator has the type.
 * Test: packages/core/tests/generator/t23-getter-types.test.ts.
 */
export function generateDirectAccessors(
  context: EmitContext,
  profile: DirectProfile,
  inlined: ReadonlyMap<TokenId, string> = new Map(),
  aliasReads: ReadonlyMap<TokenId, string> = new Map(),
  slots: ReadonlyMap<TokenId, number> = new Map(),
): string[] {
  const { graph, sorted, getImport, hasAsync, providerTypes, members, className } = context;
  const formatToken = context.refs.formatToken;
  const accessors: string[] = [];
  const plan = aliasPlanOf(graph);
  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (!node || node.service.type === 'parent') continue;
    const factoryId = members.factory(tokenId);
    const tokenKey = resolveTokenKey(node.service, getImport);
    // An alias has no state, no creator and no disposal: its accessor reads the target and, in the full profile, fires
    // the event of the alias token. The target is read through its `_direct_` accessor, which fires none.
    const aliased = aliasReads.get(tokenId);
    if (node.service.type === 'alias' && aliased !== undefined) {
      accessors.push(...aliasAccessors(context, profile, tokenId, aliased, tokenKey));
      continue;
    }
    // The target of an alias keeps the two accessors an alias reads: `_direct_` (no event) and `_get_` (the event).
    const single = profile.single && !(plan?.localTargets.has(tokenId) ?? false);
    const transient = node.service.lifecycle === 'transient';
    const asyncSingleton = hasAsync && !!node.service.isAsync && !transient;
    const stored = afterStore('instance', tokenKey, hasAsync, isBorrowedInstance(node.service));
    const types = providerTypes(node);
    const returns = types.accessor ?? 'unknown';
    // `unknown` needs no assertion. A typed accessor asserts a cache read, and a creator that answers another type.
    const asType = types.accessor === undefined ? '' : ` as ${types.accessor}`;
    const asCreated = types.creator === types.accessor ? '' : asType;
    const mockType = types.accessor === undefined ? '' : `<${types.accessor}>`;
    // A class built in place is an object, never `undefined`: one read of the cache tells a hit from a miss.
    const builtInPlace = inlined.has(tokenId) && !transient && !asyncSingleton;
    // A class of a slotted table, or one built in place in a container of `FUSED_FROM` registrations, is an object, never
    // `undefined`: the read, the build and the store are one expression. A borrowed one is marked as it is stored, which the
    // shared store does not do.
    const fusedOf = (created: string): string | undefined => {
      const fusable = slots.has(tokenId) || (builtInPlace && graph.nodes.size >= FUSED_FROM);
      if (!fusable || transient || asyncSingleton || isBorrowedInstance(node.service)) return undefined;
      const read = `this.instances.get(${tokenKey})`;
      return `${asType === '' ? read : `(${read}${asType})`} ?? ${className}.$$(this, ${tokenKey}, ${created})`;
    };
    if (single) {
      const created = inlined.get(tokenId) ?? `this.${factoryId}()`;
      accessors.push(singleAccessor({
        name: members.read(tokenId), returns, tokenKey, created: `${created}${asCreated}`, asType, mockType,
        transient, asyncSingleton, builtInPlace, fused: fusedOf(`${created}${asCreated}`), honourOverrides: profile.honourOverrides,
        stored: afterStore('__neoValue', tokenKey, hasAsync, isBorrowedInstance(node.service)), formatToken,
      }));
      continue;
    }
    const mock = profile.honourOverrides ? `if (this.overrides.has(${tokenKey})) return this._mock${mockType}(${tokenKey});\n    ` : '';
    // The minimal profile builds a sync class in place: its creator has no other caller (DirectEmitter, `inlined`).
    const created = `${inlined.get(tokenId) ?? `this.${factoryId}()`}${asCreated}`;
    const body = transient
      ? `return ${created};`
      : asyncSingleton
        ? `if (!this.instances.has(${tokenKey})) throw new ${realm('Error')}('async singleton is not prepared: ' + ${formatToken}(${tokenKey}));
    return this.instances.get(${tokenKey})${asType};`
        : fusedOf(created) !== undefined
          ? `return ${fusedOf(created)};`
          : builtInPlace
          ? `const cached = this.instances.get(${tokenKey})${asType};
    if (cached !== undefined) return cached;
    const instance = ${created};
    ${stored}
    return instance;`
          : `if (this.instances.has(${tokenKey})) return this.instances.get(${tokenKey})${asType};
    const instance = ${created};
    ${stored}
    return instance;`;
    accessors.push(`
  private ${members.direct(tokenId)}(): ${returns} {
    ${mock}${body}
  }`);
    if (profile.minimal) continue;
    accessors.push(`
  private ${members.read(tokenId)}(): ${returns} {
    const __neoValue = this.${members.direct(tokenId)}();
    this.notifyResolve(${tokenKey}, __neoValue);
    return __neoValue;
  }`);
  }
  return accessors;
}

/**
 * Indexed accessors for multi contributions. The cache key is the same as {@link contributionCall}.
 * An accessor answers the type of its provider where the output can name it (`providerTypes`), like the single
 * accessors: a cache hit and the creator of a factory (which answers `unknown`) carry the one `as <type>` they need,
 * a class provider and a hoisted value need none. `unknown` where the output has no name for the type.
 */
export function generateDirectContributions(
  graph: DependencyGraph,
  hasAsync: boolean,
  providerTypes: GetProviderTypes = noProviderTypes,
  members: MemberNames = READABLE_NAMES,
): string[] {
  const accessors: string[] = [];
  if (!graph.multiNodes) return accessors;
  for (const [tokenId, nodes] of graph.multiNodes) {
    nodes.forEach((node, index) => {
      const factoryId = members.factory(tokenId, index);
      const key = multiRegistrationKey(node, tokenId, index);
      const types = providerTypes(node);
      const returns = types.accessor ?? 'unknown';
      const asType = types.accessor === undefined ? '' : ` as ${types.accessor}`;
      const asCreated = types.creator === types.accessor ? '' : asType;
      if (node.service.lifecycle === 'transient') {
        accessors.push(`
  private ${members.direct(tokenId, index)}(): ${returns} {
    return this.${factoryId}()${asCreated};
  }`);
        return;
      }
      if (hasAsync && node.service.isAsync) {
        accessors.push(`
  private ${members.direct(tokenId, index)}(): ${returns} {
    return this.instances.get(${key})${asType};
  }`);
        return;
      }
      const stored = afterStore('inst', 'k', hasAsync, isBorrowedInstance(node.service));
      accessors.push(`
  private ${members.direct(tokenId, index)}(): ${returns} {
    const k = ${key};
    if (this.instances.has(k)) return this.instances.get(k)${asType};
    const inst = this.${factoryId}()${asCreated};
    ${stored}
    return inst;
  }`);
    });
  }
  return accessors;
}

function directList(graph: DependencyGraph, tokenId: TokenId, minimal: boolean, members: MemberNames): string {
  const nodes = graph.multiNodes?.get(tokenId) ?? [];
  const calls = nodes.map((_, index) => `this.${members.direct(tokenId, index)}()`).join(', ');
  if (minimal) return `return [${calls}];`;
  return `{ const __neoAll = [${calls}]; for (const __neoNoted of __neoAll) this.notifyResolve(token, __neoNoted); return __neoAll.slice(); }`;
}

/** One multi token as the shared `__neoLists` table serves it: its key, and the member that answers its contributions. */
export interface ListReader {
  tokenId: TokenId;
  entry: DispatchEntry;
  /** The member, as class text. The full profile notifies the resolve event with the asked token, so it takes it. */
  method: string;
  /** What the member does, as the body of a linear case. */
  inline: string;
}

function listReader(
  graph: DependencyGraph,
  getImport: GetImport,
  tokenId: TokenId,
  minimal: boolean,
  members: MemberNames,
): ListReader | undefined {
  const nodes = graph.multiNodes?.get(tokenId);
  if (!nodes || nodes.length === 0) return undefined;
  const name = members.list(tokenId);
  const param = minimal ? '' : 'token: unknown';
  const inline = directList(graph, tokenId, minimal, members);
  return {
    tokenId,
    entry: { keyExpression: resolveTokenKey(nodes[0].service, getImport), accessor: name },
    method: `private ${name}(${param}): unknown[] {
    ${inline}
  }`,
    inline,
  };
}

/**
 * resolveAll for the optimized emitter. Same shape in sync and async containers:
 * `resolveAll` checks the entry, `_resolveAllInternal` lists every local multi token.
 * Closed: the public method lists the exported multi roots only, and the internal
 * one lists `internalIds` (the multi tokens a factory context still reads), not every token.
 *
 * Both methods read a table of the class (dispatchEmitter.ts), one reader per multi token: `_resolveAllInternal`
 * reads `__neoLists`, the closed public method reads `__neoRootLists`, which holds the exported roots and nothing
 * else. The caller declares each table over the readers it keeps: `publicLists` for `__neoRootLists`, and
 * `internalLists` for `__neoLists` when it emits `_resolveAllInternal`. A table of at most `linearMax` readers is read
 * as linear cases, the body of each reader inline, and the caller declares no table for it.
 */
export function generateDirectResolveAll(
  context: EmitContext,
  linearMax: number,
  internalIds: Iterable<TokenId> = context.graph.multiNodes?.keys() ?? [],
): { publicMethod: string; internalMethod: string; publicLists: ListReader[]; internalLists: ListReader[] } {
  const { graph, getImport, hasAsync, closed, minimal, className, reconfigurable, parents, members } = context;
  const tokenType = context.manyNames.token;
  const tail = legacyResolveAll(!minimal, parents);
  const spelled = otherSpelledTokens(graph, getImport, context.getForeignImport);
  const open = parentOpenCheck(hasAsync, minimal, reconfigurable, parents);
  const guard = `${boundGuard(graph, 'resolveAll()')}${hasAsync ? `this._guardPublic('resolveAll()');\n    ` : ''}`;
  const readersFor = (ids: Iterable<TokenId>): ListReader[] => {
    const readers: ListReader[] = [];
    for (const tokenId of ids) {
      const reader = listReader(graph, getImport, tokenId, minimal, members);
      if (reader) readers.push(reader);
    }
    return readers;
  };
  const readFor = (readers: readonly ListReader[], field: string): string => {
    if (readers.length === 0) return '';
    const entries = readers.map((reader) => ({ ...reader.entry, inline: reader.inline }));
    return dispatchIsLinear(entries, linearMax) ? emitLinearRead(entries, 'list') : emitDispatchRead(className, field, 'list');
  };
  const listed = new Set(internalIds), internalLists = readersFor(listed);
  const internalMethod = `${listOverload('private', '_resolveAllInternal')}
    ${open}
    ${readFor(internalLists, '__neoLists')}${forwardingLines(spelled.filter((token) => parents || listed.has(token.id)), '_resolveAllInternal', className)}
    ${tail}
  }`;
  if (!closed) {
    return {
      publicMethod: `${listOverload('public', 'resolveAll', tokenType)}
    ${guard}return this._resolveAllInternal(token);
  }`,
      internalMethod,
      publicLists: [],
      internalLists,
    };
  }
  const publicLists = readersFor(graph.publicMultiRoots ?? []);
  return {
    publicMethod: `${listOverload('public', 'resolveAll', tokenType)}
    ${guard}this._assertRoot(token, true);
    ${open}
    ${readFor(publicLists, '__neoRootLists')}${forwardingLines(spelled.filter((token) => graph.publicMultiRoots?.includes(token.id)), 'resolveAll', className)}
    ${tail}
  }`,
    internalMethod,
    publicLists,
    internalLists,
  };
}

/**
 * `_neoParent(token)`: the read of a token a `useContainer` parent provides, for an alias whose target the parent owns.
 * It is the delegation loop of the generic resolver without its resolve event: the event of the read is the alias
 * token's, the caller fires it. The parent answers a token it does not know with `NeoServiceNotFoundError`, which is
 * the one error the loop skips.
 */
export function parentReadMethod(notFoundErrorClassName: string, className: string, formatToken = `${className}.formatToken`): string {
  return `private _neoParent(token: unknown): unknown {
    if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);
                    this._neoBorrow(legacyResult);
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof ${realm('Error')} && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

    throw new ${notFoundErrorClassName}(\`[\${this.name}] Service not found or token not registered: \${${formatToken}(token)}\`);
  }`;
}

/**
 * `_neoCtorArg(token)`: the parent read a constructor argument uses. Same delegation, override check, resolve
 * event and not-found error as the generic tail, and no `_neoBorrow`: the slot stores `new C(arg)`, not `arg`.
 * `overrides` is `mock` when the class has `_mock` (optimized, test overrides on), `inline` for the reference
 * resolver's own block, `none` when that resolver does not check overrides. `bound` is the public `resolve`
 * guard, and only when the argument used to call it.
 */
export function ctorArgReadMethod(
  context: EmitContext,
  notify: boolean,
  overrides: 'mock' | 'inline' | 'none',
  bound: string,
): string {
  const { graph, getImport, notFoundErrorClassName, hasAsync, minimal, reconfigurable, parents } = context;
  const formatToken = context.refs.formatToken;
  const noted = notify ? '\n      this.notifyResolve(token, overridden);' : '';
  const override = overrides === 'mock'
    ? `if (this.overrides.has(token)) {
      const overridden = this._mock(token);${noted}
      return overridden;
    }`
    : overrides === 'inline'
      ? `if (this.overrides.has(token)) {
      if (!this.instances.has(token)) {
        const __neoStandIn = this.overrides.get(token)!();
        this.instances.set(token, __neoStandIn);
        this._neoBorrow(__neoStandIn);
      }
      const overridden = this.instances.get(token);${noted}
      return overridden;
    }`
      : '';
  const missing = `throw new ${notFoundErrorClassName}(\`[\${this.name}] Service not found or token not registered: \${${formatToken}(token)}\`);`;
  const event = notify ? '\n                    this.notifyResolve(token, legacyResult);' : '';
  const tail = parents
    ? `if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);${event}
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof ${realm('Error')} && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

    ${missing}`
    : missing;
  const multi = generateMultiResolveGuard(graph, getImport, hasAsync);
  return `private _neoCtorArg<T>(token: unknown): T;
  private _neoCtorArg(token: unknown): unknown {
    ${bound}${parentOpenCheck(hasAsync, minimal, reconfigurable, parents)}
    ${multi}
    ${override}
    ${tail}
  }`;
}

/** True when an alias of the graph ends at a token a parent provides: the class then needs `_neoParent`. */
export function readsParentForAlias(graph: DependencyGraph): boolean {
  const plan = aliasPlanOf(graph);
  if (plan === undefined) return false;
  for (const tokenId of graph.nodes.keys()) {
    if (plan.isAlias(tokenId) && !plan.isLocal(tokenId)) return true;
  }
  return false;
}

/**
 * Reference emitter. One table from each alias to its canonical target, and one reader of the canonical targets that
 * honours an override of the target first, whether the target is local or a parent's (an alias is never overridden itself). The generic resolver looks a token up
 * in the table before it reads its own cases, so a chain of any length is one lookup.
 */
export function generateAliasMembers(context: EmitContext): { members: string; step: string } | undefined {
  const { graph, getImport, getForeignImport, className, notFoundErrorClassName } = context;
  const formatToken = context.refs.formatToken;
  const plan = aliasPlanOf(graph);
  if (plan === undefined) return undefined;
  const rows: string[] = [];
  const reads: string[] = [];
  const read = new Set<TokenId>();
  for (const [tokenId, node] of graph.nodes) {
    if (!plan.isAlias(tokenId)) continue;
    const target = plan.canonicalOf(tokenId);
    const targetNode = graph.nodes.get(target);
    const local = plan.isLocal(tokenId);
    const targetKey = local && targetNode ? resolveTokenKey(targetNode.service, getImport) : parentTokenKey(graph, target, getForeignImport);
    rows.push(`[${resolveTokenKey(node.service, getImport)}, ${targetKey}]`);
    if (!local || read.has(target)) continue;
    read.add(target);
    reads.push(`if (target === ${targetKey}) return this.resolveLocal(${targetKey});`);
  }
  const parent = readsParentForAlias(graph);
  const members = `private static readonly __neoAliases = new ${realm('Map')}<unknown, unknown>([
    ${rows.join(',\n    ')}
  ]);

  private _neoAliasRead(target: unknown): unknown {
    if (this.overrides.has(target)) {
      if (!this.instances.has(target)) {
        const __neoMock = this.overrides.get(target)!();
        this.instances.set(target, __neoMock);
        this._neoBorrow(__neoMock);
      }
      return this.instances.get(target);
    }
    ${reads.join('\n    ')}
    ${parent ? 'return this._neoParent(target);' : 'return undefined;'}
  }${parent ? `\n\n  ${parentReadMethod(notFoundErrorClassName, className, formatToken)}` : ''}`;
  const step = `// 0b. An alias answers what its target answers. The event is the alias token's, never the target's.
    const __neoCanonical = ${className}.__neoAliases.get(token);
    if (__neoCanonical !== undefined) {
      const __neoAliased = this._neoAliasRead(__neoCanonical);
      this.notifyResolve(token, __neoAliased);
      return __neoAliased;
    }
`;
  return { members, step };
}
