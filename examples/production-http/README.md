# production-http

A Node HTTP pilot for NeoSyringe: one scope per request on a plain `node:http` server, no framework. Guide: `docs/guide/production-http.md`.

**What it is.** A synthetic, representative pilot. The database is a mock (`src/ports.ts`), the module has shared services, a service per request, an async factory, a disposable resource, a multi token and a dependency from another folder. `src/shared` stands in for a package shared between applications: it is a folder here, and the pilot makes no claim about a token that crosses a package boundary. It is **not** a real application and it does not replace a validation in production. The scripts here send load to a server on `127.0.0.1` that they start themselves; nothing goes to an external system.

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

Limit of the count: the container publishes no event for a scope that is created or ended. The pilot reads `stateSnapshot().activeScopes` through one observer scope of its own, which it removes from the count (`src/app.ts`, `src/observation.ts`). Details and citations in the guide.

## Run and measure

```sh
pnpm build                       # the tests and the benches use the built plugin
pnpm vitest run tests/e2e/production-http.test.ts tests/e2e/t12-scopes-soak.test.ts tests/e2e/t12-integration-composition.test.ts
pnpm bench:soak                  # node --expose-gc tests/bench/scopes-soak.mjs: 10000 cycles, memory after GC between waves
pnpm bench:pilot                 # node --expose-gc tests/bench/pilot-cost.mjs: container against manual assembly
node scripts/ci/consumer-dist.mjs   # the pilot built and run from the packed archives
```

`bench:pilot` checks both variants against the pinned report before it samples, measures without an I/O delay first and then with one, and reports per-request percentiles. It prints numbers and no verdict.
