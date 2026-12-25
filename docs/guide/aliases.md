# Aliases

An alias gives a second token to a service that is already registered. `{ token, useExisting }` builds nothing, caches nothing and owns nothing.

<<< @/../examples/new-api/alias.ts#services

<<< @/../examples/new-api/alias.ts#container

<<< @/../examples/new-api/alias.ts#reads

Every token answers the one singleton of the target. Registering the same class under two tokens is not an alias: each registration has its own singleton.

## What an alias keeps

- **The lifecycle.** An alias of a singleton answers the one object. An alias of a transient answers a new object at every read.
- **The owner.** The container disposes the target once, however it was read. An alias has no slot in the disposal order.
- **The chain.** An alias of an alias is one read, to any length.
- **The parent.** `useExisting` may name a token the `useContainer` parent exports.
- **The async target.** The alias works after `initialize()`. Before it, it throws what the target throws.
- **The type.** The value of the target must be assignable to the value of the alias token. A subtype is accepted.
- **`scoped: true`** is allowed. It replaces the registration of a parent, as for any shape.

## Events and closed mode

`resolve(alias)` fires one `resolve` event, with the alias token and never the target. The minimal profile has no event.

`roots: [alias]` publishes the alias and keeps its target private. An alias of a private root of a closed parent is `NEO_MISSING_PROVIDER`. An alias cannot be listed in `eager`: list its target.

## Overrides

An override targets the target, and every alias of it sees the mock. An override of the alias itself is refused with `NEO_OVERRIDE_ALIAS_UNSUPPORTED`. The example is in [Testing](./testing.md#override-an-alias).

## What the build refuses

The registrations an alias cannot carry, and the code of each, are in [Types](/api/types#what-the-build-refuses-in-an-alias). The cost of a read through an alias is in [the alias benchmark](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/topic-20-alias.md).
