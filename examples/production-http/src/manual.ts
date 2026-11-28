import {
  AppAuditor,
  AppCounter,
  AppLogger,
  OrderService,
  RequestLogger,
  RequestService,
  TenantHook,
  TraceHook,
  type RequestServices,
  type TenantRequest,
} from './domain';
import { MockPool, type MockTransaction, type Ports } from './ports';
import type { ManagedScope } from './scope';
import { MemoryAudit } from './shared/kit';

// The same pilot without a container: the same classes and the same mock I/O, wired by hand. It owns what the container
// owns and closes it the same way (the transaction, a late one included), so a measure of the two compares wiring only.

/** What the application shares between requests. */
export interface ManualApp {
  readonly ports: Ports;
  readonly pool: MockPool;
  readonly counter: AppCounter;
  readonly auditor: AppAuditor;
}

export function createManualApp(ports: Ports): ManualApp {
  const logger = new AppLogger(ports.probe);
  return {
    ports,
    pool: new MockPool(ports),
    counter: new AppCounter(ports.probe),
    auditor: new AppAuditor(logger, new MemoryAudit()),
  };
}

/** Waits for `work` or for the abort of `signal`, whichever comes first. The work is not cancelled. */
function raceAbort<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) return work;
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = (): void => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export class ManualRequest implements ManagedScope {
  private acquiring: Promise<MockTransaction> | undefined;
  private transaction: MockTransaction | undefined;
  private destroyed = false;

  constructor(readonly request: TenantRequest, private readonly shared: ManualApp) {}

  async initialize(options?: { signal?: AbortSignal }): Promise<void> {
    const signal = options?.signal ?? new AbortController().signal;
    this.acquiring = this.shared.pool.acquire(this.request, signal);
    this.transaction = await raceAbort(this.acquiring, options?.signal);
  }

  services(): RequestServices {
    const { probe } = this.shared.ports;
    const transaction = this.transaction;
    if (transaction === undefined) throw new Error('the request scope is not initialized');
    const requestService = new RequestService(this.request, probe);
    return {
      request: this.request,
      orders: new OrderService(
        transaction,
        requestService,
        this.shared.counter,
        this.shared.auditor,
        new RequestLogger(this.request, probe),
      ),
      requestService,
      hooks: [new TenantHook(this.request), new TraceHook(this.request)],
      auditor: this.shared.auditor,
    };
  }

  /** Closes the transaction once, waiting for one that is still being acquired: a late resource is closed too. */
  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.acquiring === undefined) return;
    let built: MockTransaction;
    try {
      built = await this.acquiring;
    } catch {
      return;
    }
    try {
      built.dispose();
    } catch (error) {
      throw new AggregateError([error], 'dispose failed');
    }
  }
}
