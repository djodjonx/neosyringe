# Comparison

What each project's own documentation says, read on **2026-11-06**. "Not mentioned in the page read" means the page did not say it, not that the feature is missing. Typing, speed and size are not compared: they were not evaluated.

| Capability | NeoSyringe | tsyringe | Awilix | InversifyJS |
|------------|------------|----------|--------|-------------|
| Classes need decorators | No. Plain classes | Yes. The README asks for `experimentalDecorators` and `emitDecoratorMetadata` [1] | Not mentioned in the page read [2] | The page uses `@injectable` and `@inject` and asks to enable decorator options [3] |
| `reflect-metadata` or a `Reflect` polyfill | Not used | The README asks for a polyfill [1] | Not mentioned in the page read [2] | In the install step [3] |
| Child containers | `useContainer` parent, and `createScope()` | `createChildContainer()`: absent registrations resolve from the parent [1] | `createScope()` [2] | Not mentioned in the page read [3] |
| Lifetimes | `singleton` (default), `transient` | Transient (default), Singleton, ResolutionScoped, ContainerScoped [1] | `TRANSIENT` (default), `SCOPED`, `SINGLETON` [2] | Not mentioned in the page read [3] |
| Disposal | `destroy()` closes owned instances with a `dispose` function (see [container lifecycle](./container-states.md)) | `container.dispose()`; async disposal can be awaited [1] | `container.dispose()` and `.disposer()` [2] | Not mentioned in the page read [3] |
| Async resolution | `resolve()` stays synchronous. Async factories are awaited once in `initialize()` (see [async services](./async.md)) | Not documented in the README read [1] | Not mentioned in the page read [2] | Not mentioned in the page read [3] |
| Dependency graph checked at build time | Yes: the plugin, the [CLI](/tools/cli) and the IDE plugin | Not evaluated | Not evaluated | Not evaluated |

## Sources

1. tsyringe README, <https://github.com/microsoft/tsyringe>, accessed 2026-11-06.
2. Awilix README, <https://github.com/jeffijoe/awilix>, accessed 2026-11-06.
3. InversifyJS "Getting started", <https://inversify.io/docs/introduction/getting-started/>, accessed 2026-11-06. Only this page was read.

## What NeoSyringe asks in return

- A build step: `defineBuilderConfig(...)` throws if the plugin did not replace it.
- Strict contracts: factories declare their `dependencies`, and `destroy()` is final.
- Tokens are checked inside one TypeScript program. Crossing a compiled package boundary needs the explicit token manifest protocol, and an undeclared boundary is reported with `NEO_TOKEN_BOUNDARY_UNSUPPORTED`.
- No size or speed figure is promised. See [Profiles](./profiles.md) for the one published measurement.
