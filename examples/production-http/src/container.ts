import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import {
  AppAuditor,
  AppCounter,
  AppLogger,
  OrderService,
  RequestLogger,
  RequestService,
  TenantHook,
  TraceHook,
  type Logger,
  type Pool,
  type Probe,
  type RequestHook,
  type RequestServices,
  type TenantRequest,
  type Transaction,
} from './domain';
import { createPorts, MockPool } from './ports';
import type { ObservationTarget } from './observation';
import type { ManagedScope } from './scope';
import { auditToken, MemoryAudit } from './shared/kit';

// The I/O of this process: one probe, one set of holds. A bundle holds one pilot, so this module-level value is the pilot's.
export const pilotPorts = createPorts();

const tenantRequest = useInterface<TenantRequest>();
const logger = useInterface<Logger>();
const probe = useInterface<Probe>();
const pool = useInterface<Pool>();
const transaction = useInterface<Transaction>();
const hook = useInterface<RequestHook>();

// #region app
// The application: built once, shared by every request. Its pool is an async factory, so `initialize()` waits for it.
export const app = defineBuilderConfig({
  name: 'PilotApp',
  injections: [
    { token: probe, useValue: pilotPorts.probe },
    { token: auditToken, provider: MemoryAudit },
    { token: logger, provider: AppLogger },
    { token: AppCounter },
    { token: AppAuditor },
    {
      token: pool,
      useFactory: true,
      dependencies: [],
      provider: async (): Promise<Pool> => {
        await Promise.resolve();
        return new MockPool(pilotPorts);
      },
    },
  ],
});
// #endregion app

// #region requests
// The request model: a scope per request, bound to the request it serves. It owns what its scopes build (the transaction,
// the request service) and borrows the request and everything the application owns. `AppAuditor` is not registered here:
// it stays the application's, with the application's logger, even though this container has a logger of its own.
export const requests = defineBuilderConfig({
  name: 'PilotRequest',
  useContainer: app,
  scopeInputs: [tenantRequest],
  injections: [
    { token: logger, provider: RequestLogger, scoped: true },
    { token: RequestService },
    {
      token: transaction,
      useFactory: true,
      dependencies: [pool, tenantRequest],
      provider: (context): Promise<Transaction> => (
        context.resolve(pool).acquire(context.resolve(tenantRequest), context.signal)
      ),
    },
    { token: hook, provider: TenantHook, multi: true },
    { token: hook, provider: TraceHook, multi: true },
    { token: OrderService },
  ],
});
// #endregion requests

/** A request scope with the services of the request. */
export interface RequestHandle extends ManagedScope {
  readonly request: TenantRequest;
  services(): RequestServices;
}

/** A scope that only watches: its `observe` and `stateSnapshot` exist when the build asked for observation. */
export interface ObserverHandle extends ManagedScope, ObservationTarget {}

// #region bind
/** Binds a scope to `request`. The scope is created, not initialized: the caller initializes and destroys it. */
export function bindRequest(request: TenantRequest): RequestHandle {
  const scope = requests.createScope({ values: [{ token: tenantRequest, useValue: request }] });
  return {
    request,
    initialize: (options) => scope.initialize(options),
    destroy: () => scope.destroy(),
    services: () => ({
      request,
      orders: scope.resolve(OrderService),
      requestService: scope.resolve(RequestService),
      hooks: scope.resolveAll(hook),
      auditor: scope.resolve(AppAuditor),
    }),
  };
}
// #endregion bind

/**
 * The scope the observation hangs on. A sink taken through a scope sees the whole tree, and the scope lets the sink go
 * when it is destroyed, so it lives as long as the pilot. It counts itself among the active scopes.
 */
export function bindObserver(request: TenantRequest): ObserverHandle {
  const scope = requests.createScope({ values: [{ token: tenantRequest, useValue: request }] });
  return {
    initialize: (options) => scope.initialize(options),
    destroy: () => scope.destroy(),
    observe: scope.observe?.bind(scope),
    stateSnapshot: scope.stateSnapshot?.bind(scope),
  };
}
