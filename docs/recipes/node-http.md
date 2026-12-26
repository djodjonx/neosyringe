# Node HTTP server

Open one scope per request on a plain `node:http` server, then drain it and stop it cleanly.

Requirements:

- A TypeScript project bundled with esbuild.
- `@djodjonx/neosyringe` and `@djodjonx/neosyringe-plugin` from npm.

## 1. Declare two containers

The application container is built once and shared by every request. The request container declares `useContainer` on the application and `scopeInputs`, so each scope is bound to the request it serves (see [scope inputs](/guide/scopes#scope-inputs)). A scope owns what it builds and borrows the request and everything the application owns. A service registered only in the application keeps the application's instance; register it in the request container too to rewire it.

<<< @/../examples/production-http/src/domain.ts

`createPorts`, `MockPool`: fake I/O. `Audit`, `auditToken`, `MemoryAudit`: a shared audit service.

<<< @/../examples/production-http/src/container.ts#app

<<< @/../examples/production-http/src/container.ts#requests

## 2. Wrap the work in a scope

The helpers ask a scope for `initialize` and `destroy` only, so they work on the full and the minimal profile.

<<< @/../examples/production-http/src/scope.ts#scope-contract

<<< @/../examples/production-http/src/scope.ts#using-scope

`usingScope` initializes the scope with the signal, runs the work, and always destroys the scope, even when `initialize` failed. It throws:

| Work | Cleanup | Thrown |
|------|---------|--------|
| succeeds | succeeds | the value |
| fails | succeeds | the work error |
| succeeds | fails | the cleanup error, an `AggregateError` of the disposer failures |
| fails | fails | an `AggregateError` `request and cleanup failed`, whose `cause` is the work error |

`withScope` is the same without a signal, for a background task that owns its scope. Await everything that reads the scope: a promise left running, or a stream returned instead of awaited, uses a closed scope.

## 3. Serve each request in its scope

<<< @/../examples/production-http/src/http.ts#scoped-http

`own` marks an adapter listener.

- `create(request)` binds the `scopeInputs` for this request. `run` resolves only when the response and any streaming pipeline are finished.
- A request is cancelled when `request.aborted` is true or the response closes before it finished. The signal aborts with `HTTP request aborted`.
- A handler error goes to `report`. A `report` that throws changes neither the response nor the error of the application.
- A response whose headers are already sent is destroyed, so the client sees a cut reply, never a complete `200` with an error body.

## 4. Start, drain and stop

<<< @/../examples/production-http/src/app.ts#start

`start` also uses `handleRequest` (serves), `listen` (opens the port), `bindRequest` and `bindObserver` (make scopes), `requestOf` (reads headers), `noted` (logs), `settledBefore` (waits) and `noop`; `PilotOptions`, `Pilot`, `ShutdownOptions`, `DrainResult` are its types.

`drain({ deadline })` stops accepting, then waits for the handlers, each of which includes the close of its scope. When the `deadline` signal aborts, it closes the connections and the handlers see their signal abort. The result is `{ completed: true, pending: 0 }` after a clean drain and `{ completed: false, pending }` when it gave up.

`shutdown` drains, waits for the background tasks, releases the observation, then destroys the request container and the application container, in that order.

When the client leaves during `initialize`, the signal aborts and `initialize` rejects at once. A factory that ignores the signal keeps running: `destroy()` waits for it and disposes what it built before the scope closes (see [cancelling an initialization](/api/container#cancelling-an-initialization)).

## 5. Count the open scopes

The build option `observation` sends the container events to a `diagnostics_channel` channel and gives the snapshot an `activeScopes` count (see [Observability](/guide/observability)). Without it the server works the same.

<<< @/../examples/production-http/src/observation.ts#observation

No event marks a scope: the example reads `activeScopes` through one observer scope that it removes from the count.

## 6. Build and run

Copy the folder `examples/production-http`, then run in the copy.

```bash
npm install -D esbuild @types/node @djodjonx/neosyringe @djodjonx/neosyringe-plugin
node build.mjs     # writes dist/pilot.mjs
node serve.mjs     # prints "listening 3000"; PORT=0 asks for a free port
```

`build.mjs` bundles the server with the esbuild plugin, in strict validation and with observation:

<<< @/../examples/production-http/build.mjs

`serve.mjs` starts it and, on `SIGTERM`, drains it and prints the result of the drain:

<<< @/../examples/production-http/serve.mjs

Send a request. It answers `200`:

```bash
curl -i -H 'x-request-id: r1' -H 'x-tenant: acme' -H 'x-scenario: ok' http://127.0.0.1:3000/
```

## Full example

The whole server is [examples/production-http](https://github.com/djodjonx/neosyringe/tree/main/examples/production-http). Its README holds the design notes.
