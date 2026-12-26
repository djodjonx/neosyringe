# Lifecycles

Every service has a lifecycle. It tells the container when to build an instance and when to reuse one.

<<< @/../examples/new-api/lifecycle.ts#container

| Lifecycle | Behavior | Default |
|-----------|----------|---------|
| `singleton` | One instance per container, built on the first `resolve()` | Yes |
| `transient` | A new instance on every `resolve()` | No |

## Singleton

Without a `lifecycle`, a service is a singleton. The container builds it once and hands out the same object every time.

<<< @/../examples/new-api/lifecycle.ts#resolve

Running this example shows that the singleton is shared (`logger shared: true`) and the transient is not (`context shared: false`).

Pick a singleton for a service that holds no state of one request or one user:

- Loggers, clients and connections.
- Configuration objects.
- Stateless services. This is most of them.

A singleton is the only lifecycle the container disposes. [Cleaning up](./disposable.md) says how.

## Transient

Set `lifecycle: 'transient'` for a new instance on every `resolve()`. A transient is never cached.

<<< @/../examples/new-api/factories.ts#request

<<< @/../examples/new-api/factories.ts#transient

Pick a transient for an object that must not be shared:

- An object that holds the state of one request, such as a request context.
- An object with its own identity, such as a unique id.
- A builder that the caller changes.

A transient costs a new object on every `resolve()`. Measure before you use one for something that is resolved in a hot loop.

## Mixing lifecycles

A transient can depend on singletons. Each new transient receives the same singleton.

The opposite needs care. A singleton is built once, so a transient it receives is built once too, and stays for the life of the singleton. A strict build refuses a disposable transient captured by a singleton. See [Cleaning up](./disposable.md).

## Going further

- A child container can give a service another lifecycle than its parent: [Scoped lifecycle with parent containers](./parent-container.md#scoped-lifecycle-with-parent-containers).
- Scopes, and who owns what a scope builds: [Container lifecycle](./container-states.md) and [Scopes](./scopes.md).
- Services that start asynchronously: [Async services](./async.md).
