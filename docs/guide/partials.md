# Splitting the config

A partial holds registrations you reuse in several containers.

## Extend a partial

`definePartialConfig` takes the same `injections` as a container. A container lists partials in `extends` and gets their registrations.

<<< @/../examples/new-api/partials.ts#extends

`OrderService` asks for an `ILogger` and the partial provides it, so `place()` returns `console: order placed`. Declare each partial in a const, and list the const: a `definePartialConfig` call written inside `extends` fails with `NEO_CONFIG_UNSUPPORTED`.

## Declare what the host provides

A partial often depends on tokens that live in a shared kernel or a parent container. List them in `expects`. The build then accepts those tokens as external when it checks the partial.

<<< @/../examples/new-api/partials.ts#expects

`Login` needs an `ICache`, and `userPartial` expects it. `appContainer` takes the kernel as its parent with `useContainer`, so `attempt()` returns `cache hit`.

- The partial is valid on its own: `expects` tells the build those tokens are external.
- The container that extends the partial must provide every token in `expects`. A missing token is an error on that container.

See [Parent Container](./parent-container.md) for `useContainer` and [Multiple Containers](./multi-containers.md) for several containers in one project.
