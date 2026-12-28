# Multi registration

Register several providers for one token with `multi: true`, then read them all with `resolveAll`.

<<< @/../examples/new-api/multi.ts#services

<<< @/../examples/new-api/multi.ts#container

<<< @/../examples/new-api/multi.ts#resolve-all

Use it for plugins, middleware chains and event handlers: any open-ended list of contributors to one interface.

## Rules

- `resolveAll` answers the contributions in registration order.
- `resolve(token)` on a multi token is `NEO_MULTI_REQUIRES_RESOLVE_ALL`, at build time when the build can see the call.
- A required constructor parameter of a multi token is `NEO_MULTI_REQUIRES_RESOLVE_ALL` too, at the `token` property of the class that takes it: the class would receive `undefined`. Register the token once without `multi: true`, or read the contributions with `resolveAll`. An optional parameter (`p?: T`) is not refused and stays `undefined`. A factory lists a multi token in `dependencies` as `{ all: token }`.
- A token registered with `multi: true` cannot also be registered without it. The build reports the mix, and the fix is to use `multi: true` on every registration of the token.
- `resolveAll(token)` and `{ all: token }` of a token registered without `multi: true` fail the build with `NEO_MULTI_REQUIRES_RESOLVE_ALL`. Add `multi: true` to its registration. An alias and a scope input take no `multi`: read them with `resolve`.
- A factory reads a multi token with `{ all: token }` in its `dependencies`. See [Factories](./factories.md).
- A closed container publishes a multi token as a root with `{ all: token }`. See [Profiles and closed mode](./profiles.md#roots).
- A multi token has no override: `NEO_OVERRIDE_MULTI_UNSUPPORTED`. See [Testing](./testing.md).
- An alias cannot target a multi token. See [Aliases](./aliases.md).
