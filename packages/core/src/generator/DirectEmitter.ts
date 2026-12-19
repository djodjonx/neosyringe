import type { DependencyGraph, TokenId } from '../model/graph';
import {
  concat,
  fragment,
  generatedCopy,
  generatedText,
  selectHelpers,
  withNeeds,
  type Fragment,
  type Helper,
  type HelperId,
  type NamePool,
  type Piece,
  type UserCopy,
  realm,
} from './fragments';
import { dispatchIsLinear, emitDispatchField, emitDispatchRead, emitLinearRead, emitSlotAccessors, slotLayout, type DispatchEntry } from './dispatchEmitter';
import { factoryLeaseHelpers } from './factoryLeaseEmitter';
import { READABLE_NAMES, type MemberNames } from './memberNames';
import { formatTokenText, inlineRefs, type HelperRefs, type ModuleHelpers } from './moduleHelpers';
import { boundGuard, boundInitializeGuard, hasScopeInputs, inputConstructor, inputMembers } from './inputEmitter';
import { DEFAULT_MANY_NAMES, emitManyAliases, emitOverrideAliases, emitResolveMany, type ManyNames } from './manyEmitter';
import { noProviderTypes, type GetProviderTypes } from './providerTypes';
import { aliasPlanOf } from '../model/aliasPlan';
import {
  aliasReadExpressions,
  constructionExpression,
  generateFactories,
  readsParentConstructorArg,
  generateMultiFactories,
  factoryContextNeeds,
  resolveTokenKey,
  type DirectReads,
  type GetImport,
} from './FactoryEmitter';
import {
  generateDirectAccessors,
  generateDirectContributions,
  generateDirectResolveAll,
  generateMultiResolveGuard,
  containerHasParent,
  legacyParentInterface,
  type ListReader,
  manyEntryGuard,
  ctorArgReadMethod,
  parentOpenCheck,
  parentReadMethod,
  readsParentForAlias,
  resolveListenerOverload,
  singleOverload,
  slotNumbers,
} from './ResolveEmitter';
import {
  asyncDisposalBase,
  installedCacheField,
  generateScopeMethod,
  generateDestroyMethod,
  generateEagerSyncInitialize,
  generateInitializeMethod,
  generateOverrideMethods,
  generateSyncInitializeMethod,
} from './LifecycleEmitter';

/**
 * Everything the optimized emitter needs from {@link Generator}. The strings are the
 * members both emitters share (state fields, helpers, debug getters), rendered once there.
 */
export interface OptimizedContainerInput {
  /** The retained graph. Pruned providers must not appear in any member below. */
  graph: DependencyGraph;
  sorted: TokenId[];
  getImport: GetImport;
  getForeignImport: GetImport;
  hasAsync: boolean;
  closed: boolean;
  /** Runtime profile. Minimal drops on(), override(), clearOverrides() and their state. */
  minimal: boolean;
  /** Full profile with test overrides: the generated class has the reconfiguration state. */
  reconfigurable: boolean;
  testOverrides: boolean;
  className: string;
  notFoundErrorClassName: string;
  eagerLines: string[];
  stateFields: string;
  rootFields: string;
  runtimeHelpers: string;
  assertRootMethod: string;
  debugGetters: string;
  /** How a user expression enters the output. Absent: generated text, no copy. */
  copy?: UserCopy;
  /** Name of the generated interface that types the `useContainer` parents. Absent: `NeoLegacyParent`. */
  legacyParentName?: string;
  /** Names of the type aliases `resolveMany` and the factory contexts are written with. Absent: the plain names. */
  manyNames?: ManyNames;
  /** The names of the per-service members. Absent: the readable names. */
  members?: MemberNames;
  /** The pool of the file: a local of a creator takes another name when the user's factory text reads it and the file declares it. Absent: the literal names. */
  names?: NamePool;
  /** The type of each getter, from the provider. Absent: every getter answers `unknown`. */
  providerTypes?: GetProviderTypes;
  /** Rows up to which a dispatch table is the linear cases and not the shared table. Each table is counted on its own rows. */
  dispatchLinearMax: number;
  /** The build asked for the observation (topic 22): the creators, the steps and the disposals are observed. Absent: off. */
  observation?: boolean;
  /**
   * The helpers of the module this class is written into (`ModuleHelpers`). Given, the class calls the module's controller factory, lease,
   * context class, policy builder and `formatToken`, and does not carry them. Absent: the class carries them, as a unit's `generate()` does.
   */
  shared?: ModuleHelpers;
  /** The installer the pure new calls (`asyncDisposalBase`). The module holds it when `shared` is set, the container writes it otherwise. */
  asyncDisposalBaseName: string;
  /** The shared async life class this container extends. Absent: the class carries its own life. */
  lifeBase?: string;
}

/** What the text of `input` calls for the helpers: the names of the module, or the members of its class. */
function refsOf(input: OptimizedContainerInput): HelperRefs {
  return input.shared === undefined ? inlineRefs(input.className) : input.shared.refs();
}

/**
 * An override is a test double that stands for the registered type, so a typed accessor reads it as that type:
 * `_mock<T>` is an overload over an `unknown` body, the same contract as `resolve<T>`.
 */
function mockMethod(): string {
  return `private _mock<T>(token: unknown): T;
  private _mock(token: unknown): unknown {
    if (!this.instances.has(token)) {
      const __neoMock = this.overrides.get(token)!();
      this.instances.set(token, __neoMock);
      this._neoBorrow(__neoMock);
    }
    return this.instances.get(token);
  }`;
}

/**
 * `on()` of the full profile. In open mode a box starts on a listener set shared by every box of the class, which stays
 * empty: `on()` gives the box a set of its own before it adds the first listener.
 */
function eventMembers(className: string, sharedListeners: boolean): string {
  const own = sharedListeners
    ? `if (this.resolveListeners === ${className}.__neoNoListeners) this.resolveListeners = new ${realm('Set')}();\n    `
    : '';
  return `/**
   * Subscribes to container events — currently only 'resolve', fired with the
   * token and the resolved instance every time resolve() succeeds (whether
   * served from cache, freshly created, an override, or a parent/legacy
   * container). Returns an unsubscribe function. A listener that throws is
   * caught and ignored.
   */
  ${resolveListenerOverload()}
    ${own}this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    if (this.resolveListeners.size === 0) return;
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }`;
}

/**
 * The override table and the resolve listeners of a box. In open mode a box that has no test overrides and no listener
 * holds no table of its own: it points at an empty one shared by the class. Nothing writes the shared tables:
 * `on()` replaces the listener set before it adds, and `override()` is refused when test overrides are off.
 */
function tableFieldsOf(className: string, single: boolean, testOverrides: boolean): string {
  const listenersArgs = '<(token: unknown, instance: unknown) => void>';
  const overridesArgs = '<unknown, () => unknown>';
  const listeners = `Set${listenersArgs}`;
  const overrides = `Map${overridesArgs}`;
  const newListeners = `new ${realm('Set')}${listenersArgs}()`;
  const newOverrides = `new ${realm('Map')}${overridesArgs}()`;
  if (!single) return `\n  private overrides = ${newOverrides};\n  private resolveListeners = ${newListeners};`;
  const sharedOverrides = testOverrides ? '' : `\n  private static readonly __neoNoOverrides = ${newOverrides};`;
  const own = testOverrides ? newOverrides : `${className}.__neoNoOverrides`;
  return `\n  private static readonly __neoNoListeners = ${newListeners};${sharedOverrides}
  private overrides: ${overrides} = ${own};
  private resolveListeners: ${listeners} = ${className}.__neoNoListeners;`;
}

/**
 * The cache of reads of a container or scope (see `emitDispatchRead`): `null` until the first miss, then `undefined`, then the chunks.
 * `instances` is still where an instance lives.
 */
function slotField(slots: ReadonlyMap<TokenId, number>): string {
  return slots.size === 0 ? '' : '\n  private _s: unknown[][] | null | undefined = null;';
}

/**
 * The store of a class of a slotted table, a static of the class: the accessor reads `instances` and stores through it in one expression.
 * A static, not a member of the prototype: V8 keeps the prototype of a class in fast mode up to 1020 properties, and a class of 1000
 * services already has 1019 (measured: one member more tripled the warm resolve). An async container journals the key while it initializes.
 */
function setMethod(className: string, hasAsync: boolean): string {
  return `private static __neoSet<T>(__neoBox: ${className}, __neoKey: unknown, __neoValue: T): T {
    __neoBox.instances.set(__neoKey, __neoValue);${hasAsync ? `
    if (__neoBox._initRunning) __neoBox._initJournal.push(__neoKey);` : ''}
    return __neoValue;
  }`;
}

function formatTokenMember(): string {
  return formatTokenText('private static formatToken');
}

/** Delegation to a useContainer parent, then the not-found error. Shared by both resolvers. */
function legacyAndNotFound(input: OptimizedContainerInput, parents: boolean): string {
  const missing = `throw new ${input.notFoundErrorClassName}(\`[\${this.name}] Service not found or token not registered: \${${refsOf(input).formatToken}(token)}\`);`;
  if (!parents) return missing;
  const notify = input.minimal ? '' : '\n                    this.notifyResolve(token, legacyResult);';
  return `if (this.legacy) {
        for (const legacyContainer of this.legacy) {
            try {
                if (legacyContainer.resolve) {
                    const legacyResult = legacyContainer.resolve(token);
                    this._neoBorrow(legacyResult);${notify}
                    return legacyResult;
                }
            } catch (e) {
                if (!(e instanceof ${realm('Error')} && e.name === 'NeoServiceNotFoundError')) throw e;
            }
        }
    }

    ${missing}`;
}

/**
 * One row per retained provider: its token, and the accessor that answers it. A pruned provider has no row, no
 * accessor, no key. Two providers never share a token: the analyzer refuses a duplicate registration.
 */
function dispatchEntries(input: OptimizedContainerInput, ids: Iterable<TokenId>, slots: ReadonlyMap<TokenId, number> = new Map()): DispatchEntry[] {
  const entries: DispatchEntry[] = [];
  const members = input.members ?? READABLE_NAMES;
  for (const tokenId of ids) {
    const node = input.graph.nodes.get(tokenId);
    if (!node || node.service.type === 'parent') continue;
    const slot = slots.get(tokenId);
    entries.push({
      keyExpression: resolveTokenKey(node.service, input.getImport),
      accessor: input.minimal ? members.direct(tokenId) : members.read(tokenId),
      ...(slot === undefined ? {} : { slot }),
    });
  }
  return entries;
}

/**
 * The sync class singletons that own a slot. Only the open dispatch table has them, and only above `dispatchLinearMax` rows (a linear table
 * has no row to answer a number, and nothing moves up to the threshold). An observed build keeps the read of every hit, so it has none.
 */
function slotsOf(input: OptimizedContainerInput): ReadonlyMap<TokenId, number> {
  if (input.closed || input.observation === true) return new Map();
  const rows = input.sorted.filter((tokenId) => {
    const node = input.graph.nodes.get(tokenId);
    return node !== undefined && node.service.type !== 'parent';
  }).length;
  if (rows === 0 || rows <= input.dispatchLinearMax) return new Map();
  return slotNumbers(input.graph, input.sorted);
}

function overrideBlock(input: OptimizedContainerInput): string {
  if (input.minimal || !input.testOverrides) return '';
  return `// An overridden token always wins, even over a cached real instance.
    if (this.overrides.has(token)) {
      const overridden = this._mock(token);
      this.notifyResolve(token, overridden);
      return overridden;
    }`;
}

/**
 * The guards come before the table read: state, parents, the refused multi token, the override that wins over a
 * cached instance. A table miss falls through to the parent containers and to the not-found error.
 */
function resolveInterior(input: OptimizedContainerInput, read: string, multiGuard: string, parents: boolean): string {
  return `${parentOpenCheck(input.hasAsync, input.minimal, input.reconfigurable, parents)}
    ${multiGuard}
    ${overrideBlock(input)}
    ${read}
    ${legacyAndNotFound(input, parents)}`;
}

/**
 * A table is declared only when a row can be served from it, and only when it has more than `dispatchLinearMax` rows:
 * a smaller one is the linear cases, read in place and declared nowhere.
 */
function tableRead(input: OptimizedContainerInput, field: string, entries: readonly DispatchEntry[]): string {
  if (entries.length === 0) return '';
  if (dispatchIsLinear(entries, input.dispatchLinearMax)) return emitLinearRead(entries, 'single');
  return emitDispatchRead(input.className, field, 'single', entries.some((entry) => entry.slot !== undefined) ? { listeners: !input.minimal, layout: slotLayout(slotCount(entries)) } : undefined);
}

/** The slots of a table: its number rows. */
function slotCount(entries: readonly DispatchEntry[]): number {
  return entries.filter((entry) => entry.slot !== undefined).length;
}

/** The table, and for a table with slots the static array of the accessors that serve them. */
function tableField(input: OptimizedContainerInput, field: string, entries: readonly DispatchEntry[]): string {
  if (entries.length === 0 || dispatchIsLinear(entries, input.dispatchLinearMax)) return '';
  const table = emitDispatchField(input.className, field, entries);
  const slotted = entries.filter((entry) => entry.slot !== undefined).sort((left, right) => (left.slot ?? 0) - (right.slot ?? 0));
  if (slotted.length === 0) return table;
  return `${table}\n\n  ${emitSlotAccessors(input.className, field, slotted.map((entry) => entry.accessor))}`;
}

/**
 * Public resolve plus the internal dispatcher.
 * Open: `_resolveInternal` reads `__neoDispatch`, one row per local provider.
 * Closed: `resolve` reads `__neoRoots`, one row per exported root, and never reaches the generic dispatcher.
 * The dispatcher has rows for the local providers only when an opaque factory may ask for any token;
 * otherwise it serves parent tokens alone, a declared local dependency has its own accessor.
 * `internalTable` is declared with `_resolveInternal`, `rootsTable` with the closed `resolve`.
 */
function resolveMethods(
  input: OptimizedContainerInput,
  listLocals: boolean,
  tokenType: string,
  parents: boolean,
  slots: ReadonlyMap<TokenId, number>,
): { publicMethod: Fragment; internalMethod: string; internalTable: string; rootsTable: string } {
  const guard = `${boundGuard(input.graph, 'resolve()')}${input.hasAsync ? 'this._guardPublic();\n    ' : ''}`;
  const multiGuard = generateMultiResolveGuard(input.graph, input.getImport, input.hasAsync);
  const local = dispatchEntries(input, listLocals ? input.sorted : [], slots);
  const internalMethod = `${singleOverload('private', '_resolveInternal')}
    ${resolveInterior(input, tableRead(input, '__neoDispatch', local), multiGuard, parents)}
  }`;
  const internalTable = tableField(input, '__neoDispatch', local);
  if (!input.closed) {
    // The open public method calls the dispatcher, so it asks for it.
    return {
      publicMethod: withNeeds(fragment`${singleOverload('public', 'resolve', tokenType)}
    ${guard}return this._resolveInternal(token);
  }`, ['resolveSingle']),
      internalMethod,
      internalTable,
      rootsTable: '',
    };
  }
  const roots = dispatchEntries(input, input.graph.publicRoots ?? []);
  return {
    publicMethod: fragment`${singleOverload('public', 'resolve', tokenType)}
    ${guard}this._assertRoot(token, false);
    ${resolveInterior(input, tableRead(input, '__neoRoots', roots), '', parents)}
  }`,
    internalMethod,
    internalTable,
    rootsTable: tableField(input, '__neoRoots', roots),
  };
}

function joined(members: readonly string[]): string {
  return members.filter((member) => member !== '').join('\n\n  ');
}

/**
 * The readers of the multi tokens, and the two tables over them: `__neoRootLists` over the exported roots
 * (closed), `__neoLists` over the internal tokens when `_resolveAllInternal` is emitted. A token that is both
 * has one reader and a row in each table. Each table is decided on its own rows; a reader is a member only for a table
 * that is read from the `Map`, a linear table has the body inline.
 */
function listMembers(
  input: OptimizedContainerInput,
  publicLists: readonly ListReader[],
  internalLists: readonly ListReader[],
): string[] {
  const rows = (lists: readonly ListReader[]): DispatchEntry[] => lists.map((reader) => reader.entry);
  const isTable = (lists: readonly ListReader[]): boolean =>
    lists.length > 0 && !dispatchIsLinear(rows(lists), input.dispatchLinearMax);
  const rootsAsTable = isTable(publicLists);
  const internalAsTable = isTable(internalLists);
  const readers = new Map<TokenId, ListReader>();
  for (const reader of [...(internalAsTable ? internalLists : []), ...(rootsAsTable ? publicLists : [])]) {
    if (!readers.has(reader.tokenId)) readers.set(reader.tokenId, reader);
  }
  return [
    ...[...readers.values()].map((reader) => reader.method),
    ...(rootsAsTable ? [emitDispatchField(input.className, '__neoRootLists', rows(publicLists), 'list')] : []),
    ...(internalAsTable ? [emitDispatchField(input.className, '__neoLists', rows(internalLists), 'list')] : []),
  ];
}

/**
 * Optimized container class. The reference emitter in {@link Generator} stays the
 * witness (ADR007, "Comparaisons et instrumentation"); this one emits an accessor per
 * registration that calls its dependencies directly, with the state of one container
 * or scope in `instances`.
 *
 * Full profile: same events, overrides and invalidation as the reference.
 * Minimal profile: CoreContainer only. No on/override/clearOverrides, no overrides map,
 * no listeners, no notify branch. Destroy, initialize and createScope are unchanged.
 */
/** Body of the one constructor a container that extends the shared life class runs. The base declares the fields and has no constructor; the container holds their initializers as class fields. */
function lifeConstructorBody(): string {
  return 'super(); this.name = name;';
}

export function emitOptimizedContainer(input: OptimizedContainerInput): Fragment {
  const { graph, sorted, getImport, getForeignImport, hasAsync, closed, minimal } = input;
  const copy = input.copy ?? generatedCopy;
  const parentName = input.legacyParentName ?? 'NeoLegacyParent';
  const parents = containerHasParent(graph);
  const manyNames = input.manyNames ?? DEFAULT_MANY_NAMES;
  const providerTypes = input.providerTypes ?? noProviderTypes;
  const memberNames = input.members ?? READABLE_NAMES;
  const direct: DirectReads = { notify: !minimal, members: memberNames };
  const honourOverrides = !minimal && input.testOverrides;
  // Full profile, open mode: one `_get_` accessor per registration. A sync class provider has no other reader, so its
  // accessor builds it in place and its creator is not emitted. Closed mode keeps its creators (an eager root calls
  // one) and its `_direct_` accessors; the minimal profile has no `_get_`.
  const unified = !minimal && !closed;
  const observation = input.observation === true;
  // Above the table threshold, a sync class singleton of an open container has a numbered row: a read of it is answered from the cache `_s`.
  const slots = slotsOf(input);
  const refs = refsOf(input);
  const inlined = new Map<TokenId, string>();
  const inlinedNeeds: HelperId[] = [];
  // The target of an alias is read by `_direct_`, which the unified form does not have: it keeps its creator and its two accessors.
  // An observed build keeps every creator: the construct is observed where it is built, and an inlined one has no method.
  const aliases = aliasPlanOf(graph);
  if (unified && !observation) {
    for (const tokenId of sorted) {
      const node = graph.nodes.get(tokenId);
      // Only a class registration has an implementation class (packages/core/src/analyzer/graphAdapter.ts:401-454).
      const reference = node?.service.implementationClass;
      if (!node || !reference) continue;
      if (aliases?.localTargets.has(tokenId)) continue;
      inlined.set(tokenId, constructionExpression(node, reference, graph, getImport, getForeignImport, hasAsync, closed, direct, providerTypes).expression);
    }
  }
  // Minimal profile: the `_direct_` accessor is the one reader of a sync class creator, so it builds the class in place
  // (and an alias target needs no exception: its `_direct_` stays). An async provider is built by the initialize step, an
  // eager root by the eager line of initialize, a scope input has no class: each keeps its creator. The helpers the
  // arguments call (a parent read, a generic resolver of closed mode) are asked for here, as the creator asked for them.
  if (minimal && !observation) {
    const eager = new Set<TokenId>(graph.eagerRoots ?? []);
    for (const tokenId of sorted) {
      const node = graph.nodes.get(tokenId);
      const reference = node?.service.implementationClass;
      if (!node || !reference || node.service.isAsync || node.service.inputSlot !== undefined || eager.has(tokenId)) continue;
      const built = constructionExpression(node, reference, graph, getImport, getForeignImport, hasAsync, closed, direct, providerTypes);
      inlined.set(tokenId, built.expression);
      inlinedNeeds.push(...built.needs);
    }
  }
  const creators = [
    ...generateFactories(graph, sorted, getImport, getForeignImport, hasAsync, closed, direct, copy, providerTypes, input.className, new Set(inlined.keys()), manyNames, observation, refs, input.names),
    ...generateMultiFactories(graph, getImport, getForeignImport, hasAsync, closed, direct, copy, providerTypes, input.className, manyNames, observation, refs, input.names),
  ];
  const accessors = [
    ...generateDirectAccessors(graph, sorted, getImport, hasAsync, { minimal, honourOverrides, single: unified }, refs.formatToken, providerTypes, inlined, aliasReadExpressions(graph, getImport, getForeignImport, providerTypes, honourOverrides, memberNames), memberNames, slots, input.className),
    ...generateDirectContributions(graph, hasAsync, providerTypes, memberNames),
  ];
  const needs = factoryContextNeeds(graph);
  const listLocals = !closed || needs.opaque;
  const resolve = resolveMethods(input, listLocals, manyNames.token, parents, slots);
  const resolveAll = generateDirectResolveAll(
    graph,
    getImport,
    hasAsync,
    closed,
    minimal,
    input.className,
    input.dispatchLinearMax,
    listLocals ? undefined : needs.multiAll,
    manyNames.token,
    input.reconfigurable,
    parents,
    memberNames,
  );
  const resolveAllPublic = withNeeds(fragment`${resolveAll.publicMethod}`, closed ? [] : ['resolveAll']);

  // Each generic resolver is declared only when a fragment asks for it. Open: the public methods
  // call it. Closed: only a factory that reads a parent token, a declared multi token or any token
  // (opaque) does. The emitters declare that; no text, user text included, is searched.
  const catalog: Helper[] = [
    { id: 'resolveSingle', parts: [generatedText(joined([resolve.internalMethod, resolve.internalTable]))], needs: [] },
    { id: 'resolveAll', parts: [generatedText(resolveAll.internalMethod)], needs: [] },
    ...factoryLeaseHelpers(input.className, manyNames),
  ];
  // Deviation from the spec's `linkHelpers`: the helpers are kept in their slots (after `resolve`,
  // after `resolveAll`) and not put before every root, because moving them would change the
  // emitted class. `selectHelpers` is the first half of `linkHelpers`: same catalog, same needs.
  const linked = new Map(
    selectHelpers([...creators, withNeeds(fragment``, inlinedNeeds), resolve.publicMethod, resolveAllPublic], catalog).map((helper) => [helper.id, helper]),
  );

  const initialize = hasAsync
    ? generateInitializeMethod(graph, sorted, getImport, hasAsync, refs.formatToken, input.eagerLines, minimal, input.className, observation, input.reconfigurable, parents, input.lifeBase === undefined ? 'inline' : 'run', memberNames)
    : input.eagerLines.length > 0
      ? generateEagerSyncInitialize(input.eagerLines, minimal, boundInitializeGuard(graph), input.reconfigurable)
      : generateSyncInitializeMethod(minimal, boundInitializeGuard(graph), input.reconfigurable);
  const destroy = generateDestroyMethod(graph, sorted, getImport, refs.formatToken, hasAsync, minimal, observation, input.reconfigurable, slots.size > 0);
  const tableFields = minimal ? '' : tableFieldsOf(input.className, unified, input.testOverrides);
  const lifeHead = input.runtimeHelpers + input.assertRootMethod;
  const members: Piece[] = [
    ...(lifeHead.trim() === '' ? [] : [lifeHead]),
    initialize,
    generateScopeMethod(graph, input.className, hasAsync, refs.formatToken, minimal, observation, input.reconfigurable, parents),
  ];
  // The policy and the lease of the declared factories, and the context class every factory shares: only the helpers a creator asks for.
  // Shared, they are written once for the module, and the class only calls them.
  for (const id of ['factoryPolicy', 'factoryLease', 'factoryContext'] as const) {
    const factoryHelper = linked.get(id);
    if (factoryHelper === undefined) continue;
    if (input.shared === undefined) members.push(factoryHelper);
    else input.shared.claim(id);
  }
  if (!minimal) {
    members.push(generateOverrideMethods(graph, sorted, getImport, hasAsync, input.testOverrides, manyNames, refs.formatToken, observation, slots.size > 0));
    members.push(eventMembers(input.className, unified));
  }
  if (honourOverrides) members.push(mockMethod());
  members.push(resolve.publicMethod);
  if (resolve.rootsTable !== '') members.push(resolve.rootsTable);
  const single = linked.get('resolveSingle');
  if (single) members.push(single);
  if (input.shared === undefined) members.push(formatTokenMember());
  else input.shared.claim('formatToken');
  if (slots.size > 0) members.push(setMethod(input.className, hasAsync));
  members.push(destroy, resolveAllPublic);
  if (readsParentForAlias(graph)) members.push(parentReadMethod(input.notFoundErrorClassName, input.className, refs.formatToken));
  if (readsParentConstructorArg(graph, sorted)) {
    members.push(ctorArgReadMethod(
      graph,
      getImport,
      input.notFoundErrorClassName,
      refs.formatToken,
      hasAsync,
      minimal,
      input.reconfigurable,
      parents,
      !minimal,
      honourOverrides ? 'mock' : 'none',
      '',
    ));
  }
  // A public member: it loops over the public `resolve`, so a token has the guard, the closed-root check and the events of a single call.
  members.push(emitResolveMany(`${boundGuard(graph, 'resolveMany()')}${manyEntryGuard(hasAsync, minimal, input.reconfigurable, parents)}`, manyNames));
  const many = linked.get('resolveAll');
  if (many) members.push(many);
  members.push(...listMembers(input, resolveAll.publicLists, many ? resolveAll.internalLists : []));
  members.push(input.debugGetters);

  const overrideAliases = !minimal ? `\n${emitOverrideAliases(manyNames)}` : '';
  const container = fragment`${emitManyAliases(manyNames)}${overrideAliases}

${parents ? `${legacyParentInterface(parentName)}\n\n` : ''}class ${input.notFoundErrorClassName} extends ${realm('Error')} {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

${input.shared === undefined ? `${asyncDisposalBase(input.asyncDisposalBaseName)}\n\n` : ''}// -- Container --
class ${input.className}${input.lifeBase === undefined ? '' : ` extends ${input.lifeBase}`} {
  ${installedCacheField(input.className)}
  private instances = new ${realm('Map')}<unknown, unknown>();${slotField(slots)}${tableFields}
  ${input.stateFields}${input.rootFields}

  // -- Factories --
  ${concat(creators, '\n  ')}

  // -- Accessors --
  ${accessors.join('\n  ')}

  ${hasScopeInputs(graph)
    ? `${inputConstructor(parentName, 'NeoContainer', parents)}\n\n  ${inputMembers(graph, input.className, refs.formatToken)}`
    : input.lifeBase === undefined
      ? parents
        ? `constructor(
    private legacy?: ${parentName}[],
    private name: string = 'NeoContainer'
  ) {}`
        : `constructor(
    private name: string = 'NeoContainer'
  ) {}`
      : parents
        ? `constructor(
    private legacy?: ${parentName}[],
    name: string = 'NeoContainer'
  ) { ${lifeConstructorBody()} }`
        : `constructor(name: string = 'NeoContainer') { ${lifeConstructorBody()} }`}

  ${concat(members, '\n\n  ')}
}`;
  // Every need is met by a helper above: what leaves here asks for nothing.
  return { parts: container.parts, needs: [] };
}
