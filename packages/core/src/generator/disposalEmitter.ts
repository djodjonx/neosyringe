import { OVERRIDE_KEY, otherSpelledTokens, overrideKeyMember, resolveTokenKey } from './tokenKeys';
import type { DependencyGraph, DependencyNode, ServiceDefinition, TokenId } from '../model/graph';
import { multiRegistrationKey } from './FactoryEmitter';
import type { EmitContext, GetImport } from './emitContext';
import { emitOverrideMany, overrideManySignatures, overrideSignatures, type ManyNames } from './manyEmitter';
import { hasScopeInputs, inputDestroyMethod } from './inputEmitter';
import { isBorrowedInstance, overrideTokenChecks } from './ResolveEmitter';
import { aliasPlanOf, orderingDependencies } from '../model/aliasPlan';
import { stableOrder } from './stepOrder';
import { realm } from './fragments';
import { followMembers } from './followEmitter';

export { followStatement } from './followEmitter';

/** The disposal slots of a container, and the members that dispose them: override(), clearOverrides() and destroy(). */

/**
 * What a cached singleton is read as when it is disposed. The cache holds `unknown`; one assertion
 * per read states what the slot guarantees. `unguarded`: the analyzer found a `dispose` method, so the
 * call is made as is (a missing one throws the same TypeError as before). `guarded`: the factory may
 * return anything, or the disposer is keyed by a symbol, so `_neoDisposer` looks it up first.
 */
const DISPOSABLE = '{ dispose(): unknown }';

function destroyJoinPrefix(): string {
  return `if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return ${realm('Promise')}.resolve();`;
}

interface DisposalSlot {
  id: string;
  tokenKey: string;
  isAsync: boolean;
  guarded: boolean;
  late: boolean;
  /** A plain `dispose()` of a container of `COMPACT_FROM` slots: the skip object answers it too, so the slot has no test. */
  compact?: boolean;
}

/** Disposal slots from which the calls of `dispose()` are written without their test. A shorter list keeps the plain form. */
const COMPACT_FROM = 16;

/**
 * The static member of the container class that `_neoTake` answers when a slot has nothing to dispose, in a container with
 * compact slots: its `dispose` does nothing. It is not the seen set: a property added to a `Set` made `destroy()` slow (#636).
 */
const SKIP_MEMBER = '__neoSkip';

/** The local a slot with a test knows the skip object by. As long as `__neoSeen`, so a slot costs no byte. */
const SKIP_LOCAL = '__neoNone';

/** True when the slots are written with a skip object: some are compact, and an observed container writes none so. */
function hasSkip(slots: DisposalSlot[], observation: boolean): boolean {
  return !observation && slots.some((slot) => slot.compact);
}

/**
 * The declaration of the key a body that holds the slots `body` is disposing. It names the skip object too when one of
 * them tests for it: in one declaration, as the bytes per service of a chunked container are budgeted.
 */
function keyDeclaration(body: DisposalSlot[], skipped: boolean, className: string): string {
  const skip = skipped && body.some((slot) => !slot.compact) ? `, ${SKIP_LOCAL} = ${className}.${SKIP_MEMBER}` : '';
  return `let __neoK: unknown${skip};`;
}

function slotLines(body: DisposalSlot[], immediateAwait: boolean, observation: boolean, skipped: boolean): string[] {
  return body.map((slot) => disposeSlot(slot, immediateAwait, observation, skipped ? SKIP_LOCAL : '__neoSeen'));
}

/**
 * Edges between disposal slots, including through a registration that is not a slot.
 * A dependency that is a slot is one edge and the walk stops. A dependency that is not a slot (no disposer, a
 * transient, a borrowed value, a parent) is walked through. A dependency that names a multi token visits each
 * `multi:<token>:<index>`. One memo per registration, and an explicit stack: a long chain does not recurse.
 */
function slotDependencies(
  graph: DependencyGraph,
  slots: ReadonlySet<string>,
  edge: (first: string, later: string) => void,
): void {
  const plan = aliasPlanOf(graph);
  const own = new Map<string, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) own.set(`node:${tokenId}`, node);
  for (const [tokenId, nodes] of graph.multiNodes ?? []) {
    nodes.forEach((node, index) => own.set(`multi:${tokenId}:${index}`, node));
  }

  const memo = new Map<string, ReadonlySet<string>>();
  const onStack = new Set<string>();
  const stack: Array<{ id: string; pending: string[]; index: number; acc: Set<string> }> = [];

  const registrationsOf = (dependency: TokenId): string[] => {
    const found: string[] = [];
    if (graph.nodes.has(dependency)) found.push(`node:${dependency}`);
    const many = graph.multiNodes?.get(dependency);
    if (many) for (let index = 0; index < many.length; index += 1) found.push(`multi:${dependency}:${index}`);
    return found;
  };

  const start = (id: string): void => {
    if (memo.has(id) || onStack.has(id)) return;
    const node = own.get(id);
    if (!node) return;
    if (slots.has(id)) {
      memo.set(id, new Set([id]));
      return;
    }
    const pending: string[] = [];
    for (const dependency of orderingDependencies(plan, node.dependencies)) {
      for (const registration of registrationsOf(dependency)) pending.push(registration);
    }
    stack.push({ id, pending, index: 0, acc: new Set() });
    onStack.add(id);
  };

  const reach = (id: string): void => {
    start(id);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (!frame) break;
      if (frame.index >= frame.pending.length) {
        stack.pop();
        onStack.delete(frame.id);
        memo.set(frame.id, frame.acc);
        continue;
      }
      const next = frame.pending[frame.index];
      if (next === undefined) break;
      const known = memo.get(next);
      if (known) {
        for (const item of known) frame.acc.add(item);
        frame.index += 1;
        continue;
      }
      if (onStack.has(next)) {
        frame.index += 1;
        continue;
      }
      start(next);
      const ready = memo.get(next);
      if (ready) {
        for (const item of ready) frame.acc.add(item);
        frame.index += 1;
      }
    }
  };

  for (const [id, node] of own) {
    if (!slots.has(id)) continue;
    const targets: string[] = [];
    for (const dependency of orderingDependencies(plan, node.dependencies)) {
      for (const registration of registrationsOf(dependency)) targets.push(registration);
    }
    for (const target of targets) reach(target);
    for (const target of targets) {
      const found = memo.get(target);
      if (found === undefined) continue;
      if (slots.has(target)) edge(id, target);
      else for (const reached of found) edge(id, reached);
    }
  }
}

function slotKind(service: ServiceDefinition): 'skip' | 'unguarded' | 'guarded' {
  if (service.lifecycle === 'transient' || service.type === 'parent') return 'skip';
  if (isBorrowedInstance(service)) return 'skip';
  if (service.symbolDisposer) return 'guarded';
  if (service.isDisposable || service.isAsyncDisposable) return 'unguarded';
  if (service.type === 'factory') return 'guarded';
  return 'skip';
}

/**
 * True when the container calls `_neoDisposer`: an async container (the rollback of a failed initialization) or a
 * graph with a slot that may hold a symbol disposer. A graph of `dispose()` classes names no symbol.
 */
export function needsDisposer(graph: DependencyGraph, hasAsync: boolean): boolean {
  if (hasAsync) return true;
  for (const node of graph.nodes.values()) {
    if (slotKind(node.service) === 'guarded') return true;
  }
  if (graph.multiNodes) {
    for (const nodes of graph.multiNodes.values()) {
      if (nodes.some((node) => slotKind(node.service) === 'guarded')) return true;
    }
  }
  return false;
}

/** A factory-built slot that has another slot after it is awaited, as a slot with an asynchronous disposer is. */
function combinedDisposals(
  graph: DependencyGraph,
  sorted: TokenId[],
  getImport: GetImport,
): { slots: DisposalSlot[]; awaitClose: boolean } {
  const slots: DisposalSlot[] = [];
  const seen = new Set<string>();
  const factoryBuilt = new Set<string>();
  const add = (id: string, service: ServiceDefinition, tokenKey: string, kind: 'unguarded' | 'guarded') => {
    if (seen.has(id)) return;
    seen.add(id);
    if (service.type === 'factory') factoryBuilt.add(id);
    slots.push({
      id,
      tokenKey,
      isAsync: !!service.isAsyncDisposable,
      guarded: kind === 'guarded',
      late: false,
    });
  };

  for (const tokenId of [...sorted].reverse()) {
    const node = graph.nodes.get(tokenId);
    if (!node) continue;
    const kind = slotKind(node.service);
    if (kind === 'skip') continue;
    add(`node:${tokenId}`, node.service, resolveTokenKey(node.service, getImport), kind);
  }

  if (graph.multiNodes) {
    for (const [tokenId, nodes] of graph.multiNodes) {
      nodes.forEach((node, index) => {
        const kind = slotKind(node.service);
        if (kind === 'skip') return;
        add(`multi:${tokenId}:${index}`, node.service, multiRegistrationKey(node, tokenId, index), kind);
      });
    }
  }

  slots.sort((left, right) => Number(left.isAsync) - Number(right.isAsync));

  const before = new Map<string, Set<string>>();
  const edge = (first: string, later: string) => {
    if (!seen.has(first) || !seen.has(later) || first === later) return;
    const set = before.get(later) ?? new Set<string>();
    set.add(first);
    before.set(later, set);
  };
  slotDependencies(graph, seen, edge);
  const ordered = stableOrder(slots, before);

  const hasLater = new Set<string>();
  for (const predecessors of before.values()) {
    for (const id of predecessors) hasLater.add(id);
  }
  const blocking = new Set(ordered.filter((slot) => slot.isAsync || (factoryBuilt.has(slot.id) && hasLater.has(slot.id))).map((slot) => slot.id));
  let changed = true;
  while (changed) {
    changed = false;
    for (const slot of ordered) {
      if (blocking.has(slot.id)) continue;
      const preds = before.get(slot.id);
      if (preds && [...preds].some((pred) => blocking.has(pred))) {
        blocking.add(slot.id);
        changed = true;
      }
    }
  }
  for (const slot of ordered) slot.late = blocking.has(slot.id);
  // Whatever a disposer returns may be a promise (a `dispose(): void` can return one), so any slot closes asynchronously.
  const awaitClose = ordered.length > 0;
  if (ordered.length >= COMPACT_FROM) for (const slot of ordered) slot.compact = !slot.guarded;
  return { slots: ordered, awaitClose };
}

/** The registration a disposal slot reports under when the container is observed (topic 22). */
function registrationOf(slot: DisposalSlot): string {
  return JSON.stringify(slot.id.startsWith('node:') ? slot.id.slice('node:'.length) : slot.id);
}

/**
 * The shared members of the disposal slots, written once per class (stage F, contributing/benchmarks/stage-f-compile-overhead.md).
 * The protocol used to be inlined at every slot, which made the generated code, and its transpilation, grow with the number
 * of disposable services. A first shrink put all of it in one member that every slot called with five arguments; that
 * made the `.dispose()` call site megamorphic (a hundred classes through one site) and `destroy()` cost 1.75 times what it
 * did (contributing/benchmarks/stage-f-compile-overhead.md, "Runtime cost"). The call of the disposer therefore stays at the slot,
 * and only what calls no user code is shared:
 * - `_neoTake` reads the instance of a key from the cache; a borrowed one, one already disposed through another key
 *   (`__neoSeen`) or a key that was never built is not the slot's to dispose and answers the skip object (`__neoSkip`,
 *   or `__neoSeen` itself in a container with no compact slot), which no cache holds; a live one is marked seen before its
 *   disposer runs. A built instance costs one lookup of the cache: it is asked for its key only when it answers
 *   `undefined` (#636). Whatever else it answers, `null` included, is called
 *   at the slot, so a missing method throws the same TypeError as before;
 * - `_neoPend` is called by an early slot only for a truthy result (a falsy one is never a thenable, and a call per slot is
 *   what V8 stops inlining, #241); it wraps the promise a disposer returned with `Promise.resolve`, attaches a rejection handler when it
 *   collects it so a rejection is never unhandled, and stores the wrapped promise on `__neoPending`; the await loop
 *   of `sharedDisposalLines` then reads each outcome in slot order;
 * - `_neoLateEnd` answers a promise the disposer returned, with its rejection gathered, for the caller to await at once
 *   (a late slot, whose dependents must wait). It exists only when the graph has a late slot.
 * A member exists only when a slot of the graph reads it.
 */
function disposeSlotMembers(slots: DisposalSlot[], awaitClose: boolean, observation: boolean, className: string): string {
  const skipped = hasSkip(slots, observation);
  const none = skipped ? `${className}.${SKIP_MEMBER}` : '__neoSeen';
  const members = [
    ...(skipped ? [`private static readonly ${SKIP_MEMBER} = { dispose: (): void => {} };`] : []),
    `private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst === undefined && !this.instances.has(__neoKey)) return ${none};
    if (__neoInst != null) {
      if (this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) return ${none};
      __neoSeen.add(__neoInst);
    }
    return __neoInst;
  }`,
  ];
  if (slots.some((slot) => !slot.late)) {
    members.push(`private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = ${realm('Promise')}.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }`);
  }
  if (slots.some((slot) => slot.late)) {
    members.push(`private _neoLateEnd(__neoResult: unknown, __neoErrors: unknown[], __neoLost: unknown[], __neoKey: unknown): Promise<unknown> | undefined {
    if (!(__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function')) return undefined;
    return ${realm('Promise')}.resolve(__neoResult).then(undefined, (__neoDisposeError: unknown) => { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); });
  }`);
  }
  members.push(...disposeChunkMembers(slots, awaitClose, observation, className));
  return members.join('\n\n  ');
}

/**
 * Slots up to which the disposal is one body. A container of more slots splits the slot lines into private members of at most
 * `DISPOSAL_CHUNK_MAX` slots, called in the old order: one `try` per slot in one body stops `tspc` with TS2563 ("too large for
 * control flow analysis") at about 3000 slots. The collectors (`__neoSeen`, `__neoErrors`, `__neoLost`, `__neoPending`) belong to
 * the caller and are passed in; a failure is still gathered, and the caller throws the one `AggregateError`.
 */
const DISPOSAL_CHUNK_MAX = 128;

function chunked<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let from = 0; from < items.length; from += DISPOSAL_CHUNK_MAX) chunks.push(items.slice(from, from + DISPOSAL_CHUNK_MAX));
  return chunks;
}

/** The slots of the early and of the late run, in the order `sharedDisposalLines` runs them. */
function splitSlots(slots: DisposalSlot[]): { early: DisposalSlot[]; late: DisposalSlot[]; chunks: boolean } {
  return { early: slots.filter((slot) => !slot.late), late: slots.filter((slot) => slot.late), chunks: slots.length > DISPOSAL_CHUNK_MAX };
}

function earlyChunkName(index: number): string {
  return `_neoDisposeEarly${index}`;
}

function lateChunkName(index: number): string {
  return `_neoDisposeLate${index}`;
}

/** The members that hold the slot lines of a container of more than `DISPOSAL_CHUNK_MAX` slots. None for a smaller one. */
function disposeChunkMembers(slots: DisposalSlot[], awaitClose: boolean, observation: boolean, className: string): string[] {
  const { early, late, chunks } = splitSlots(slots);
  if (!chunks) return [];
  const defer = awaitClose && early.length > 0;
  const collectors = `__neoSeen: Set<unknown>, __neoErrors: unknown[], __neoLost: unknown[]`;
  const skipped = hasSkip(slots, observation);
  const members: string[] = [];
  chunked(early).forEach((chunk, index) => {
    const pending = defer ? ', __neoPending: unknown[]' : '';
    members.push(`private ${earlyChunkName(index)}(${collectors}${pending}): void {
    ${keyDeclaration(chunk, skipped, className)}
    ${slotLines(chunk, false, observation, skipped).join('\n    ')}
  }`);
  });
  chunked(late).forEach((chunk, index) => {
    members.push(`private async ${lateChunkName(index)}(${collectors}): Promise<void> {
    ${keyDeclaration(chunk, skipped, className)}
    ${slotLines(chunk, true, observation, skipped).join('\n    ')}
  }`);
  });
  return members;
}

/**
 * One slot of `destroy()` and of the reconfiguration. The instance is read by `_neoTake`; the disposer is called here:
 * - a `guarded` slot (the factory may return anything, or the disposer is keyed by a symbol) asks `_neoDisposer` which
 *   method to call and does nothing when there is none; an unguarded one calls `dispose()` as is. A graph with no guarded
 *   slot has no such branch;
 * - observed (topic 22), `dispose` begins before the disposer runs and ends once, with the settlement of a promise it
 *   returns or the error it throws; `_neoRest` answers what is left to wait on (nothing for a plain value, so the tail never reads `then` again and a failing getter cannot end it twice);
 * - a failure of the call is gathered in `__neoErrors`; a promise it returns is either handed to `__neoPending` (an early
 *   slot) or awaited at once (a late slot, through `_neoLateEnd`).
 */
function disposeSlot(slot: DisposalSlot, immediateAwait: boolean, observation: boolean, none: string): string {
  const tail = (result: string): string => (immediateAwait ? `__neoLate = this._neoLateEnd(${result}, __neoErrors, __neoLost, __neoK);` : `this._neoPend(${result}, __neoPending, __neoK);`);
  // The plain call of `dispose()` is a statement of its own, so the slot reads as the call it has always been.
  const finish = (call: string, own: boolean): string => {
    // An early slot reads the result into a local and hands it to `_neoPend` only when it is truthy: a falsy value is
    // never a thenable, and the member call per slot is what V8 no longer inlines into `_close` (#241).
    if (!observation && !immediateAwait) return `const __neoR = ${call}; if (__neoR) ${tail('__neoR')}`;
    if (!observation) return own ? `const __neoResult = ${call}; ${tail('__neoResult')}` : tail(call);
    return `const __neoOp = this._neoObs().begin('dispose', this._scopeId, ${registrationOf(slot)}); try { ${tail(`this._neoRest(__neoOp, ${call})`)} } catch (__neoT) { __neoOp('error', __neoT); throw __neoT; }`;
  };
  // The skip object has a `dispose` of its own, which does nothing: a compact slot calls what `_neoTake` answers.
  if (slot.compact && !observation) {
    const taken = `(this._neoTake(__neoK = ${slot.tokenKey}, __neoSeen) as ${DISPOSABLE}).dispose()`;
    const call = immediateAwait ? tail(taken) : `const __neoR = ${taken}; if (__neoR) ${tail('__neoR')}`;
    const plain = `try { ${call} } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }`;
    return immediateAwait ? `{ let __neoLate: Promise<unknown> | undefined; ${plain} if (__neoLate) await __neoLate; }` : plain;
  }
  const run = slot.guarded
    ? `const __neoD = this._neoDisposer(__neoG); if (__neoD) { ${finish('__neoD()', false)} }`
    : `const __neoInst = __neoG as ${DISPOSABLE}; ${finish('__neoInst.dispose()', true)}`;
  const body = `try { const __neoG = this._neoTake(__neoK = ${slot.tokenKey}, __neoSeen); if (__neoG !== ${none}) { ${run} } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }`;
  return immediateAwait ? `{ let __neoLate: Promise<unknown> | undefined; ${body} if (__neoLate) await __neoLate; }` : body;
}

/**
 * The failures of a disposal are gathered and thrown as one `AggregateError` (lib es2021, contributing/release/compatibility.md,
 * "Floor of the emitted code"). A graph with no disposal slot has nothing to gather: no collector, no throw, no name
 * the output's lib must provide.
 */
function disposalFailure(formatToken: string): string {
  return `new ${realm('AggregateError')}(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(${formatToken}).join(', '))`;
}

/**
 * What empties the caches of a container: the map, and the cache of reads of its slots (`_s`, DirectEmitter) when it has any.
 * A failed `initialize` rolls back from `instances` alone: the container refuses every read after it, so its cache is never read again.
 */
function clearLines(slotted: boolean): string[] {
  return slotted ? ['this.instances.clear();', 'this._s = null;'] : ['this.instances.clear();'];
}

function sharedDisposalLines(slots: DisposalSlot[], awaitClose: boolean, observation: boolean, slotted: boolean, className: string): string[] {
  if (slots.length === 0) return clearLines(slotted);
  const skipped = hasSkip(slots, observation);
  const { early, late, chunks } = splitSlots(slots);
  const keys = keyDeclaration(chunks ? [] : slots, skipped, className);
  const lines = [`const __neoSeen = new ${realm('Set')}();`, 'const __neoErrors: unknown[] = [];', 'const __neoLost: unknown[] = [];', keys];
  const defer = awaitClose && early.length > 0;
  if (defer) lines.push('const __neoPending: unknown[] = [];');
  if (chunks) {
    chunked(early).forEach((_, index) => lines.push(`this.${earlyChunkName(index)}(__neoSeen, __neoErrors, __neoLost${defer ? ', __neoPending' : ''});`));
  } else {
    lines.push(...slotLines(early, false, observation, skipped));
  }
  if (defer) {
    lines.push('for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }');
  }
  if (chunks) {
    chunked(late).forEach((_, index) => lines.push(`await this.${lateChunkName(index)}(__neoSeen, __neoErrors, __neoLost);`));
  } else {
    lines.push(...slotLines(late, true, observation, skipped));
  }
  lines.push(...clearLines(slotted));
  return lines;
}

function disposalLines(context: EmitContext, slots: DisposalSlot[], awaitClose: boolean, slotted: boolean): string[] {
  const { minimal, observation } = context;
  const formatToken = context.refs.formatToken;
  return [
    ...sharedDisposalLines(slots, awaitClose, observation, slotted, context.className),
    ...(minimal ? [] : ['this.overrides.clear();', 'this.resolveListeners.clear();']),
    ...(slots.length === 0 ? [] : [`if (__neoErrors.length > 0) { const __neoDisposeFailure = ${disposalFailure(formatToken)}; throw __neoDisposeFailure; }`]),
  ];
}

/** One refusal of the state of a container: the condition, the error and what the error carries. */
interface Gate {
  /** The condition, over `state`: the expression the container's state is read through. */
  when: (state: string) => string;
  code: string;
  detail: string;
  /** The expression of the cause, when the error carries one. */
  cause?: string;
}

/** The text of a gate whose refusal is a rejected promise: `override()` and `clearOverrides()` return it. */
function asReject(gate: Gate): string {
  const cause = gate.cause === undefined ? '' : `, ${gate.cause}`;
  return `if (${gate.when('this._state')}) return ${realm('Promise')}.reject(this._neoFail('${gate.code}', '${gate.detail}'${cause}));`;
}

/**
 * The same refusal as a throw: the batch runs inside a try block that turns it into the rejection, from any point of its body.
 * The state is read once into a `string` that the checker cannot narrow. The batch tests its gates twice, and after the
 * first group of throws the checker knows `this._state` is neither of the busy states, so the second group of
 * comparisons would be a TS2367 error in the generated file.
 */
function asThrow(gate: Gate): string {
  const cause = gate.cause === undefined ? '' : `, ${gate.cause}`;
  return `if (${gate.when('__neoState')}) throw this._neoFail('${gate.code}', '${gate.detail}'${cause});`;
}

/** The members of a build without test overrides: each one refuses at run time, the signatures stay for the compiler. */
function refusedOverrideMethods(names: ManyNames | undefined): string {
  const refused = `return ${realm('Promise')}.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));`;
  return `${names === undefined ? '' : `${overrideSignatures(names)}\n  `}public override(_token: unknown, _factory: () => unknown): Promise<void> {
    ${refused}
  }

  ${names === undefined ? '' : `${overrideManySignatures(names)}
  public overrideMany(_entries: unknown): Promise<void> {
    ${refused}
  }

  `}public clearOverrides(): Promise<void> {
    ${refused}
  }`;
}

/**
 * `_reconfigure`: disposes the caches of this container, then applies the change. A minimal container has no override
 * table: it only runs it when a parent resets it (followEmitter).
 */
function reconfigureMember(context: EmitContext, slotted: boolean): string {
  const { graph, sorted, getImport, hasAsync, minimal, observation } = context;
  const collected = combinedDisposals(graph, sorted, getImport);
  const disposalBody = sharedDisposalLines(collected.slots, collected.awaitClose, observation, slotted, context.className).join('\n    ');
  const onFailure = hasAsync
    ? `if (this._state === 'reconfiguring') { this._failure = __neoDisposeFailure; this._state = 'failed'; }`
    : `if (this._reconfiguring) { this._failure = __neoDisposeFailure; this._reconfiguring = false; }`;
  const onSuccess = hasAsync
    ? `this._initJournal = []; this._initWork = undefined; this._failure = undefined; this._neoFailedAt = undefined; this._initRunning = false; this._state = 'created';`
    : `if (this._reconfiguring) { this._failure = undefined; this._reconfiguring = false; }`;
  const stillOpen = hasAsync ? `this._state === 'reconfiguring'` : `this._reconfiguring`;
  const park = hasAsync
    ? `this._failure = __neoReconfigureError; this._state = 'failed';`
    : `this._failure = __neoReconfigureError; this._reconfiguring = false;`;
  const failureBlock = collected.slots.length === 0
    ? ''
    : `if (__neoErrors.length > 0) {
        const __neoDisposeFailure = ${disposalFailure(context.refs.formatToken)};
        ${onFailure}
        throw __neoDisposeFailure;
      }`;
  const readMocks = minimal
    ? ''
    : `const __neoMocks: unknown[] = [];
    for (const __neoToken of this.overrides.keys()) {
      if (this.instances.has(__neoToken)) __neoMocks.push(this.instances.get(__neoToken));
    }
    `;
  const returnMocks = minimal ? '' : `\n      for (const __neoMock of __neoMocks) this._borrowed?.delete(__neoMock);`;

  return `private async _reconfigure(apply: () => void): Promise<void> {
    ${readMocks}try {
      ${disposalBody}${returnMocks}
      ${failureBlock}
      apply();
      ${onSuccess}
    } catch (__neoReconfigureError) {
      if (${stillOpen}) {
        ${park}
      }
      throw __neoReconfigureError;
    }
  }`;
}

/** What a minimal container with a parent needs to be reset by it: it has no override of its own. */
export function followerMembers(context: EmitContext, slotted: boolean): string {
  return `${reconfigureMember(context, slotted)}\n\n  ${followMembers(context)}`;
}

/**
 * override(), overrideMany() and clearOverrides(). The gate is synchronous.
 * Cleanup finishes before the new override table is applied.
 * A borrowed mock is removed from `_borrowed` and never disposed.
 * overrideMany runs the same gates, the same arm and the same `_reconfigure` as override: one transition for the batch.
 * `names` is undefined for a minimal container (the reference emitter writes these members for every profile): the
 * batch is a member of the full profile only, so nothing of it is emitted, and `override` keeps its untyped form.
 * A full container writes the typed signatures of `override` and `overrideMany` over its implementation, with or without
 * test overrides: a build without them refuses at run time and still refuses a wrong factory at compile time, for a
 * class, an interface and a property token alike (the Program transformer writes the last two as typed expressions).
 * No signature takes a bare string.
 */
export function generateOverrideMethods(context: EmitContext, names: ManyNames | undefined, slotted = false): string {
  const { graph, getImport, hasAsync, testOverrides } = context;
  // Disabled: the members refuse and no reconfiguration, disposal of the cache or AggregateError is emitted. The full
  // container keeps the signatures (type-only text), so the refusal at run time does not hide a wrong factory at compile time.
  if (!testOverrides) return refusedOverrideMethods(names);
  // The refusals of the state, in the order the three methods test them: busy, destroyed, failed.
  const gates: Gate[] = [
    {
      when: (state) => hasAsync
        ? `${state} === 'initializing' || ${state} === 'cancelling' || ${state} === 'reconfiguring' || ${state} === 'destroying' || this._neoMoving`
        : `this._reconfiguring || this._destroyWork || this._neoMoving`,
      code: 'NEO_CONTAINER_BUSY',
      detail: 'container is transitioning',
    },
    {
      when: (state) => hasAsync ? `${state} === 'destroyed' || this._touchClosed(false)` : `this._touchClosed(false) === true`,
      code: 'NEO_CONTAINER_DESTROYED',
      detail: 'container is destroyed',
    },
    {
      when: (state) => hasAsync ? `${state} === 'failed' || this._failure !== undefined` : `this._failure !== undefined`,
      code: 'NEO_CONTAINER_FAILED',
      detail: 'container initialization failed',
      cause: 'this._failure',
    },
  ];
  const rejectGates = gates.map(asReject).join('\n    ');
  // The batch writes its gates at the indent of its try block (6 spaces); the async form wraps them in a block (8).
  const throwGates = hasAsync
    ? `{\n        const __neoState: string = this._state;\n        ${gates.map(asThrow).join('\n        ')}\n      }`
    : gates.map(asThrow).join('\n      ');
  const multiGuard = overrideTokenChecks(graph, getImport, 'reject');
  // A minimal container reads no override: nothing of the second keys is written for it.
  const spelled = names === undefined ? [] : otherSpelledTokens(graph, getImport, context.getForeignImport);
  const keyMember = overrideKeyMember(spelled, context.className);
  const keyOf = keyMember === '' ? '' : `${context.className}.${OVERRIDE_KEY}`;
  const overrideMany = names === undefined
    ? ''
    : `${emitOverrideMany({ gates: throwGates, keyOf, tokenChecks: overrideTokenChecks(graph, getImport, 'throw') }, names)}\n\n  `;

  return `${names === undefined ? '' : `${overrideSignatures(names)}\n  `}public override(token: unknown, factory: () => unknown): Promise<void> {
    ${rejectGates}${keyOf === '' ? '' : `\n    token = ${keyOf}(token);`}
    ${multiGuard}
    return this._neoTransition(() => { this.overrides.set(token, factory); });
  }

  public clearOverrides(): Promise<void> {
    ${rejectGates}
    return this._neoTransition(() => { this.overrides.clear(); });
  }

  ${keyMember === '' ? '' : `${keyMember}\n\n  `}${overrideMany}${reconfigureMember(context, slotted)}

  ${followMembers(context)}`;
}

/**
 * Generates the destroy() method (`[Symbol.asyncDispose]` is installed by `asyncDisposalBase` on the class prototype).
 * Disposes cached singletons consumer-before-dependency.
 * A graph with no disposal slot keeps a destroy that is not async. Any slot makes destroy close asynchronously inside
 * `_close` or `_runDestroy`, because what a disposer returns, a `dispose(): void` included, may be a promise to await.
 */
export function generateDestroyMethod(context: EmitContext, slotted = false): string {
  const { graph, sorted, getImport, observation } = context;
  const collected = combinedDisposals(graph, sorted, getImport);
  // The disposal of one slot is written once, and only for a graph that has a slot (`_reconfigure` calls it too).
  const slotMember = collected.slots.length === 0 ? '' : `\n\n  ${disposeSlotMembers(collected.slots, collected.awaitClose, observation, context.className)}`;
  const members = `${destroyMembers(context, collected, slotted)}${slotMember}`;
  return hasScopeInputs(graph) ? `${inputDestroyMethod()}\n\n  ${members}` : members;
}

function destroyMembers(context: EmitContext, collected: ReturnType<typeof combinedDisposals>, slotted: boolean): string {
  const { graph, hasAsync, minimal, observation, reconfigurable } = context;
  const lines = disposalLines(context, collected.slots, collected.awaitClose, slotted);
  const body = lines.join('\n    ');
  const join = destroyJoinPrefix();
  // A container with inputs releases its values once its destroy is over: its own destroy has another name.
  const inputs = hasScopeInputs(graph);
  const destroyHead = (async: boolean): string => `${inputs ? 'private' : 'public'} ${async ? 'async ' : ''}${inputs ? '_destroyScope' : 'destroy'}(): Promise<void> {`;
  // Observed (topic 22), the container lets go of the sinks it took once its destroy is over, the dispose events included.
  const release = (indent: string): string => (observation ? `${indent}this._neoRelease();` : '');
  // A parent call that waits for its children has not armed the container yet: `_neoMoving` says it runs.
  const reconfigBusy = reconfigurable
    ? `    if (${hasAsync ? "this._state === 'reconfiguring'" : "this._reconfiguring"}${minimal ? '' : ' || this._neoMoving'}) return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));\n`
    : '';

  if (!hasAsync) {
    if (collected.awaitClose) {
      return `${destroyHead(true)}
    ${join}
${reconfigBusy}    this._touchClosed(true);
    const __neoRun = this._runDestroy();
    this._destroyWork = __neoRun;
    try {
      await __neoRun;
    } finally {
      this._destroyWork = undefined;${release('\n      ')}
    }
  }

  private async _runDestroy(): Promise<void> {
    ${body}
  }`;
    }

    return `${destroyHead(false)}
    ${join}
${reconfigBusy}    this._touchClosed(true);
    ${body}${release('\n    ')}
    return ${realm('Promise')}.resolve();
  }`;
  }

  const finish = collected.awaitClose ? 'await this._close();' : 'this._close();';
  const closeHead = collected.awaitClose
    ? 'private async _close(): Promise<void> {'
    : 'private _close(): void {';

  return `${destroyHead(false)}
    ${join}
${reconfigBusy}    this._touchClosed(true);
    if (this._state === 'destroyed') return ${realm('Promise')}.resolve();
    if (this._state === 'created') {
      this._state = 'destroyed';${release('\n      ')}
      return ${realm('Promise')}.resolve();
    }
    this._state = 'destroying';
    const __neoRun = (async () => {
      if (this._initWork) {
        try { await this._initWork; } catch { /* initialization failure stays on _failure */ }
      }
      try {
        ${finish}
      } finally {
        if (this._state === 'destroying') this._state = 'destroyed';${release('\n        ')}
      }
    })();
    this._destroyWork = __neoRun;
    const __neoClear = () => { if (this._destroyWork === __neoRun) this._destroyWork = undefined; };
    void __neoRun.then(__neoClear, __neoClear);
    // The terminal state and the work are installed: a listener that calls destroy() or resolve() sees both.
    if (this._initRunning) this._neoAbort(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    return __neoRun;
  }

  ${closeHead}
    ${body}
  }`;
}
