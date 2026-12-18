import type { AbortSignalLike } from '@djodjonx/neosyringe';
import type { Audit } from './shared/kit';

// The business code of the pilot. The container and the hand assembly call these same classes: only the wiring differs.

/** What a request brings to its scope. A scope input: the container borrows it, the scope never disposes it. */
export interface TenantRequest {
  readonly id: string;
  readonly tenant: string;
  /** Comma-separated names the mock I/O and the handler react to: ok, business-error, init-fail, cleanup-fail, ... */
  readonly scenario: string;
}

export function hasScenario(request: TenantRequest, name: string): boolean {
  return request.scenario.split(',').includes(name);
}

export interface Order {
  readonly id: string;
  readonly tenant: string;
  readonly total: number;
}

/** A transaction: a resource a request owns and closes. */
export interface Transaction {
  readonly alive: boolean;
  orders(): Promise<readonly Order[]>;
}

/** The pool of the application: it hands out transactions. */
export interface Pool {
  acquire(request: TenantRequest, signal: AbortSignalLike): Promise<Transaction & { dispose(): void | Promise<void> }>;
  dispose(): void | Promise<void>;
}

export interface Logger {
  readonly scope: string;
  log(line: string): void;
}

/** Counters and event log of the mock I/O: what the tests read. */
export interface Probe {
  next(kind: string): number;
  note(event: string): void;
  count(name: string, by?: number): void;
}

export interface RequestHook {
  readonly name: string;
  apply(trace: string[]): void;
}

export class AppLogger implements Logger {
  readonly scope = 'app';

  constructor(private readonly probe: Probe) {}

  log(line: string): void {
    this.probe.note(`log:${this.scope}:${line}`);
  }
}

export class RequestLogger implements Logger {
  readonly scope: string;

  constructor(request: TenantRequest, private readonly probe: Probe) {
    this.scope = `request:${request.tenant}/${request.id}`;
  }

  log(line: string): void {
    this.probe.note(`log:${this.scope}:${line}`);
  }
}

/** Application-wide, one per process: every request reaches the same instance. */
export class AppCounter {
  readonly id: number;
  private hits = 0;

  constructor(probe: Probe) {
    this.id = probe.next('app');
  }

  hit(): number {
    this.hits += 1;
    return this.hits;
  }
}

/** Owned by the parent. It keeps the application logger even when a request scope registers its own `Logger`. */
export class AppAuditor {
  constructor(private readonly logger: Logger, private readonly audit: Audit) {}

  get loggerScope(): string {
    return this.logger.scope;
  }

  note(text: string): void {
    this.logger.log(text);
    this.audit.add(text);
  }
}

/** One per request: it holds the request it was built for. */
export class RequestService {
  readonly id: number;

  constructor(readonly request: TenantRequest, probe: Probe) {
    this.id = probe.next('request');
  }
}

export class TenantHook implements RequestHook {
  readonly name = 'tenant';

  constructor(private readonly request: TenantRequest) {}

  apply(trace: string[]): void {
    trace.push(`tenant:${this.request.tenant}`);
  }
}

export class TraceHook implements RequestHook {
  readonly name = 'trace';

  constructor(private readonly request: TenantRequest) {}

  apply(trace: string[]): void {
    trace.push(`trace:${this.request.id}`);
  }
}

export class BusinessError extends Error {
  readonly code = 'ORDER_REJECTED';

  constructor(tenant: string) {
    super(`order rejected for ${tenant}`);
    this.name = 'BusinessError';
  }
}

export class OrderService {
  constructor(
    private readonly transaction: Transaction,
    private readonly requestService: RequestService,
    private readonly counter: AppCounter,
    private readonly auditor: AppAuditor,
    private readonly logger: Logger,
  ) {}

  async summary(request: TenantRequest): Promise<{
    readonly orders: readonly Order[];
    readonly requestServiceId: number;
    readonly appServiceId: number;
    readonly hits: number;
    readonly auditorScope: string;
    readonly loggerScope: string;
  }> {
    const orders = await this.transaction.orders();
    this.auditor.note(`summary ${request.id}`);
    this.logger.log(`summary ${orders.length}`);
    return {
      orders,
      requestServiceId: this.requestService.id,
      appServiceId: this.counter.id,
      hits: this.counter.hit(),
      auditorScope: this.auditor.loggerScope,
      loggerScope: this.logger.scope,
    };
  }

  reject(request: TenantRequest): never {
    throw new BusinessError(request.tenant);
  }

  /** True while the transaction of this request is still open. */
  get transactionAlive(): boolean {
    return this.transaction.alive;
  }
}

/** The services of one request, wired by the container or by hand. */
export interface RequestServices {
  readonly request: TenantRequest;
  readonly orders: OrderService;
  readonly requestService: RequestService;
  readonly hooks: readonly RequestHook[];
  readonly auditor: AppAuditor;
}
