/**
 * Test oracle of topic 06: the pack's reference lifecycle machine and ownership journal, copied as typed test code. The
 * product emits no class of this name (a second machine beside `_state` is forbidden: pack REVUE-FINALE.md:42 and
 * implementation/topics/06.md:67); the generated `_state` machine is the controller. These classes are what the product is
 * compared with, operation by operation, in t06-oracle-differential.test.ts. Nothing in `src` imports this file.
 *
 * Sources, all under /Users/jonathan/Downloads/neosyringe/implementation/src/:
 * - integration/lifecycle-controller.ts: `LifecycleController` (the non-null assertion on `observed` is a `?? Promise.resolve()`).
 * - integration/ownership-journal.ts: `OwnershipJournal`.
 * - reference/t06-lifecycle.ts: `closeJournal`.
 * - reference/t21-disposal-protocol.ts: `selectDisposer`, used by the journal.
 * - integration/async-jobs.ts: `runInitializationJobs`; the `MinHeap` of ready jobs is a list sorted by (order, position),
 *   which pops the same job in the same order.
 */

export type OracleState = 'created' | 'initializing' | 'cancelling' | 'ready' | 'failed' | 'destroying' | 'destroyed';

export interface CodedError extends Error {
  readonly code: string;
}

export function coded(code: string, cause?: unknown): CodedError {
  return Object.assign(new Error(code, { cause }), { code });
}

export interface InitJob {
  readonly id: string;
  readonly dependencies: readonly string[];
  readonly order: number;
  run(signal: AbortSignal): void | PromiseLike<void>;
}

export async function runInitializationJobs(jobs: readonly InitJob[], concurrency: number, signal: AbortSignal): Promise<void> {
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) throw new Error('invalid concurrency');
  const byId = new Map(jobs.map((job) => [job.id, job]));
  if (byId.size !== jobs.length) throw new Error('duplicate initialization job');
  const degree = new Map<string, number>();
  const successors = new Map<string, string[]>();
  for (const job of jobs) {
    const dependencies = new Set(job.dependencies);
    degree.set(job.id, dependencies.size);
    for (const dependency of dependencies) {
      if (!byId.has(dependency)) throw new Error('missing initialization dependency');
      const list = successors.get(dependency) ?? [];
      list.push(job.id);
      successors.set(dependency, list);
    }
  }
  const position = new Map(jobs.map((job, index) => [job.id, index]));
  const rank = (id: string): number => byId.get(id)?.order ?? 0;
  const place = (id: string): number => position.get(id) ?? 0;
  const ready: string[] = jobs.filter((job) => degree.get(job.id) === 0).map((job) => job.id);
  const active = new Set<Promise<void>>();
  const failures: unknown[] = [];
  let wake: (() => void) | undefined;
  while (ready.length > 0 || active.size > 0) {
    while (ready.length > 0 && active.size < concurrency && failures.length === 0 && !signal.aborted) {
      ready.sort((left, right) => rank(left) - rank(right) || place(left) - place(right));
      const id = ready.shift();
      if (id === undefined) break;
      const job = byId.get(id);
      const task: Promise<void> = Promise.resolve()
        .then(() => {
          signal.throwIfAborted();
          return job?.run(signal);
        })
        .then(
          () => {
            for (const child of successors.get(id) ?? []) {
              const left = (degree.get(child) ?? 1) - 1;
              degree.set(child, left);
              if (left === 0) ready.push(child);
            }
          },
          (error: unknown) => {
            failures.push(error);
          },
        )
        .finally(() => {
          active.delete(task);
          const notify = wake;
          wake = undefined;
          notify?.();
        });
      active.add(task);
    }
    if (failures.length > 0 || signal.aborted) {
      await Promise.all(active);
      break;
    }
    if (active.size > 0) {
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, 'initialization failed', { cause: failures[0] });
  signal.throwIfAborted();
}

export interface DisposalSymbols {
  sync?: symbol;
  async?: symbol;
}

export function availableDisposalSymbols(): DisposalSymbols {
  const symbols = Symbol as SymbolConstructor & { dispose?: symbol; asyncDispose?: symbol };
  return { sync: symbols.dispose, async: symbols.asyncDispose };
}

export function selectDisposer(
  value: unknown,
  symbols: DisposalSymbols = availableDisposalSymbols(),
): { protocol: 'legacy' | 'async' | 'sync'; invoke(): unknown } | undefined {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  const target: object = value;
  const legacy: unknown = Reflect.get(target, 'dispose');
  if (typeof legacy === 'function') {
    return { protocol: 'legacy', invoke: () => Reflect.apply(legacy, target, []) };
  }
  const candidates: readonly [symbol | undefined, 'async' | 'sync'][] = [
    [symbols.async, 'async'],
    [symbols.sync, 'sync'],
  ];
  for (const [key, protocol] of candidates) {
    if (key === undefined) continue;
    const method: unknown = Reflect.get(target, key);
    if (method === undefined || method === null) continue;
    if (typeof method !== 'function') throw new TypeError('disposal protocol must be callable');
    return { protocol, invoke: () => Reflect.apply(method, target, []) };
  }
  return undefined;
}

export class OwnershipJournal {
  private readonly entries = new Map<string, { value: unknown; rank: number }>();
  private readonly borrowed = new Set<unknown>();
  private closing?: Promise<void>;

  store(id: string, value: unknown, rank: number, ownership: 'owned' | 'borrowed'): void {
    if (this.closing) throw new Error('journal is closing');
    if (this.entries.has(id)) throw new Error('resource slot already stored');
    if (ownership === 'borrowed') this.borrowed.add(value);
    this.entries.set(id, { value, rank });
  }

  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.closing = Promise.resolve().then(async () => {
      const seen = new Set<unknown>();
      const errors: unknown[] = [];
      const ordered = [...this.entries.values()].sort((left, right) => left.rank - right.rank);
      try {
        for (const { value } of ordered) {
          if (this.borrowed.has(value) || seen.has(value)) continue;
          seen.add(value);
          try {
            await selectDisposer(value)?.invoke();
          } catch (error) {
            errors.push(error);
          }
        }
      } finally {
        this.entries.clear();
        this.borrowed.clear();
      }
      if (errors.length) throw new AggregateError(errors, 'cleanup failed');
    });
    return this.closing;
  }
}

export interface LifecycleHooks {
  assertParents(): void;
  rollback(): Promise<void>;
  close(): Promise<void>;
}

export class LifecycleController {
  state: OracleState = 'created';
  failure: unknown;
  private work?: Promise<void>;
  private observed?: Promise<void>;
  private closing?: Promise<void>;
  private controller?: AbortController;
  private external?: AbortSignal;

  constructor(private readonly hooks: LifecycleHooks) {}

  assertReadable(): void {
    if (this.state === 'destroying' || this.state === 'destroyed') throw coded('NEO_CONTAINER_DESTROYED');
    if (this.state === 'failed') throw coded('NEO_CONTAINER_FAILED', this.failure);
    if (this.state !== 'ready') throw coded('NEO_NOT_INITIALIZED');
    this.hooks.assertParents();
  }

  initialize(jobs: readonly InitJob[], concurrency = 1, signal?: AbortSignal): Promise<void> {
    if (this.state === 'ready') return Promise.resolve();
    if (this.state === 'initializing' || this.state === 'cancelling') {
      if (signal !== undefined && signal !== this.external) return Promise.reject(coded('NEO_INIT_OPTIONS_CONFLICT'));
      return this.observed ?? Promise.resolve();
    }
    if (this.state === 'failed') return Promise.reject(this.failure);
    if (this.state !== 'created') return Promise.reject(coded('NEO_CONTAINER_DESTROYED'));
    try {
      this.hooks.assertParents();
    } catch (error) {
      return Promise.reject(error);
    }
    this.state = 'initializing';
    const controller = new AbortController();
    this.controller = controller;
    this.external = signal;
    const relay = (): void => {
      controller.abort(signal?.reason);
    };
    const abort = (): void => {
      if (this.state === 'initializing') this.state = 'cancelling';
    };
    controller.signal.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) relay();
    else signal?.addEventListener('abort', relay, { once: true });
    // Defer user work until both actual and observed promises are installed.
    const work = Promise.resolve().then(async () => {
      try {
        await runInitializationJobs(jobs, concurrency, controller.signal);
        if (this.state === 'initializing') this.state = 'ready';
      } catch (error) {
        let failure = error;
        try {
          await this.hooks.rollback();
        } catch (cleanup) {
          failure = new AggregateError([error, cleanup], 'initialization and rollback failed', { cause: error });
        }
        this.failure = failure;
        if (this.state !== 'destroying' && this.state !== 'destroyed') this.state = 'failed';
        throw failure;
      } finally {
        signal?.removeEventListener('abort', relay);
        controller.signal.removeEventListener('abort', abort);
      }
    });
    this.work = work;
    const observed = new Promise<void>((resolve, reject) => {
      const stopWaiting = (): void => reject(controller.signal.reason);
      if (controller.signal.aborted) stopWaiting();
      else controller.signal.addEventListener('abort', stopWaiting, { once: true });
      void work.then(
        () => {
          controller.signal.removeEventListener('abort', stopWaiting);
          resolve();
        },
        (error: unknown) => {
          controller.signal.removeEventListener('abort', stopWaiting);
          reject(error);
        },
      );
    });
    this.observed = observed;
    return observed;
  }

  destroy(): Promise<void> {
    if (this.state === 'destroyed') return Promise.resolve();
    if (this.closing) return this.closing;
    this.state = 'destroying';
    // Install closing before emitting an abort event which may run user listeners.
    this.closing = Promise.resolve().then(async () => {
      this.controller?.abort(coded('NEO_CONTAINER_DESTROYED'));
      if (this.work) {
        try {
          await this.work;
        } catch {
          /* rollback already attempted */
        }
      }
      try {
        await this.hooks.close();
      } finally {
        this.state = 'destroyed';
      }
    });
    return this.closing;
  }

  settled(): Promise<void> {
    return this.work ?? Promise.resolve();
  }
}

export interface CloseEntry {
  readonly resource: object;
  readonly owned: boolean;
  readonly dispose: () => void | PromiseLike<void>;
}

export async function closeJournal(entries: readonly CloseEntry[]): Promise<void> {
  const borrowed = new Set(entries.filter((entry) => !entry.owned).map((entry) => entry.resource));
  const closed = new Set<object>();
  const failures: unknown[] = [];
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry === undefined) continue;
    if (!entry.owned || borrowed.has(entry.resource) || closed.has(entry.resource)) continue;
    closed.add(entry.resource);
    try {
      await entry.dispose();
    } catch (failure) {
      failures.push(failure);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'resource cleanup failed');
}
