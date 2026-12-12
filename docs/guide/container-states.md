# Container lifecycle

A container is created, initialized, used, then destroyed. It can also be cancelled, reconfigured or fail. This page says what each call does in each state, and who closes what.

<<< @/../examples/new-api/async.ts#container

Call `await container.initialize()` once at startup, resolve synchronously after it, and call `await container.destroy()` at shutdown. See [Async services](./async.md).

## States <Badge type="tip" text="main only" />

| State | `resolve` | `initialize` | `destroy` |
|-------|-----------|--------------|-----------|
| Created, async work pending | `NEO_NOT_INITIALIZED` | Starts the work | Ends the container |
| Initializing, or cancelling | `NEO_NOT_INITIALIZED` | Returns the same promise. Another signal: `NEO_INIT_OPTIONS_CONFLICT` | Waits for the work, then ends the container |
| Ready | Works | Returns at once | Disposes the owned instances |
| Reconfiguring (`override`, `overrideMany`, `clearOverrides`) | `NEO_CONTAINER_BUSY` | Rejects with `NEO_CONTAINER_BUSY` | Rejects with `NEO_CONTAINER_BUSY` |
| Failed (`initialize()` rejected) | `NEO_CONTAINER_FAILED` | Rejects again with the first error | Ends the container |
| Destroyed | `NEO_CONTAINER_DESTROYED` | `NEO_CONTAINER_DESTROYED` | Does nothing |

- A container with no async factory and no eager root is ready at once.
- `override`, `overrideMany`, `clearOverrides` and `createScope()` throw `NEO_CONTAINER_BUSY` while the container initializes, cancels, reconfigures or destroys. Await each call.
- While `destroy()` waits for a slow disposer, `resolve` and `createScope()` already answer as destroyed.

## Cancelling an initialization <Badge type="tip" text="main only" />

`initialize({ signal })` takes the signal of an `AbortController`. A factory reads `context.signal` and stops when it aborts. The promise you wait on rejects at once with `signal.reason`, the same object, never a copy. The work behind it ends when the running factories have returned and the rollback has run.

<<< @/../examples/new-api/signal.ts#container

<<< @/../examples/new-api/signal.ts#cancel

A factory that ignores the signal cannot be interrupted: its value is closed when it returns. The container never picks a timeout: a deadline is a signal you build. [Types](/api/container#cancelling-an-initialization) lists every case.

## When initialization fails <Badge type="tip" text="main only" />

`initialize()` first rolls back: the owned instances built during the attempt are disposed in reverse order. It then rejects in one of two ways:

- With the factory's own error, when every `dispose` succeeded.
- With a new `Error` when a `dispose` threw: same message, a `cause` (the factory's error) and `cleanupErrors`.

The container is then failed. Another `initialize()` rejects with the same error, `resolve()` throws `NEO_CONTAINER_FAILED`, and `createScope()` throws `NEO_CONTAINER_FAILED` too, so a failed container gives no fresh scope. Nothing restarts by itself.

A failed container cannot be repaired. Build a new one, or take scopes from a root that never ran `initialize()` and drop the scope that failed. A container with no async factory does not roll back: it keeps what the attempt built until `destroy()`.

With `initialization: { concurrency: N }`, independent async services start together, and two failures reject with an `AggregateError`. See [Configuration](/api/configuration#starting-async-services-at-the-same-time).

## Who owns what <Badge type="tip" text="main only" />

| Origin | Owner | Closed by `destroy()` |
|--------|-------|-----------------------|
| Singleton built by this container, or returned by its factory | This container | Yes, if it has a `dispose` function or a `[Symbol.asyncDispose]` or `[Symbol.dispose]` method |
| Factory with `ownership: 'borrowed'`, `useValue`, a value given to `createScope({ values })` | Whoever created it | No |
| Service resolved from a parent | The parent | Never by the child |
| Transient instance | The caller | No: the container does not keep it |
| Mock installed with `override` | The test | No |

Only instances that were built are closed. Destroying a child does not destroy its parent. The rules of disposal are in [Types](/api/container#disposal) and [Configuration](/api/configuration#ownership).

## Async parents

If a parent, at any level, has async factories, the child needs `await child.initialize()` too, even when the child has no async work of its own. Without it, `child.resolve(...)` throws `NEO_NOT_INITIALIZED`. `child.destroy()` never destroys the parent, and a child that needs a destroyed parent throws `NEO_SCOPE_PARENT_DESTROYED`.
