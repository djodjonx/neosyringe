import type { AbortSignalLike } from '@djodjonx/neosyringe';
import { hasScenario, type Order, type Pool, type Probe, type TenantRequest, type Transaction } from './domain';

// The I/O of the pilot is simulated: a mock database pool, a probe that counts what is built and closed, and named holds
// that a test opens and closes by hand. No timer anywhere: a request waits on a hold, never on a delay.

/** Counters, ids and the event log. `recording: false` keeps the counters and drops the log, for a long soak. */
export class PilotProbe implements Probe {
  recording = true;
  readonly events: string[] = [];
  private readonly totals = new Map<string, number>();
  private readonly ids = new Map<string, number>();
  private readonly waiters = new Map<string, (() => void)[]>();
  private readonly signals = new Map<string, AbortSignal>();

  next(kind: string): number {
    const id = (this.ids.get(kind) ?? 0) + 1;
    this.ids.set(kind, id);
    return id;
  }

  note(event: string): void {
    if (this.recording) this.events.push(event);
    const waiting = this.waiters.get(event);
    if (waiting === undefined) return;
    this.waiters.delete(event);
    for (const wake of waiting) wake();
  }

  count(name: string, by = 1): void {
    this.totals.set(name, (this.totals.get(name) ?? 0) + by);
  }

  get(name: string): number {
    return this.totals.get(name) ?? 0;
  }

  /** Resolves when `event` is noted. Register it before the action that causes the event. */
  waitFor(event: string): Promise<void> {
    if (this.recording && this.events.includes(event)) return Promise.resolve();
    return new Promise((resolve) => {
      const waiting = this.waiters.get(event) ?? [];
      waiting.push(resolve);
      this.waiters.set(event, waiting);
    });
  }

  /** The signal a request scope was initialized with, by request id. Only kept while recording. */
  trackSignal(id: string, signal: AbortSignal): void {
    if (this.recording) this.signals.set(id, signal);
  }

  signalOf(id: string): AbortSignal | undefined {
    return this.signals.get(id);
  }
}

/** The message of an abort reason, for the probe. */
export function reasonText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** Named gates. `release(name)` before `wait(name)` is remembered once. */
export class Holds {
  private readonly waiting = new Map<string, { resolve: () => void; reject: (reason: unknown) => void }[]>();
  private readonly watchers = new Map<string, (() => void)[]>();
  private readonly opened = new Set<string>();

  wait(name: string, signal?: AbortSignalLike): Promise<void> {
    if (this.opened.delete(name)) return Promise.resolve();
    if (signal?.aborted === true) return Promise.reject(signal.reason);
    return new Promise((resolve, reject) => {
      const list = this.waiting.get(name) ?? [];
      const entry = { resolve, reject };
      list.push(entry);
      this.waiting.set(name, list);
      const onAbort = (): void => {
        this.forget(name, entry);
        reject(signal?.reason);
      };
      if (signal !== undefined) {
        signal.addEventListener('abort', onAbort, { once: true });
        const settle = entry.resolve;
        entry.resolve = (): void => {
          signal.removeEventListener('abort', onAbort);
          settle();
        };
      }
      const watchers = this.watchers.get(name);
      if (watchers !== undefined) {
        this.watchers.delete(name);
        for (const wake of watchers) wake();
      }
    });
  }

  release(name: string): void {
    const list = this.waiting.get(name);
    if (list === undefined) {
      this.opened.add(name);
      return;
    }
    this.waiting.delete(name);
    for (const entry of list) entry.resolve();
  }

  /** Lets every waiting request go. A test calls it before shutdown so a request stuck by a failed assertion cannot hang the teardown. */
  releaseAll(): void {
    for (const name of this.waiting.keys()) this.release(name);
  }

  /** Resolves once something waits on `name`. */
  whenWaiting(name: string): Promise<void> {
    if ((this.waiting.get(name)?.length ?? 0) > 0) return Promise.resolve();
    return new Promise((resolve) => {
      const list = this.watchers.get(name) ?? [];
      list.push(resolve);
      this.watchers.set(name, list);
    });
  }

  pending(): number {
    let total = 0;
    for (const list of this.waiting.values()) total += list.length;
    return total;
  }

  private forget(name: string, entry: { resolve: () => void }): void {
    const list = this.waiting.get(name);
    if (list === undefined) return;
    const rest = list.filter((candidate) => candidate !== entry);
    if (rest.length === 0) this.waiting.delete(name);
    else this.waiting.set(name, rest);
  }
}

export interface Ports {
  readonly probe: PilotProbe;
  readonly holds: Holds;
  /** A delay a bench puts in the mock I/O to give the database a cost. Unset in a test: no timer, no delay. */
  latency?: () => Promise<void>;
}

export function createPorts(): Ports {
  return { probe: new PilotProbe(), holds: new Holds() };
}

/** What a request borrows: the container never disposes it, and `dispose` here is the trap that proves it. */
export class BorrowedRequest implements TenantRequest {
  constructor(
    readonly id: string,
    readonly tenant: string,
    readonly scenario: string,
    private readonly probe: Probe,
  ) {
    probe.count('borrowedBuilt');
  }

  dispose(): void {
    this.probe.count('borrowedDisposed');
  }
}

/** The resource a request owns: built by the pool, closed by the scope. */
export class MockTransaction implements Transaction {
  alive = true;
  readonly late: boolean;

  constructor(private readonly request: TenantRequest, private readonly probe: Probe, late: boolean) {
    this.late = late;
    probe.count('txBuilt');
    probe.note(late ? `tx-built-late:${request.id}` : `tx-built:${request.id}`);
  }

  orders(): Promise<readonly Order[]> {
    const tenant = this.request.tenant;
    return Promise.resolve([
      { id: `${tenant}-1`, tenant, total: 10 },
      { id: `${tenant}-2`, tenant, total: 20 },
    ]);
  }

  dispose(): void {
    this.alive = false;
    this.probe.count('txDisposed');
    if (this.late) this.probe.count('txLate');
    this.probe.note(`tx-dispose:${this.request.id}`);
    if (hasScenario(this.request, 'cleanup-fail')) throw new Error('cleanup failed');
  }
}

/** The mock pool. `hold-honour` waits on a hold and stops when the signal aborts, `late-resource` waits and does not. */
export class MockPool implements Pool {
  constructor(private readonly ports: Ports) {
    ports.probe.count('poolBuilt');
  }

  async acquire(request: TenantRequest, signal: AbortSignalLike): Promise<MockTransaction> {
    const { holds, probe } = this.ports;
    if (hasScenario(request, 'init-fail')) throw new Error('initialize failed');
    if (hasScenario(request, 'hold-honour')) await holds.wait(`init:${request.id}`, signal);
    else if (hasScenario(request, 'late-resource')) await holds.wait(`init:${request.id}`);
    else await (this.ports.latency?.() ?? Promise.resolve());
    return new MockTransaction(request, probe, signal.aborted);
  }

  dispose(): void {
    this.ports.probe.count('poolDisposed');
    this.ports.probe.note('pool-dispose');
  }
}
