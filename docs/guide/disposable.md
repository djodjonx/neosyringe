# Cleaning up

A service that holds a connection, a file handle or a subscription must release it. Give its class a `dispose()` method. The container calls it for you.

<<< @/../examples/new-api/disposal.ts#services

<<< @/../examples/new-api/disposal.ts#container

## `dispose`

`dispose()` may be synchronous, or it may return a promise. `await container.destroy()` calls it once on each instance the container built. A service nobody resolved has nothing to close.

A class that has only `[Symbol.dispose]()` or `[Symbol.asyncDispose]()` is closed the same way. When a class has several of these methods, `dispose()` runs alone. The rules are in [Standard protocols](/api/container#standard-protocols).

## `await using`

A scope is an `await using` resource. When the block ends, the scope is destroyed and the services it built are closed. The parent container stays open.

<<< @/../examples/new-api/disposal.ts#using

Resolving a `Repo` in that scope closes `repo, connection`: the repo first, then the connection. Your TypeScript `lib` must declare `ESNext.Disposable`. There is no synchronous `using`.

`await using` runs as it is from Node 24. For Node 22, your bundler must compile it down, for example esbuild with `target: 'node22'`.

## Dispose order

Services close in reverse dependency order. A service that needs another one closes before it. Here `Repo` needs `Connection`, so the repo closes first.

<<< @/../examples/new-api/disposal.ts#destroy

A second `destroy()` closes nothing more.

## What the container does not close

The container closes the singletons it built. It never closes:

- A transient. The caller owns it.
- A `useValue`, or a factory result marked `ownership: 'borrowed'`.
- A service that comes from a parent container.
- A mock installed with `override()`.

See [Disposal](/api/container#disposal) for the whole contract, and [Upgrading](./upgrading.md) if you upgrade.
