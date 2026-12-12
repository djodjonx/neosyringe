# Profiles and closed mode

A container has a profile, `full` or `minimal`, and a mode, open or closed. The profile says which methods exist. The mode says what the build keeps.

## The two profiles <Badge type="tip" text="main only" />

<<< @/../examples/new-api/profiles.ts#profiles

| Profile | Type | Methods |
|---------|------|---------|
| `full` (default) | `Container` | `resolve`, `resolveAll`, `resolveMany`, `initialize`, `destroy`, `createScope`, `override`, `overrideMany`, `clearOverrides`, `on` |
| `minimal` (opt-in) | `CoreContainer` | `resolve`, `resolveAll`, `resolveMany`, `initialize`, `destroy`, `createScope` |

- Minimal drops the test overrides and the `resolve` event. It keeps resource handling: `initialize`, `destroy` and the isolation of scopes.
- `override`, `overrideMany` and `on` are **absent from the minimal type**: they do not compile, and at run time they are `undefined`.
- Pick `full` when you need events or overrides. The overrides work only in a build with `testOverrides: true`: see [Testing](./testing.md).
- With `scopeInputs`, each scope is a `BoundContainer` of the same profile. See [Types](/api/types#containertemplate-and-boundcontainer).
- `runtime: { profile: 'minimal' }` must be a literal the build can read. Anything else is `NEO_CONFIG_UNSUPPORTED`.
- The `observation` option gives both profiles `observe()` and `stateSnapshot()` and nothing more. See [Observability](./observability.md).

## Open and closed

| Mode | Declared with | What the generated container keeps |
|------|---------------|-------------------------------------|
| Open (default) | nothing, or `optimization: { mode: 'open' }` | **Every registration.** |
| Closed | `optimization: { mode: 'closed', roots, eager? }` | Each root, each `eager` service, and everything those need. |

An open container keeps every registration. Nothing is removed because no caller resolves it. A registration disappears only when you declare a closed container and name its roots.

Move to the new version first, still open, and check that results are the same. See [Migrating to strict contracts](./migration.md). Only then change `mode`.

## A closed container

<<< @/../examples/new-api/closed.ts#container

| Token | Part | Result |
|-------|------|--------|
| `pipeline` | root | The only token callers may `resolve()`. |
| `middleware` | multi contribution | Both contributions stay: `pipeline` reads them with `context.resolveAll`. |
| `worker` | `eager` | Started once by `initialize()`. Not public. |
| `report` | unreachable | Absent from the generated container. |
| `banner` | unreachable, with an effect | The `useValue` expression still runs once. |

### Roots

`roots` lists what the outside may ask for: a token, or `{ all: token }` for a multi token.

- `resolve(token)` accepts simple roots only, and `resolveAll(token)` accepts `{ all: token }` roots only.
- A call the build can see outside the roots is `NEO_ROOT_NOT_EXPORTED` at build time. A call it cannot see throws the same code at run time.
- A dependency a root needs stays in the container, not public. Factories reach it through `dependencies`.
- `override()` of a token that is not a root is accepted in a closed container, and so is `override()` of a pruned token. This is unlike the plan for the next major, which asked for a refusal.

### Eager services and effects

`eager` keeps a service and starts it even if no root needs it. An async singleton that is neither reachable nor `eager` is not started in closed mode: if a service used to start only because it was registered, list it in `eager`.

A `useValue` expression runs once, where the configuration is evaluated. Pruning the provider does not remove that. Put a value that must differ per scope in a factory.

### Parent boundaries

<<< @/../examples/new-api/closed-parent.ts#containers

- A closed child reaches its parent through the tokens its factories declare in `dependencies`.
- An open parent stays whole: `ParentOnly` is still in the bundle. A closed parent must export, as roots, the tokens its children use.

## What closed mode requires

- `validation: 'strict'`, or `NEO_CLOSED_REQUIRES_STRICT`.
- `dependencies` on every factory, or `NEO_FACTORY_DEPENDENCIES_REQUIRED`.
- `mode` written as the literal `'open'` or `'closed'`. `mode: 'open'` with `roots` or `eager` is `NEO_CONFIG_UNSUPPORTED`.
- Validation still covers pruned registrations: a duplicate, a cycle or a missing provider is reported.

## See why something was kept

```bash
npx neosyringe-check --explain UserService
npx neosyringe-check --retention-report retention.json
```

Both flags are in the [CLI guide](./cli.md). No size or speed gain is promised: the one measurement is in [the benchmarks](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/chunk-split-size.md).
