# production-http

A Node HTTP pilot for NeoSyringe: one scope per request on a plain `node:http` server, no framework. Guide: `docs/recipes/node-http.md`.

**What it is.** A synthetic, representative pilot. The database is a mock (`src/ports.ts`), the module has shared services, a service per request, an async factory, a disposable resource, a multi token and a dependency from another folder. `src/shared` stands in for a package shared between applications: it is a folder here, and the pilot makes no claim about a token that crosses a package boundary. It is **not** a real application and it does not replace a validation in production. The scripts here send load to a server on `127.0.0.1` that they start themselves; nothing goes to an external system. No performance figure is published with it: the bench scripts measure, and their numbers belong to the benchmark pages.

## Layout

| File | Role |
|------|------|
| `src/scope.ts` | `ManagedScope`, `usingScope` (cancellable), `withScope` (background task, awaited by `shutdown`). No Node import. |
| `src/http.ts` | `scopedHttp`: a scope per request, cancellation, report, listeners taken off. |
| `src/server.ts` | `listen`, `drain({ deadline })`. |
| `src/observation.ts` | `attachObservation`, `activeScopes`. No Node import. |
| `src/container.ts` | The application container and the request container (`scopeInputs`). |
| `src/domain.ts`, `src/shared/kit.ts` | The business classes, shared by the container and the manual assembly. |
| `src/ports.ts` | Mock I/O: pool, transaction, holds (named gates), probe (counters and event log). |
| `src/manual.ts` | The same pilot assembled by hand, for the bench. |
| `src/app.ts` | `start` (container), `startManual`, `shutdown`. |
| `src/smoke.ts` | A scripted run of both; its report is `tests/e2e/fixtures/production-http.expected.json`. |

## Start, drain, stop

The containers are module-level: **one pilot per module instance**. `shutdown` destroys them, so a new pilot is a new load of the module (the tests load a fresh copy each time).

```typescript
const pilot = await start({ report: (error) => console.error(error), port: 8080 });
// SIGTERM: stop accepting, wait for the handlers and the background tasks, give up at the operator's deadline.
const result = await pilot.shutdown({ deadline: AbortSignal.timeout(shutdownBudgetMilliseconds) });
// result: { completed: true, pending: 0 } after a clean drain, or { completed: false, pending } when the deadline passed.
```

The deadline is an `AbortSignal` the operator owns. The tests use a controller they abort by hand; no test reads a clock.

## Build

The plugin is the one of the workspace: `neoSyringePlugin.esbuild({ project, validation: 'strict', observation })`. `observation: true` adds `observe` and `stateSnapshot` to the containers; `start({ observation: channel })` then forwards the events to `channel` and `pilot.activeScopes()` answers a number. Without the build option, `activeScopes()` is `undefined` and nothing is forwarded.

Limit of the count: the container publishes no event for a scope that is created or ended. The pilot reads `stateSnapshot().activeScopes` through one observer scope of its own, which it removes from the count (`src/app.ts`, `src/observation.ts`). Details in the design notes below.

## Run and measure

```sh
pnpm build                       # the tests and the benches use the built plugin
pnpm vitest run tests/e2e/production-http.test.ts tests/e2e/t12-scopes-soak.test.ts tests/e2e/t12-integration-composition.test.ts
pnpm bench:soak                  # node --expose-gc tests/bench/scopes-soak.mjs: 10000 cycles, memory after GC between waves
pnpm bench:pilot                 # node --expose-gc tests/bench/pilot-cost.mjs: container against manual assembly
node scripts/ci/consumer-dist.mjs   # the pilot built and run from the packed archives
```

`bench:pilot` checks both variants against the pinned report before it samples, measures without an I/O delay first and then with one, and reports per-request percentiles. It prints numbers and no verdict.

## Design notes

The detail behind the recipe `docs/recipes/node-http.md`. The recipe shows the code; these notes say what each part guarantees.

### The shape

- The **application container** (`examples/production-http/src/container.ts:36`) is built once and shared by every request: the logger, the counters, an auditor, and the pool of connections, which is an async factory.
- The **request container** (`examples/production-http/src/container.ts:61`) has `useContainer` on the application and declares `scopeInputs` (`examples/production-http/src/container.ts:64`). It is a model: it makes one scope per request, bound to the request it serves (see [scope inputs](../../docs/guide/scopes.md#scope-inputs)). A scope owns what it builds (the transaction, the request service) and borrows the request and everything the application owns.
- A service the application owns **is not rewired** by a dependency of the request. The auditor is registered in the application only (`examples/production-http/src/container.ts:43`), so a request that resolves it gets the application's instance with the application's logger, even though the request container has a logger of its own (`examples/production-http/src/container.ts:66`). To rewire it, register it in the request container too.

### The scope helpers

The helpers ask a scope for `initialize` and `destroy` and nothing else, so they work on the full and on the minimal profile. They import nothing from Node.

`usingScope` (`examples/production-http/src/scope.ts:53`) creates the scope, initializes it with the signal, runs the work, and **always** destroys the scope once the scope exists, a failed `initialize` included. What it throws:

| Work | Cleanup | Thrown |
|------|---------|--------|
| succeeds | succeeds | the value |
| fails | succeeds | the work error, as it is |
| succeeds | fails | the error of the cleanup, as the container's `destroy()` threw it: an `AggregateError` whose `errors` hold the failures of the disposers |
| fails | fails | an `AggregateError` whose message is `request and cleanup failed` and whose `cause` is the work error |

`withScope` (`examples/production-http/src/scope.ts:20`) is the same contract without a signal, for a task that is not a request. A background task (`runBackground`, `examples/production-http/src/app.ts:173`) owns its own scope and never borrows the scope of a request that has ended. The `AggregateError` of work and cleanup failing together has the message `work and cleanup failed`. `shutdown` waits for the tasks that run, under the same deadline as the drain, before it destroys the containers (`examples/production-http/src/app.ts:182`); a task still running when the deadline passes is given up on (see [Start, drain and stop](#start-drain-and-stop)).

The work must cover everything that reads the scope. A promise that is left running after the callback resolves, or a stream that is returned instead of awaited, uses a scope that is already closed.

### The HTTP adapter

- `create(request)` binds the values of `scopeInputs` for this request. `run` gets the scope and the signal of the request and **resolves only when the response and any streaming pipeline are finished**.
- A request is cancelled when `request.aborted` is true, or when the response closes before it finished (`examples/production-http/src/http.ts:42`). A request whose body has simply ended is **not** cancelled, which is why the adapter never listens to `close` on the request. The signal aborts with an error whose message is `HTTP request aborted`. A request that was read to its end can no longer emit `aborted`: for it the close of the response is the only signal. The pilot reads a request that way on demand (`read-body`, `examples/production-http/src/app.ts:75`) so the tests reach that case, during `initialize` and during a stream.
- A handler error goes to `report`. A `report` that throws or rejects changes neither the response nor the error of the application, and the callback never rejects. There is one response: a second `end()` is not attempted, and a response whose headers are already sent is destroyed, so the client sees a cut reply and never a complete `200` with `Internal Server Error` after the first bytes (the scenario `fail-after-headers`, `examples/production-http/src/handler.ts:65`).
- The two listeners are taken off in `finally`. `ownListeners` (`examples/production-http/src/http.ts:20`) counts the ones of the adapter that are still there, and only those: what Node, a body parser or a pipeline adds is not in the count. The server sums it over every request it served, and the tests expect zero.

> **Deprecation.** `request.aborted` and the `aborted` event are deprecated in Node (DEP0156). The adapter keeps them because the closing rule above is the one the recipe specifies and the tests run on them. The `close` of the response is the replacement to move to when the deprecation becomes a removal; the rule about a finished body does not change.

### Resources that arrive late

When the client leaves during `initialize`, the signal aborts and `initialize` rejects at once. A factory that does not honour the signal is still running: `destroy()` waits for it and disposes what it produces **before** the scope close completes (see [cancelling an initialization](../../docs/api/container.md#cancelling-an-initialization)). The pilot has both factories, one that stops on the signal (`hold-honour`) and one that does not (`late-resource`), and the tests check the order: built late, disposed, then the close ends.

### Drain and stop in detail

`listen` (`examples/production-http/src/server.ts:26`) serves on a port (`0` asks for a free one). `drain({ deadline })` (`examples/production-http/src/server.ts:75`):

1. stops accepting: the listening socket closes and the idle connections are closed. A response that is still being made, and whose headers are not out yet, gets `connection: close` (`examples/production-http/src/server.ts:82`), so a client with a pool opens a new connection for its next request and is refused (`ECONNREFUSED`) instead of reusing one the server is about to close. A response whose headers are already out (a stream) cannot say it: its connection is closed once the handlers are done, and a pooled client that reuses it at that moment can get a reset. A request that Node hands to the server after the drain began is answered `503` with `connection: close` (`examples/production-http/src/server.ts:42`); no test reaches that branch from a client, it is a guard;
2. waits for the handlers that run, each of which includes the close of its scope. `shutdown` then waits for the background tasks, under the same deadline;
3. gives up when the `deadline` signal aborts: the connections are closed, and the handlers that still run see their response close and abort their signal. The result says how many handlers were still running (`{ completed: false, pending }`). A normal drain gives `{ completed: true, pending: 0 }`. A connection that is neither idle nor a handler (the head of a request that never ends) is closed at the deadline too, and the result stays `{ completed: true, pending: 0 }`.

```typescript
const pilot = await start({ report: (error) => logger.error(error) });
process.once('SIGTERM', async () => {
  // The deadline is the operator's: how long a shutdown may take before it is forced.
  const result = await pilot.shutdown({ deadline: AbortSignal.timeout(shutdownBudgetMilliseconds) });
  if (!result.completed) logger.warn(`gave up on ${result.pending} handlers`);
});
```

`shutdown` drains, waits for the background tasks (until the deadline), releases the observation and destroys the request container and the application container, in that order. A scope that is still open when the deadline passes is not destroyed by the shutdown: a background task given up on, or a scope made by `bind` and not destroyed. The application container is destroyed, so that scope answers `NEO_SCOPE_PARENT_DESTROYED` when it resolves a service again; closing it afterwards still disposes what it owns, once. A held HTTP request is not in that case: the deadline closes its connection and its signal aborts. The result of `shutdown` is the result of the drain: it does not count the background tasks given up on.

### Observation and the count of active scopes

The pilot can send the events of its containers to a Node `diagnostics_channel` channel (or to anything with `publish`) and read how many scopes are open. Both come from the build option `observation` ([Observability](../../docs/guide/observability.md)); a build without it has neither, and the pilot works the same.

Limits, each checked in the code:

- **No event marks a scope.** The events have three phases, `construct`, `initialize` and `dispose`. The number of scopes in use is the one the snapshot keeps: `activeScopes`, which a scope leaves when it is marked closed. The pilot reads that count, it does not rebuild it from events or from a counter of its own.
- **The model has no `observe` and no `stateSnapshot`.** `ContainerTemplate` has `createScope` and `destroy` only; a bound scope has the two members. The pilot therefore keeps one **observer scope**, created and never initialized, that takes the sink and reads the snapshot. It counts itself: `activeScopes` removes it (`examples/production-http/src/app.ts:180`).
- **A sink sees the tree of the scope it was taken through**, that is the request container and its scopes. The application container is a parent, and a container with a parent reports its own operations only: the pool of the application is not in the stream.
- The count includes a scope that a task made by hand with `bind` and did not destroy: it comes from the container, not from the handlers.

### What the tests prove, and what they do not

The scenarios run on a real server through the built plugin: a thousand interleaved requests with no mix of tenant or request service and one shared application service; success, a business error, a failed `initialize`, a failed cleanup, a disconnect during `initialize`, a stream and a disconnect during a stream; a resource that arrives after an abort; no listener left after the drain; a stuck handler given up at the deadline; a keep-alive client that has a request queued when the drain starts; a background task that the shutdown waits for; a handler that fails after its headers went out. A soak runs ten thousand cycles in waves and counts what was built and disposed. The container is also compared with a **manual assembly** of the same business classes, mock I/O and cleanup, which the bench uses.

They do not prove behaviour under a real database, a real network, a proxy, a framework adapter, or a real application. The pilot is also not a proof of the browser: the frontend, if claimed, has its own checks.
