# Async services

Some services need `await` to start: a database pool, an HTTP client, remote configuration. NeoSyringe starts them once, at startup. After that, every `resolve()` is synchronous.

<<< @/../examples/new-api/async.ts#container

## The rule

1. Declare the factory. It may be `async`, and it lists its `dependencies`.
2. Call `await container.initialize()` once, before the first `resolve()`.
3. Resolve synchronously everywhere else.
4. Call `await container.destroy()` at shutdown.

<<< @/../examples/new-api/async.ts#use

## Resolving too early

A `resolve()` before `initialize()` has finished throws `NEO_NOT_INITIALIZED`. `run()` in the example makes that call on purpose, inside a `try`, and keeps the error.

Running the example shows the early error (`NEO_NOT_INITIALIZED`), the value after `initialize()`, one `dispose` call at `destroy()`, and `NEO_CONTAINER_DESTROYED` afterwards.

## What initialize does

- Every container has `initialize()`. A container with no async work returns at once, so you can call it everywhere without checking.
- It builds the async singletons in dependency order, and waits for each one before the services that need it. A factory that needs another async service lists it in `dependencies`. One at a time by default: [`initialization.concurrency`](/api/configuration#starting-async-services-at-the-same-time) lets independent ones start together.
- Two `initialize()` calls at the same time share the work. A factory does not run twice.
- A child of an async parent calls `await child.initialize()` too. It readies the parent as well.
- In an **open** container, `initialize()` starts every async singleton you registered. In a [closed](./profiles.md#open-and-closed) container it starts the ones the roots need, and those listed in `eager`.

## Going further

[Container lifecycle](./container-states.md) covers cancellation and failures, [Testing](./testing.md) covers overrides, and the [error reference](/api/errors#how-the-build-decides-a-factory-is-async) covers how the build decides a factory is async. [Cleaning up](./disposable.md) covers what `destroy()` closes.
