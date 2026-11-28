import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ObservationChannel } from '@djodjonx/neosyringe';
import { app, bindObserver, bindRequest, pilotPorts, requests, type RequestHandle } from './container';
import { hasScenario, type RequestServices, type TenantRequest } from './domain';
import { handleRequest } from './handler';
import { scopedHttp } from './http';
import { createManualApp, ManualRequest } from './manual';
import { activeScopes, attachObservation } from './observation';
import { BorrowedRequest, createPorts, reasonText, type PilotProbe, type Ports } from './ports';
import { listen, type DrainResult, type RunningServer } from './server';
import { withScope, type ManagedScope } from './scope';

export interface PilotOptions {
  /** Where the errors of the handlers go. It may throw or reject: the response and the application error stay the same. */
  readonly report: (error: unknown) => unknown;
  /** Where the observation events go, when the build asked for observation. Absent: no observation, no scope count. */
  readonly observation?: ObservationChannel;
  /** Keep the event log of the probe (default). `false` keeps the counters only, for a long soak. */
  readonly record?: boolean;
  readonly port?: number;
}

export interface ShutdownOptions {
  /** The operational deadline of the drain: when it aborts, the handlers still running are given up on. */
  readonly deadline: AbortSignal;
}

export interface ServingPilot {
  readonly port: number;
  readonly ports: Ports;
  inFlight(): number;
  /** Resolves when no handler runs. */
  idle(): Promise<void>;
  listeners(): number;
  /** Stops accepting, waits for the handlers that run, gives up at the deadline. */
  drain(options: ShutdownOptions): Promise<DrainResult>;
  /** Drains, then releases the observation and destroys the containers. */
  shutdown(options: ShutdownOptions): Promise<DrainResult>;
}

export interface Pilot extends ServingPilot {
  readonly app: typeof app;
  readonly requests: typeof requests;
  /** A request scope for `request`, made like the server makes one. The caller initializes and destroys it. */
  bind(request: TenantRequest): RequestHandle;
  /** A task that is not a request: it owns its own scope and closes it. */
  runBackground<T>(request: TenantRequest, work: (services: RequestServices) => T | PromiseLike<T>): Promise<T>;
  /** Scopes made and not destroyed yet, read from the observation of the build. `undefined` without it. */
  activeScopes(): number | undefined;
}

interface Served extends ManagedScope {
  readonly request: TenantRequest;
  services(): RequestServices;
}

/** The request of an HTTP message: three headers. The container borrows it, the scope never disposes it. */
function requestOf(request: IncomingMessage, response: ServerResponse, probe: PilotProbe): TenantRequest {
  const header = (name: string, fallback: string): string => {
    const value = request.headers[name];
    return typeof value === 'string' ? value : fallback;
  };
  const info = new BorrowedRequest(header('x-request-id', 'anonymous'), header('x-tenant', 'public'), header('x-scenario', 'ok'), probe);
  if (hasScenario(info, 'read-body')) readBody(request, response, info.id, probe);
  return info;
}

/**
 * What a body parser in front of the scope does: it reads the request to its end. A request read to its end is complete, so
 * Node does not emit `aborted` on it when the client leaves: only the close of the response can tell. The probe records what
 * Node did, in the order it did it: `scopedHttp` listens to the close of the response before it calls `create`, so its abort
 * is noted before `response-closed` is. Every listener is on the request or the response, which go with the request: nothing
 * is left on a kept-alive socket.
 */
function readBody(request: IncomingMessage, response: ServerResponse, id: string, probe: PilotProbe): void {
  request.once('end', () => probe.note(`request-ended:${id}`));
  request.once('aborted', () => probe.note(`request-aborted:${id}`));
  response.once('close', () => probe.note(`response-closed:${id}`));
  request.resume();
}

/** Notes what a scope does, in order, so a test can read the order. The same wrapper serves both assemblies. */
function noted(inner: Served, probe: PilotProbe): Served {
  const id = inner.request.id;
  return {
    request: inner.request,
    services: () => inner.services(),
    initialize(options) {
      const signal = options?.signal;
      if (signal !== undefined) {
        probe.trackSignal(id, signal);
        signal.addEventListener(
          'abort',
          () => {
            probe.note(`aborted:${id}`);
            probe.note(`abort-reason:${id}:${reasonText(signal.reason)}`);
          },
          { once: true },
        );
      }
      probe.note(`initialize:${id}`);
      return inner.initialize(options);
    },
    async destroy() {
      probe.note(`destroy:start:${id}`);
      try {
        await inner.destroy();
      } finally {
        probe.note(`destroy:end:${id}`);
      }
    },
  };
}

const noop = (): void => {};

/**
 * Waits until every task has settled, or until the deadline aborts, whichever comes first. A task that starts meanwhile is
 * waited for too. Resolves `true` when nothing was left running.
 */
async function settledBefore(tasks: ReadonlySet<Promise<void>>, deadline: AbortSignal): Promise<boolean> {
  if (tasks.size === 0) return true;
  let onAbort: (() => void) | undefined;
  const expired = new Promise<false>((resolve) => {
    onAbort = (): void => resolve(false);
    if (deadline.aborted) onAbort();
    else deadline.addEventListener('abort', onAbort, { once: true });
  });
  const settled = (async (): Promise<true> => {
    while (tasks.size > 0) await Promise.allSettled(tasks);
    return true;
  })();
  try {
    return await Promise.race([settled, expired]);
  } finally {
    if (onAbort !== undefined) deadline.removeEventListener('abort', onAbort);
  }
}

// #region start
/** Starts the pilot on a port. One pilot per module instance: the containers are module-level and destroyed by `shutdown`. */
export async function start(options: PilotOptions): Promise<Pilot> {
  const probe = pilotPorts.probe;
  probe.recording = options.record ?? true;
  await app.initialize();
  // The observer is never initialized: it builds nothing, it only reads the counters and takes the sink.
  const observer = options.observation === undefined ? undefined : bindObserver({ id: 'observer', tenant: 'observer', scenario: 'ok' });
  const stopObserving = observer !== undefined && options.observation !== undefined ? attachObservation(observer, options.observation) : noop;

  // The background tasks that run: a task owns its scope, and `shutdown` waits for it before the containers go.
  const background = new Set<Promise<void>>();
  const handler = scopedHttp(
    (request, response) => noted(bindRequest(requestOf(request, response, probe)), probe),
    (request, response, scope, signal) => handleRequest(request, response, scope.services(), signal, pilotPorts),
    options.report,
  );
  const server = await listen(handler, { port: options.port });
  let drained: Promise<DrainResult> | undefined;
  const drain = (drainOptions: ShutdownOptions): Promise<DrainResult> => {
    drained ??= server.drain(drainOptions);
    return drained;
  };

  return {
    port: server.port,
    ports: pilotPorts,
    app,
    requests,
    inFlight: () => server.inFlight(),
    idle: () => server.idle(),
    listeners: () => server.listeners(),
    bind: (request) => bindRequest(request),
    runBackground(request, work) {
      const task = withScope({ createScope: () => noted(bindRequest(request), probe) }, (scope) => work(scope.services()));
      const tracked: Promise<void> = task.then(noop, noop).finally(() => background.delete(tracked));
      background.add(tracked);
      return task;
    },
    // The observer is one of the scopes it counts: it is not a request.
    activeScopes: () => (observer === undefined ? undefined : activeScopes(observer, 1)),
    drain,
    async shutdown(shutdownOptions) {
      const result = await drain(shutdownOptions);
      // A task that is still running at the deadline is given up on: its scope is left open, as `docs/guide/production-http.md` says.
      await settledBefore(background, shutdownOptions.deadline);
      stopObserving();
      await observer?.destroy();
      await requests.destroy();
      await app.destroy();
      return result;
    },
  };
}
// #endregion start

/** The pilot without a container: same handler, same mock I/O, same cleanup, wired by hand. */
export async function startManual(options: PilotOptions): Promise<ServingPilot> {
  const ports = createPorts();
  ports.probe.recording = options.record ?? true;
  const shared = createManualApp(ports);
  const handler = scopedHttp(
    (request, response) => {
      const scope = new ManualRequest(requestOf(request, response, ports.probe), shared);
      return noted(scope, ports.probe);
    },
    (request, response, scope, signal) => handleRequest(request, response, scope.services(), signal, ports),
    options.report,
  );
  const server: RunningServer = await listen(handler, { port: options.port });
  let drained: Promise<DrainResult> | undefined;
  const drain = (drainOptions: ShutdownOptions): Promise<DrainResult> => {
    drained ??= server.drain(drainOptions);
    return drained;
  };
  return {
    port: server.port,
    ports,
    inFlight: () => server.inFlight(),
    idle: () => server.idle(),
    listeners: () => server.listeners(),
    drain,
    async shutdown(shutdownOptions) {
      const result = await drain(shutdownOptions);
      await shared.pool.dispose();
      return result;
    },
  };
}
