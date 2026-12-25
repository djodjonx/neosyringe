import type { DependencyGraph, DependencyNode, TokenId } from '../model/graph';
import { multiRegistrationKey, resolveTokenKey } from './FactoryEmitter';
import type { EmitContext, GetImport } from './emitContext';
import { boundInitializeGuard, hasScopeInputs, inputCreateScopeMethod } from './inputEmitter';
import { aliasPlanOf, orderingDependencies } from '../model/aliasPlan';
import { lifeSignalMembers, signalTypeName } from './signalEmitter';
import { asyncSteps, orderedAsyncLines } from './stepOrder';
import { realm } from './fragments';

/**
 * What `_assertParents` reads of a `useContainer` parent. A parent is a container or an adapter, and either
 * may carry a closed flag and a name. A container keeps both private, so they cannot be part of the shape
 * `legacy` is typed with (a class with a private member is not assignable to a shape that lists it);
 * each read states the shape it needs and nothing else. The read is inline so no statement is added.
 */
const LEGACY_STATE = '{ _closed?: boolean; name?: string }';
const MAYBE_DISPOSABLE = '{ dispose?: () => unknown } | null | undefined';

/**
 * The disposer of a value, found when the container is disposed: a callable `dispose` first, then `[Symbol.asyncDispose]`,
 * then `[Symbol.dispose]`. One method is chosen and it is called once, on the value itself. A value with none gets
 * `undefined`; a protocol that is neither callable nor null is refused with a TypeError, which the disposal collects
 * like any other failure. The symbols are read from `Symbol` when a value is disposed, never when the module loads, and
 * through an intersection type so that the output type-checks without the disposable lib (lib es2021, contributing/release/compatibility.md,
 * "Floor of the emitted code"). Nothing is installed on `Symbol`.
 */
export function disposerMember(access: 'private' | 'protected' = 'private'): string {
  return `${access} _neoDisposer(value: unknown): (() => unknown) | undefined {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const target: object = value;
    const legacy: unknown = ${realm('Reflect')}.get(target, 'dispose');
    if (typeof legacy === 'function') return () => ${realm('Reflect')}.apply(legacy, target, []);
    const symbols = ${realm('Symbol')} as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
    for (const key of [symbols.asyncDispose, symbols.dispose]) {
      if (key === undefined) continue;
      const method: unknown = ${realm('Reflect')}.get(target, key);
      if (method === undefined || method === null) continue;
      if (typeof method !== 'function') throw new ${realm('TypeError')}('disposal protocol must be callable');
      return () => ${realm('Reflect')}.apply(method, target, []);
    }
    return undefined;
  }`;
}

/**
 * Installs `[Symbol.asyncDispose]` on a container class, once per class, when the symbol exists. A second call
 * sees the own property and returns the constructor, so the method written the first time stays that same function.
 * The method delegates to `destroy()` and is released once, so the container and a scope (`new` of the same class)
 * are `await using` resources. A scope and every other internal `new` name the class (`new Class(...)`)
 * and do not call this function. A runtime without the symbol gets no property and nothing stored under the string
 * "undefined" (T21 step 4). The key reads `Symbol` through a cast, so the output type-checks without the disposable
 * lib (es2021, contributing/release/compatibility.md, "Floor of the emitted code"); with the lib the class also has the typed
 * member of `asyncDisposalTypes`. Nothing is installed on `Symbol`, no `Symbol.for` stands in.
 * The call sits inside the pure `new` (`pureInstalledNew`): its return value is the constructor, so a kept container
 * installs the method, and an unread container drops with the call (T14). A statement after the class would keep it.
 */
export function asyncDisposalBase(functionName: string): string {
  return `function ${functionName}<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (${realm('Symbol')} as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !${realm('Object')}.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    ${realm('Object')}.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}`;
}

/**
 * `new` of a container. The installer is not itself pure: a kept `new` must run it. The `new` stays pure (T14).
 * The class caches the installed constructor (`__neoInstalled`), so the first `new` installs `[Symbol.asyncDispose]`
 * and every later `new` of that expression is the constructor alone.
 */
export function pureInstalledNew(installer: string, className: string, args: string): string {
  return `/* @__PURE__ */ new (${className}.__neoInstalled ??= ${installer}(${className}))(${args})`;
}

/**
 * The parents the generated class is built with, as text. `typed`: an old container behind `declareContainerTokens` has the type of
 * its tokens, which shares no member with the one of a parent, and tsc refuses it as it is.
 */
export function parentListText({ legacyContainers, declaredParent }: DependencyGraph, typed: boolean): string {
  if (legacyContainers === undefined) return 'undefined';
  return `[${legacyContainers.map((parent) => (typed && declaredParent ? `${parent} as object` : parent)).join(', ')}]`;
}

/** The cache `pureInstalledNew` reads. One static field, not an own field of an instance. */
export function installedCacheField(className: string): string {
  return `static __neoInstalled?: typeof ${className};`;
}

/**
 * The type of `[Symbol.asyncDispose]`, merged into the container class so that `createScope()` and the container itself are
 * `await using` resources for a consumer whose lib declares the symbol (the conditional of `AsyncDisposalMembers` in
 * packages/neosyringe/src/types.ts). For any other lib the conditional is an empty object type: no member, and no global
 * type of the disposable lib is named. Types leave no code behind.
 */
export function asyncDisposalTypes(className: string): string {
  return `type ${className}AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface ${className} extends ${className}AsyncDisposal {}`;
}

/** Returns true if any node in the graph has an async factory. */
export function hasAsyncFactories(graph: DependencyGraph): boolean {
  for (const node of graph.nodes.values()) {
    if (node.service.isAsync) return true;
  }
  if (graph.multiNodes) {
    for (const nodes of graph.multiNodes.values()) {
      if (nodes.some((node) => node.service.isAsync)) return true;
    }
  }
  return false;
}

/** Returns true if any singleton in the graph has an async disposable implementation. */
export function hasAsyncDisposables(graph: DependencyGraph, sorted: TokenId[]): boolean {
  for (const tokenId of sorted) {
    const node = graph.nodes.get(tokenId);
    if (node?.service.isAsyncDisposable && node.service.lifecycle === 'singleton') return true;
  }
  if (graph.multiNodes) {
    for (const nodes of graph.multiNodes.values()) {
      if (nodes.some((node) => node.service.isAsyncDisposable && node.service.lifecycle === 'singleton')) return true;
    }
  }
  return false;
}

/** Cleared at the start of every `_runInitialize`, so a retry does not keep the previous step. */
const resetFailedAt = 'this._neoFailedAt = undefined;';

/** The no-cleanup path of `_runInitialize` rejects with the factory error itself. */
const rethrowFactoryError = 'throw __neoInitError;';

/** The detail of `NEO_CONTAINER_FAILED`: the fixed text, plus the first step that failed when one was stored. */
function initFailedDetail(formatToken: string): string {
  return `'container initialization failed' + (this._neoFailedAt === undefined ? '' : ' at ' + ${formatToken}(this._neoFailedAt))`;
}

/** One initialization step as the scheduler runs it: the ranks of the steps it waits for, and the step itself. */
interface InitJob {
  id: string;
  deps: number[];
  line: string;
}

/**
 * The concurrent initialization of a graph: the jobs in the order a sequential initialization would run them (the
 * rank of a job is its priority), and how many may run at once. `undefined` when the initialization is sequential: no
 * concurrency, a concurrency of 1, or fewer than two steps (the number of jobs bounds the concurrency, so one job has
 * nothing to run beside).
 *
 * A job waits for every step its registration reaches through registrations that are not steps: a sync factory or class,
 * a multi token read with `resolveAll`, an alias (read as its target). Those are built while the step runs, so what they
 * read must exist by then. The walk stops at a step, and a step is waited for as a whole.
 *
 * An opaque registration (no `dependencies` list) declares nothing, so what it reads is unknown. A job whose registration,
 * or any registration its walk reaches that is not a step, is opaque waits for every job of a lower rank. A job of a higher
 * rank keeps the dependencies it computed: they include the opaque job when its walk reaches it. Only the nearest lower
 * such job and the ranks after it are written, because that job already waits for every rank below it: the number of
 * dependencies written stays linear in the number of jobs.
 *
 * @throws Error if the jobs wait for each other: a cycle the service graph does not show (a multi contribution a
 * registration reads, which reads that registration). It is refused here, before any effect.
 */
export function initializationJobs(context: EmitContext): { limit: number; jobs: InitJob[] } | undefined {
  const { graph } = context;
  const requested = graph.initializationConcurrency ?? 1;
  if (requested <= 1) return undefined;
  const steps = asyncSteps(context);
  if (steps.length < 2) return undefined;
  const ranks = new Map(steps.map((step, index) => [step.id, index]));
  const plan = aliasPlanOf(graph);
  const reached = new Map<string, ReadonlySet<number>>();
  /** Stands in a set of ranks for "every job of a lower rank": a registration the walk reached is opaque. */
  const UNKNOWN = -1;

  /** The steps `dependencies` need: the step itself, or what the registration that is not a step needs. */
  const needed = (dependencies: readonly TokenId[], visiting: Set<string>): Set<number> => {
    const found = new Set<number>();
    const visit = (id: string, node: DependencyNode): void => {
      const rank = ranks.get(id);
      if (rank !== undefined) {
        found.add(rank);
        return;
      }
      const known = reached.get(id);
      if (known !== undefined) {
        for (const item of known) found.add(item);
        return;
      }
      // A cycle through registrations that are not steps is a service cycle: the analyzer refuses it.
      if (visiting.has(id)) return;
      visiting.add(id);
      const inner = needed(node.dependencies, visiting);
      if (node.service.opaque === true) inner.add(UNKNOWN);
      visiting.delete(id);
      reached.set(id, inner);
      for (const item of inner) found.add(item);
    };
    for (const dependency of orderingDependencies(plan, dependencies)) {
      const single = graph.nodes.get(dependency);
      if (single) visit(`node:${dependency}`, single);
      graph.multiNodes?.get(dependency)?.forEach((node, index) => visit(`multi:${dependency}:${index}`, node));
    }
    return found;
  };

  const own = new Map<string, DependencyNode>();
  for (const [tokenId, node] of graph.nodes) own.set(`node:${tokenId}`, node);
  for (const [tokenId, nodes] of graph.multiNodes ?? []) nodes.forEach((node, index) => own.set(`multi:${tokenId}:${index}`, node));

  /** The nearest lower job that waits for every job below it: what a later opaque job can lean on. */
  let barrier = -1;
  const jobs: InitJob[] = steps.map((step, rank) => {
    const node = own.get(step.id);
    const found = node ? needed(node.dependencies, new Set([step.id])) : new Set<number>();
    if (node?.service.opaque === true) found.add(UNKNOWN);
    if (found.delete(UNKNOWN)) {
      // Transitive reduction: the previous barrier already waits for every rank below it, so only it and the ranks
      // after it are written. A graph of opaque jobs writes one dependency per job, not one per lower rank.
      for (let lower = Math.max(barrier, 0); lower < rank; lower += 1) found.add(lower);
      barrier = rank;
    }
    const deps = [...found].sort((left, right) => left - right);
    return { id: step.id, deps, line: step.line };
  });
  assertAcyclicJobs(jobs);
  return { limit: Math.min(requested, jobs.length), jobs };
}

/**
 * Refuses jobs that wait for each other, naming the jobs that never become ready. A rank outside the list would be a job
 * that never finishes, so it is refused the same way: the ranks come from the list itself, and none is out of it today.
 */
function assertAcyclicJobs(jobs: readonly InitJob[]): void {
  const pending = jobs.map((job) => job.deps.length);
  const followers: number[][] = jobs.map(() => []);
  jobs.forEach((job, index) => {
    for (const dep of job.deps) followers[dep]?.push(index);
  });
  const queue = pending.flatMap((count, index) => (count === 0 ? [index] : []));
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (const next of followers[queue[cursor] ?? 0] ?? []) {
      pending[next] = (pending[next] ?? 1) - 1;
      if (pending[next] === 0) queue.push(next);
    }
  }
  if (queue.length === jobs.length) return;
  const stuck = jobs.filter((_, index) => !queue.includes(index)).map((job) => job.id);
  throw new Error(`[Generator] Cycle detected between initialization steps: ${stuck.join(', ')}. Validate the graph before calling generate().`);
}

/**
 * `__neoRunJobs`, the member of a container that runs its initialization steps with a bound. It is emitted only for
 * a graph that has a concurrency above 1 and at least two steps ({@link initializationJobs}), so a sequential container
 * pays nothing for it. The jobs come in the order of priority (the index of a job), each with the indexes of the jobs it
 * waits for; the compiler has checked that they form no cycle, so the member trusts them.
 *
 * - At most `limit` jobs run at once, and a job starts when every job it waits for has finished.
 * - The ready jobs leave in index order, from an integer min-heap of about fifteen lines. A runtime cannot import the
 *   compile-time queue (`MinIndexQueue`, minHeap.ts), so the heap is written here; a test pins that both pop the same.
 * - One progress callback (`wake`) is armed per wait. A job that finishes calls it, so the wait is one reaction on a
 *   fresh promise per finished job and never one more reaction on a slow job still pending (`Promise.race(active)` of
 *   every iteration would add one per short job).
 * - After the first failure no job starts. The jobs already started are waited for, then the failure is thrown: the
 *   same object when it is the only one, an `AggregateError` whose `cause` is the first when there are several.
 *   The rollback of the container follows, as for a sequential initialization.
 * - Cancellation (topic 19): once the signal of the caller has aborted, or `destroy()` has begun, no job starts, and the
 *   jobs already started are waited for as after a failure. A destroy that skips jobs does not make the initialization
 *   fail: the call without options resolves, as it does for a sequential initialization that destroy cuts short: the
 *   emitted statement after the join is `if (this._neoCheck()) return;`, so no eager line runs and none reads a skipped job.
 *   When no job failed, the abort reason is thrown after the join (`_neoCheck`), so the
 *   rollback runs with the late values of those jobs in the journal. The emitted text sets `cause` by
 *   assignment through a local `AggregateError & { cause?: unknown }` assertion, not by the `{ cause }` option: the
 *   emitted code is checked against the es2021 lib, which has no `ErrorOptions`, and an es2021 runtime ignores a third
 *   argument. The assertion only widens the type, and `cause` is an own enumerable property, unlike the native option.
 */
export function initSchedulerMember(): string {
  return `private async __neoRunJobs(jobs: ReadonlyArray<{ deps: readonly number[]; run: () => Promise<void> }>, limit: number): Promise<void> {
    const pending: number[] = jobs.map((job) => job.deps.length);
    const followers: number[][] = jobs.map(() => []);
    jobs.forEach((job, index) => { for (const dep of job.deps) followers[dep]?.push(index); });
    const ready: number[] = [];
    const push = (value: number): void => {
      let at = ready.length;
      ready.push(value);
      for (let up = (at - 1) >> 1; at > 0 && (ready[up] ?? 0) > value; up = (at - 1) >> 1) { ready[at] = ready[up] ?? 0; at = up; }
      ready[at] = value;
    };
    const pop = (): number => {
      const first = ready[0] ?? 0;
      const last = ready.pop() ?? 0;
      if (ready.length === 0) return first;
      let at = 0;
      for (let child = 1; child < ready.length; child = at * 2 + 1) {
        if (child + 1 < ready.length && (ready[child + 1] ?? 0) < (ready[child] ?? 0)) child += 1;
        if (last <= (ready[child] ?? 0)) break;
        ready[at] = ready[child] ?? 0;
        at = child;
      }
      ready[at] = last;
      return first;
    };
    pending.forEach((count, index) => { if (count === 0) push(index); });
    const failures: unknown[] = [];
    let active = 0;
    let wake: (() => void) | undefined;
    const start = (index: number): void => {
      active += 1;
      const run = jobs[index]?.run;
      void (run ? run() : ${realm('Promise')}.resolve()).then(() => {
        for (const next of followers[index] ?? []) {
          pending[next] = (pending[next] ?? 1) - 1;
          if (pending[next] === 0) push(next);
        }
      }, (failure: unknown) => { failures.push(failure); }).then(() => {
        active -= 1;
        const notify = wake;
        wake = undefined;
        notify?.();
      });
    };
    while (ready.length > 0 || active > 0) {
      while (failures.length === 0 && this._ic?.cancel === undefined && this._state !== 'destroying' && ready.length > 0 && active < limit) start(pop());
      if (active === 0) break;
      await new ${realm('Promise')}<void>((resolve) => { wake = resolve; });
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) {
      const aggregate = new ${realm('AggregateError')}(failures, 'initialization failed') as AggregateError & { cause?: unknown };
      aggregate.cause = failures[0];
      throw aggregate;
    }
    this._neoCheck();
  }`;
}

/** The statement that runs the jobs of {@link initializationJobs}: parents are checked once more, then the jobs start. */
function runJobsLines(plan: { limit: number; jobs: InitJob[] }, parents = true): string[] {
  const jobs = plan.jobs.map((job) => `        { deps: [${job.deps.join(', ')}], run: async () => { ${job.line} } },`);
  const start = `await this.__neoRunJobs([\n${jobs.join('\n')}\n      ], ${plan.limit});`;
  return parents ? ['this._assertParents();', start] : [start];
}

/**
 * Cancellation (topic 19). The method is not `async`, so a join answers the very promise the first call answered. Two
 * promises are kept: `_initWork` ends when the initialization really ends (the factories that run have returned and the
 * rollback is done; `destroy()` waits on it), `_initObserved` is what the caller waits on, and it rejects earlier, with
 * `signal.reason`, when the signal of the caller aborts. A step checks the signal of the caller before it starts
 * (`_neoCheck`), so a late value of a factory that ignored the signal is stored and journaled by the step that
 * produced it, and the rollback closes it. `destroy()` aborts the signal the factories see. A sequential initialization
 * starts no further step once the container is destroying (`if (this._neoCheck()) return;` before each step): the step
 * that runs is waited for, its late value is journaled and closed with the rest, and the call resolves. A concurrent one
 * starts no queued job in the same case (`__neoRunJobs`). The listener on the caller's signal is removed when the
 * work settles.
 *
 * Without a signal from the caller nothing can reject early, so `_initObserved` is `_initWork` itself, and the call costs
 * what it cost before cancellation existed: no promise, no closure, no controller (`_initObserved` is cleared first: a join made by user code during the synchronous part of `_runInitialize`, an `observe()` sink or an async factory, answers `_neoEarlyJoin()`, a promise made only then, and the first call answers that same promise once `_runInitialize` returns, so both hold the identical promise and nothing is added when nobody joins). The controller the factories' signal
 * comes from is made by the first read of a signal (`_neoSignal`), and `_neoAbort` is the one place that aborts it.
 *
 * About `(this._state as string)` below: the cleanup awaits a dispose, and destroy() may set 'destroying'
 * in the meantime. The check above that threw on 'destroying' narrows the property for the compiler, which
 * does not follow state across an await. The assertion widens it back; it adds no runtime code.
 *
 * Generates the initialize() method that pre-creates all async singleton factories
 * in topological order. Called whenever this container OR its useContainer
 * parent/legacy chain has async factories (see DependencyGraph.parentHasAsyncInitialize) —
 * a container with none of its own still needs to exist here purely to cascade
 * into a parent that does, rather than leaving that sequencing to the caller.
 *
 * `run` writes only `_runInitialize` (the graph). The shell lives on {@link asyncLifeClass}.
 */
export function generateInitializeMethod(
  context: EmitContext,
  eagerLines: string[] = [],
  placement: 'inline' | 'run' = 'inline',
): string {
  const { graph, getImport, hasAsync, minimal, className, observation, reconfigurable, parents } = context;
  const formatToken = context.refs.formatToken;
  if (!hasAsync) return generateSyncInitializeMethod(minimal, boundInitializeGuard(graph), reconfigurable);

  const signal = signalTypeName(className);
  const lines: string[] = [];

  // Nothing starts once the caller has cancelled: not the parents' initialization, not a factory.
  lines.push('this._neoCheck();');
  // Cascade first: a local async factory may itself resolve() a parent-provided
  // singleton, so the parent/legacy chain must be ready before we create ours.
  // Guarded at runtime (not statically) so this also covers declareContainerTokens
  // legacy adapters we can't analyze — if one happens to expose its own
  // initialize(), it still gets awaited; if not, this is a harmless no-op.
  // A graph with no parent never reads one, so the cascade is not written.
  if (parents) {
    lines.push(
      `if (this.legacy) { for (const c of this.legacy) { if (typeof c?.initialize === 'function') { await c.initialize(); } } }`
    );
  }
  // A bounded concurrency above 1 runs the steps as jobs; the default writes the sequential lines it always did. The
  // sequential lines check the signal before each step and once after the last; the scheduler checks before each job
  // it starts and after the join. A destroy that has begun makes a sequential step return instead of start (the call
  // resolves, the state stays `destroying`), as the scheduler starts no queued job. The same `return` closes both
  // paths, after the last step and after the join, so the eager lines that follow start nothing once a destroy has begun.
  const plan = initializationJobs(context);
  if (plan) {
    lines.push('this._neoCheck();', ...runJobsLines(plan, parents), 'if (this._neoCheck()) return;');
  } else {
    for (const line of orderedAsyncLines(context)) lines.push('if (this._neoCheck()) return;', line);
    lines.push('if (this._neoCheck()) return;');
  }
  lines.push(...eagerLines);

  if (placement === 'run') return runInitialize(lines, observation);

  // Joining the in-flight promise from a sync factory still on the stack deadlocks. Only the busy states refuse.
  // `initialize` is not `async`: a join answers the very promise the first call answered (`_initObserved`).
  const initializeOutput = `${initializeEntry(signal, boundInitializeGuard(graph), reconfigurable)}

  ${startInitialize(signal, observation)}

  ${runInitialize(lines, observation, 'private')}

  ${initializeGuards('private', reconfigurable, initFailedDetail(formatToken))}`;
  return observation ? `${initializeOutput}\n\n  ${registrationMember(graph, getImport)}` : initializeOutput;
}

/** The graph half of `initialize`. The shell that calls it lives on {@link asyncLifeClass}. */
function runInitialize(lines: readonly string[], observation: boolean, visibility: 'private' | 'protected' = 'protected'): string {
  return `${visibility} async _runInitialize(): Promise<void> {
    this._initRunning = true;
    ${resetFailedAt}
    try {
      ${lines.join('\n      ')}
      if (this._state === 'initializing') this._state = 'ready';
    } catch (__neoInitError) {
      this._failure = __neoInitError;
      if (this._state === 'destroying') throw __neoInitError;
      const __neoCleanup: unknown[] = [];
      const __neoSeen = new ${realm('Set')}();
      for (const __neoKey of [...this._initJournal].reverse()) {
        const __neoInst = this.instances.get(__neoKey) as ${MAYBE_DISPOSABLE};
        this.instances.delete(__neoKey);
        if (__neoInst == null || this._borrowed?.has(__neoInst) || __neoSeen.has(__neoInst)) continue;
        __neoSeen.add(__neoInst);
        try {
          const __neoRun = this._neoDisposer(__neoInst);
          if (__neoRun) {
            ${observation ? observedDisposal(`this._neoRegistration(__neoKey)`, '__neoRun()') : 'const __neoResult = __neoRun();'}
            if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') await __neoResult;
          }
        } catch (__neoDisposeError) {
          __neoCleanup.push(__neoDisposeError);
        }
      }
      if (__neoCleanup.length === 0) {
        if ((this._state as string) !== 'destroying') this._state = 'failed';
        ${rethrowFactoryError}
      }
      const __neoWrapped = new ${realm('Error')}(__neoInitError instanceof ${realm('Error')} ? __neoInitError.message : ${realm('String')}(__neoInitError)) as Error & { cause?: unknown; cleanupErrors?: unknown[] };
      __neoWrapped.cause = __neoInitError;
      __neoWrapped.cleanupErrors = __neoCleanup;
      this._failure = __neoWrapped;
      if ((this._state as string) !== 'destroying') this._state = 'failed';
      throw __neoWrapped;
    } finally {
      this._initRunning = false;
      if (this._ic !== undefined) this._ic.controller = undefined;
    }
  }`;
}

/** `initialize` and the guards, with no graph and no reconfiguration. One copy for every container that extends the life base. */
function initializeHead(signal: string, lifeFormat: string): string {
  return `${initializeEntry(signal, '', false)}

  ${startInitialize(signal, false)}

  ${initializeGuards('protected', false, initFailedDetail(lifeFormat))}`;
}

/** `initialize()` itself: the refusals of every state, then the start. `guard` is the bound-chain check a graph writes first. */
function initializeEntry(signal: string, guard: string, reconfigurable: boolean): string {
  return `public initialize(options?: { readonly signal?: ${signal} }): Promise<void> {
    ${guard}if ((this._state === 'initializing' || this._state === 'cancelling') && this._syncInit > 0) return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));
    const __neoUser = options?.signal;
    if (this._state === 'initializing' || this._state === 'cancelling') {
      if (__neoUser !== undefined && __neoUser !== this._ic?.signal) return ${realm('Promise')}.reject(this._neoFail('NEO_INIT_OPTIONS_CONFLICT', 'initialize() is running with another signal'));
      return this._initObserved ?? this._neoEarlyJoin();
    }
    if (this._state === 'ready') return ${realm('Promise')}.resolve();
    if (this._state === 'failed') return ${realm('Promise')}.reject(this._failure);
    if (this._state === 'destroying' || this._state === 'destroyed') {
      return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    }
${reconfigurable ? `    if (this._state === 'reconfiguring') return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));\n` : ''}    if (__neoUser !== undefined && (__neoUser === null || typeof __neoUser.addEventListener !== 'function' || typeof __neoUser.removeEventListener !== 'function')) return ${realm('Promise')}.reject(new ${realm('TypeError')}('initialize() needs an AbortSignal in options.signal'));
    return this._startInitialize(__neoUser);
  }`;
}

/** `_startInitialize` and `_neoEarlyJoin`: the signal slot, the join and the relay of the caller's abort. */
function startInitialize(signal: string, observation: boolean): string {
  return `private _startInitialize(__neoUser: ${signal} | undefined): Promise<void> {
    this._state = 'initializing';
    if (__neoUser !== undefined) {
      const __neoSlot = this._ic ??= {};
      __neoSlot.signal = __neoUser;
      __neoSlot.cancel = undefined;
      __neoSlot.aborted = undefined;
      __neoSlot.early = undefined;
    } else if (this._ic !== undefined) {
      this._ic.signal = undefined;
      this._ic.cancel = undefined;
      this._ic.aborted = undefined;
      this._ic.early = undefined;
    }
    if (__neoUser === undefined) {
      this._initObserved = undefined; const __neoRun = this._runInitialize();
      this._initWork = __neoRun;
      const __neoEarly = this._ic?.early;
      if (__neoEarly === undefined) {
        this._initObserved = __neoRun;
        return __neoRun;
      }
      if (this._ic !== undefined) this._ic.early = undefined;
      void __neoRun.then(__neoEarly.resolve, __neoEarly.reject);
      this._initObserved = __neoEarly.promise;
      return __neoEarly.promise;
    }
    let __neoResolve: () => void = () => {};
    let __neoReject: (reason: unknown) => void = () => {};
    const __neoObserved = new ${realm('Promise')}<void>((resolve, reject) => {
      __neoResolve = resolve;
      __neoReject = reject;
    });
    this._initObserved = __neoObserved;
    const __neoRelay = (): void => {
      if (!this._initRunning && this._state !== 'initializing') return;
      ${observation ? 'this._neoObs().cancelled();\n      ' : ''}const __neoReason: unknown = __neoUser?.reason;
      const __neoSlot = this._ic ??= {};
      __neoSlot.cancel = { reason: __neoReason };
      if (this._state === 'initializing') this._state = 'cancelling';
      __neoReject(__neoReason);
      this._neoAbort(__neoReason);
    };
    if (__neoUser.aborted) __neoRelay();
    else __neoUser.addEventListener('abort', __neoRelay, { once: true });
    const __neoWork = this._runInitialize();
    this._initWork = __neoWork;
    const __neoSettle = (): void => {
      __neoUser?.removeEventListener('abort', __neoRelay);
      const __neoSlot = this._ic;
      if (__neoSlot !== undefined && __neoSlot.signal === __neoUser) __neoSlot.signal = undefined;
    };
    void __neoWork.then(
      () => { __neoSettle(); __neoResolve(); },
      (__neoError: unknown) => { __neoSettle(); __neoReject(__neoError); },
    );
    return __neoObserved;
  }

  private _neoEarlyJoin(): Promise<void> {
    const __neoSlot = this._ic ??= {};
    let __neoEarly = __neoSlot.early;
    if (__neoEarly === undefined) {
      let __neoResolve: () => void = () => {};
      let __neoReject: (reason: unknown) => void = () => {};
      const __neoPromise = new ${realm('Promise')}<void>((resolve, reject) => {
        __neoResolve = resolve;
        __neoReject = reject;
      });
      __neoEarly = { promise: __neoPromise, resolve: __neoResolve, reject: __neoReject };
      __neoSlot.early = __neoEarly;
    }
    return __neoEarly.promise;
  }`;
}

/** `_guardPublic`, `_neoRefuse` and `_neoFail`: what a public call answers outside the ready state. */
function initializeGuards(visibility: 'private' | 'protected', reconfigurable: boolean, failedDetail: string): string {
  return `${visibility} _guardPublic(op: string = 'resolve()'): void {
    if (this._state !== 'ready') this._neoRefuse(op);
  }

  private _neoRefuse(op: string): void {
    if (this._state === 'created' || this._state === 'initializing' || this._state === 'cancelling') {
      throw this._neoFail('NEO_NOT_INITIALIZED', 'call await container.initialize() before ' + op);
    }
    ${reconfigurable ? `if (this._state === 'reconfiguring') {
      throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
    }
    ` : ''}if (this._state === 'failed') {
      throw this._neoFail('NEO_CONTAINER_FAILED', ${failedDetail}, this._failure);
    }
    if (this._state === 'destroying' || this._state === 'destroyed') {
      throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    }
  }

  ${visibility} _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new ${realm('Error')}(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }`;
}

/**
 * One async life for every minimal container of a module: `initialize`, the signal methods and the disposer.
 * A container keeps its own `_runInitialize` and its own idle signal. The class is not hoisted: write it before the containers.
 * Fields are declared here and initialised as class fields of the container, so `create` runs no second constructor and no per-field assignment.
 */
export function asyncLifeClass(className: string, signal: string, controller: string, make: string, formatToken: string): string {
  return `abstract class ${className} {
  declare protected name: string;
  declare protected _state: 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed';
  declare protected _initWork?: Promise<void> | undefined;
  declare protected _initObserved?: Promise<void> | undefined;
  declare protected _ic?: { controller?: ${controller} | undefined; signal?: ${signal} | undefined; cancel?: { readonly reason: unknown } | undefined; aborted?: { readonly reason: unknown } | undefined; early?: { readonly promise: Promise<void>; readonly resolve: () => void; readonly reject: (reason: unknown) => void } | undefined } | undefined;
  declare protected _failure: unknown;
  declare protected _neoFailedAt: unknown;
  declare protected _initRunning: boolean;
  declare protected _closed: boolean;
  declare protected _destroyWork?: Promise<void> | undefined;
  declare protected _syncInit: number;

  ${touchClosedMethod(false, 'protected')}

  ${disposerMember('protected')}

  ${lifeSignalMembers(signal, make)}

  protected abstract _runInitialize(): Promise<void>;

  ${initializeHead(signal, formatToken)}
}`;
}

/**
 * One disposal, observed (topic 22): `dispose` begins before the disposer runs and ends once, with the settlement of a
 * promise it returns or the error it throws. `registration` is the text of the expression that says which registration it
 * is; `call` the text of the call. The statements leave `__neoResult` for the code that follows, as the plain call does.
 */
function observedDisposal(registration: string, call: string): string {
  return `const __neoOp = this._neoObs().begin('dispose', this._scopeId, ${registration}); let __neoResult: unknown; try { __neoResult = ${call}; __neoResult = this._neoSettle(__neoOp, __neoResult); } catch (__neoThrown) { __neoOp('error', __neoThrown); throw __neoThrown; }`;
}

/**
 * The rollback of a failed initialization closes the values the journal keeps, by their cache key: the registration is
 * found from the key, in the order of the graph, so the dispose events of a rollback carry the ids of the other events.
 */
function registrationMember(graph: DependencyGraph, getImport: GetImport): string {
  const rows: string[] = [];
  for (const [tokenId, node] of graph.nodes) {
    if (node.service.type === 'parent' || node.service.type === 'alias' || node.service.lifecycle === 'transient') continue;
    rows.push(`if (key === ${resolveTokenKey(node.service, getImport)}) return ${JSON.stringify(tokenId)};`);
  }
  for (const [tokenId, nodes] of graph.multiNodes ?? []) {
    nodes.forEach((node, index) => {
      if (node.service.lifecycle === 'transient') return;
      rows.push(`if (key === ${multiRegistrationKey(node, tokenId, index)}) return ${JSON.stringify(`multi:${tokenId}:${index}`)};`);
    });
  }
  return `private _neoRegistration(key: unknown): string {
    ${rows.join('\n    ')}
    return '';
  }`;
}

/**
 * What a sync `initialize` reads of its options: whether the signal has aborted, and why. A sync container has nothing to
 * cancel while it runs, so an aborted signal refuses the call before any eager line, and the container is left as it was.
 * The shape is written inline: a sync class has no signal alias unless one of its factories reads a context.
 */
const SYNC_OPTIONS = '{ readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }';

/**
 * Sync containers still expose initialize(). It is not `async` and it does not
 * touch `_initialized`: those shapes belong to containers that have async work.
 */
export function generateSyncInitializeMethod(minimal = false, bound = '', reconfigurable = !minimal): string {
  return `public initialize(options?: ${SYNC_OPTIONS}): Promise<void> {
    ${bound}if (this._touchClosed(false)) return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
${reconfigurable ? `    if (this._reconfiguring) return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));\n` : ''}    if (this._failure !== undefined) return ${realm('Promise')}.reject(this._failure);
    if (options?.signal?.aborted) return ${realm('Promise')}.reject(options.signal.reason);
    return ${realm('Promise')}.resolve();
  }`;
}

/** Sync eager roots run once. A throw is the container failure: `initialize()` rejects it. ADR006 line 12. */
export function generateEagerSyncInitialize(lines: string[], minimal = false, bound = '', reconfigurable = !minimal): string {
  return `public initialize(options?: ${SYNC_OPTIONS}): Promise<void> {
    ${bound}if (this._touchClosed(false)) return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
${reconfigurable ? `    if (this._reconfiguring) return ${realm('Promise')}.reject(this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning'));\n` : ''}    if (this._failure !== undefined) return ${realm('Promise')}.reject(this._failure);
    if (this._eagerOnce) return ${realm('Promise')}.resolve();
    if (options?.signal?.aborted) return ${realm('Promise')}.reject(options.signal.reason);
    this._eagerOnce = true;
    try {
      ${lines.join('\n      ')}
    } catch (__neoEagerError) {
      this._failure = __neoEagerError;
      return ${realm('Promise')}.reject(__neoEagerError);
    }
    return ${realm('Promise')}.resolve();
  }`;
}

/** The state checks every `createScope` makes before it builds a scope, whatever the scope is given. */
function createScopeGuard(hasAsync: boolean, minimal: boolean, formatToken: string, reconfigurable = !minimal): string {
  return hasAsync
    ? `if (this._state === 'destroying' || this._state === 'destroyed' || this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
  if (this._state === 'failed') {
    throw this._neoFail('NEO_CONTAINER_FAILED', ${initFailedDetail(formatToken)});
  }
  if (this._state === 'initializing' || this._state === 'cancelling'${reconfigurable ? " || this._state === 'reconfiguring'" : ''}) {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }`
    : `${reconfigurable ? `if (this._reconfiguring) {
    throw this._neoFail('NEO_CONTAINER_BUSY', 'container is transitioning');
  }
  ` : ''}if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }`;
}

/** A scope shares the parent list and the name. It does not copy caches or call initialize(). The `new` names the class: it does not call the asyncDispose installer. */
export function generateCreateScopeMethod(context: EmitContext): string {
  const { className, hasAsync, observation, parents } = context;
  const args = parents ? 'this.legacy, this.name' : 'this.name';
  const build = observation
    ? `const __neoScope = new ${className}(${args});
    this._neoAdopt(__neoScope);
    return __neoScope;`
    : `return new ${className}(${args});`;
  return `public createScope(): ${className} {
    ${createScopeGuard(hasAsync, context.minimal, context.refs.formatToken, context.reconfigurable)}
    ${build}
  }`;
}

/**
 * `createScope` of a container: the plain one, or the one that takes the values of its inputs when the graph
 * declares some. The state checks are the same text.
 */
export function generateScopeMethod(context: EmitContext): string {
  const { graph, className, hasAsync, minimal, observation, reconfigurable, parents } = context;
  return hasScopeInputs(graph)
    ? inputCreateScopeMethod(className, createScopeGuard(hasAsync, minimal, context.refs.formatToken, reconfigurable), observation, parents)
    : generateCreateScopeMethod(context);
}

/**
 * Destroy and resolve share this helper so one edit changes both sides. Observed (topic 22), the first mark of a scope
 * releases it from the count of the scopes in use: `_closed` is the one place that says a container is closed.
 */
export function touchClosedMethod(observation = false, access: 'private' | 'protected' = 'private'): string {
  if (observation) {
    return `${access} _touchClosed(mark: boolean): boolean {
    if (mark) {
      if (!this._closed && this._scoped) this._obs?.scopeClosed();
      this._closed = true;
    }
    return this._closed;
  }`;
  }
  return `${access} _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }`;
}

export function assertParentsMethod(): string {
  return `private _assertParents(): void {
    if (!this.legacy) return;
    for (const legacyContainer of this.legacy) {
      if (legacyContainer && (legacyContainer as ${LEGACY_STATE})._closed) {
        throw this._neoFail('NEO_SCOPE_PARENT_DESTROYED', 'parent is destroyed: ' + (legacyContainer as ${LEGACY_STATE}).name);
      }
    }
  }`;
}

/** Sync output has no initialize() block, so it needs its own error helper. */
export function syncNeoFailMethod(): string {
  return `private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new ${realm('Error')}(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }`;
}
