# Upgrading NeoSyringe

What changes in this release, and what you do.

Released versions: <ReleasedVersions />. Changelogs: [neosyringe](https://github.com/djodjonx/neosyringe/blob/main/packages/neosyringe/CHANGELOG.md), [core](https://github.com/djodjonx/neosyringe/blob/main/packages/core/CHANGELOG.md), [plugin](https://github.com/djodjonx/neosyringe/blob/main/packages/unplugin/CHANGELOG.md), [cli](https://github.com/djodjonx/neosyringe/blob/main/packages/cli/CHANGELOG.md), [lsp](https://github.com/djodjonx/neosyringe/blob/main/packages/lsp/CHANGELOG.md).

## Unreleased

```text
# A listed partial and the parent of useContainer are found by identity, not by variable name.
# A singleton that captures a disposable transient of a partial or a parent that an import renames
# fails the build, NEO_DISPOSABLE_TRANSIENT_CAPTURED. It built, and destroy() left it open.
# Another config of the same name is no longer judged in place of the listed one.
# Register the captured transient of a renamed partial or parent as a singleton, or construct it
# inside the singleton and close it from that service's own dispose.

# For a token a container does not register, the nearest level that ends up with it answers, whatever
# the depth of its partials. A singleton that captures a disposable transient a parent has by a nested
# partial fails the build, NEO_DISPOSABLE_TRANSIENT_CAPTURED. It built, and destroy() left it open.
# A program that such a registration makes safe was refused: it is now accepted.
# Register the captured transient of a nested partial of a parent as a singleton, or construct it
# inside the singleton and close it from that service's own dispose.
```

## 0.8 → 0.9

```sh
# On Node 22.12+, leave out the packages you do not use. One by one, npm stops with ERESOLVE.
npm install @djodjonx/neosyringe@latest @djodjonx/neosyringe-plugin@latest @djodjonx/neosyringe-cli@latest @djodjonx/neosyringe-lsp@latest
```

```text
# A provider imported under a name its module does not export fails the build:
# NEO_CONFIG_UNSUPPORTED, undeclared-name. So does a resolve, resolveAll, resolveMany, override or
# overrideMany argument that names nothing at run time: NEO_TOKEN_UNSUPPORTED, undeclared-name, or
# type-only-class for a class imported as a type only, or type-only-name for an interface or a type:
# write useInterface<T>() for it. They built, and the program threw.
# A name only the types lack (@ts-ignore, a stale .d.ts) is refused: add it to the .d.ts.
# Write the name the module exports, or import the class as a value.

# A singleton of a nested partial, one that another partial extends, that captures a disposable
# transient fails the build, NEO_DISPOSABLE_TRANSIENT_CAPTURED. So does a container or a listed
# partial whose singleton takes a nested one as optional. They built, and destroy() left it open.
# Register the captured transient of a nested partial as a singleton, or construct it inside the
# singleton and close it from that service's own dispose.

# A transient of a parent is judged on what that parent is given. A singleton that takes it fails the
# build, NEO_DISPOSABLE_TRANSIENT_CAPTURED, when the parent builds it on a disposable transient, even
# if the container replaces that token. So does one whose token a nested partial of the container, or
# a listed partial an import renames, replaces with a disposable transient or one built on it.
# They built, and destroy() left it open.
# Register the captured transient of the parent as a singleton, or construct it inside the singleton
# and close it from that service's own dispose.

# A registration that the container or a parent replaces is not judged: a listed disposable
# transient replaced by a singleton, or a captor replaced by a safe one, is accepted.
# A nested partial, a listed partial an import renames, or a partial of a parent, that replaces a
# listed registration by a disposable transient, or by one built on it, fails the build,
# NEO_DISPOSABLE_TRANSIENT_CAPTURED. It built, and destroy() left it open.
# Register the transient that replaces a registration as a singleton, or construct it inside the
# singleton and close it from that service's own dispose.
```

## 0.7 → 0.8

```sh
# On Node 22.12+, leave out the packages you do not use. One by one, npm stops with ERESOLVE.
npm install @djodjonx/neosyringe@latest @djodjonx/neosyringe-plugin@latest @djodjonx/neosyringe-cli@latest @djodjonx/neosyringe-lsp@latest
```

```text
# resolveAll and { all: T } of a token registered without multi: true fail the build:
# NEO_MULTI_REQUIRES_RESOLVE_ALL. They answered an empty list, or threw in a closed container.
# Add multi: true to the registration of the token. A closed container then lists { all: T } in roots.
# An alias and a scope input take no multi: read them with resolve.

# A token, a provider or a factory dependency that names a class imported as a type only fails the build:
# NEO_TOKEN_UNSUPPORTED, type-only-class. This covers import type and a barrel that says export type.
# Import the class as a value. When a module exports it as a type only, export it as a value there.

# A factory that calls resolve, resolveAll or resolveMany on a container imported from another file
# fails the build, as on a container of its own file: NEO_UNDECLARED_FACTORY_DEP, captured-container.
# Resolve through the factory context and list the token in dependencies. If another container
# registers it, make that container the parent (useContainer) on the builder, or on the builder that
# extends a partial.

# tsc and neosyringe-check build refuse a wrong scope value, and a resolve on a template
# that needs a scope. They built, and the program failed at run time.
# Give each scope input a value of its type, and resolve on the scope it returns.

# useProperty<T>(Class, 'name') that does not fit its class fails the build, in a registration or in
# scopeInputs: type-mismatch. The name is a constructor parameter, and T fits its type.
# Give the token the type of the parameter, or correct the name the error shows.

# The expects of a nested partial, one that another partial extends, is checked: a container that
# provides none of it fails the build, NEO_MISSING_PROVIDER, even when no service uses the token.
# Provide the token, or remove it from `expects`.
```

## 0.6 → 0.7

```sh
# On Node 22.12+, leave out the packages you do not use. One by one, npm stops with ERESOLVE.
npm install @djodjonx/neosyringe@latest @djodjonx/neosyringe-plugin@latest @djodjonx/neosyringe-cli@latest @djodjonx/neosyringe-lsp@latest
```

```text
# A class of a parent container that its module exports as a type only fails the build: NEO_TOKEN_UNSUPPORTED.
# Export the class from its module as a value, or register it in the parent under useInterface<T>().

# With webpack or Rspack, a wrong resolve call is an error of the compilation, not of the callback.
# A build script or a CI step that reads only the error of the callback: read stats.hasErrors() too.

# The check, the editor and tsc refuse, as the build does, a linked package read as built declarations
# with no tokens manifest. Export the TypeScript source of the package, publish a tokens manifest
# for its interfaces, or declare the token in the application over the type: a manifest lists no class.

# A refused registration of a partial fails the build of the container that extends it.
# Correct the registration in the partial.

# A class whose type arguments are all defaults is one token with useInterface<Class>(): registering both is
# NEO_DUPLICATE_PROVIDER. Keep one of the two registrations. A package that publishes such a token
# regenerates its tokens manifest.

# A provider or a factory is checked under a token held by a const or an object: type-mismatch.
# Give the token a provider or a factory that returns every member of its type, or register it under its own type.

# The class of a useInterface<T>() registration is refused, other-spelling, when the container does not read it
# or cannot name it. So is resolveAll of that class. Write useInterface<T>(), or list the class in a factory's
# dependencies. For useInterface<T>() of an old container's class you cannot import, export its class as a value
# or register it in this container.

# override and overrideMany read a class and its useInterface<T>() as one token. A mock that changed
# nothing before now reaches the services. Override a token that is not multi and not an alias, once per
# batch. A class the container cannot map is refused, other-spelling: write useInterface<T>(), or list the
# class in a factory's dependencies.
```

## 0.5 → 0.6

On Node 22.12+, upgrade every package at once. One by one, npm stops with `ERESOLVE`:

```sh
# Leave out the packages you do not use. npm keeps each one in its dependency list.
npm install @djodjonx/neosyringe@latest @djodjonx/neosyringe-plugin@latest @djodjonx/neosyringe-cli@latest @djodjonx/neosyringe-lsp@latest
```

The build refuses:

- A broken import a registration needs: `unresolved-import`. Fix the import, or `paths` in your tsconfig.
- A service that takes a `declareContainerTokens` entry which is an interface, a generic instance (`Repo<User>`) or a class you do not export: `NEO_TOKEN_UNSUPPORTED`. Export the class, or use [a `useFactory` provider](./migrate-from-other-di.md#_3-bridge-and-extend).

A hand-written adapter receives the class, not a text id.

```text
# A class provider of an abstract class token must have its shape, or the build fails with type-mismatch.
# Extend the class, or add the missing members to the provider.
```

Before `neosyringe-tsc-guard`:

```sh
# The guard also exits 1 while ts-patch has not patched TypeScript, even before tspc.
npx ts-patch install
```

## 0.4 → 0.5

Nothing to change in application code.

Upgrade runtime and plugin together: neosyringe 0.5.0 with plugin 0.8.0.

```text
# Plugin 0.8.0 changed NeoBuildError.analysisErrors: node and sourceFile are gone.
# Read origin, line and character instead.
```

## 0.3 → 0.4

| Before | After | What you do |
|--------|-------|-------------|
| A sync container has no `initialize`. | `initialize()` is on every container. | Await it before the first `resolve` when the graph has async work. |
| `destroy()` then `resolve` raised no error. | `destroy()` is final: `resolve`, `initialize` and `createScope` throw `NEO_CONTAINER_DESTROYED`. | Take scopes from a container you keep alive. Destroy the scope, not the root. |
| `override` replaced one token; cached services kept the old one. | Both return `Promise<void>` and reset every cache of the container. | Add `await`. Drop objects resolved before the call. |
| A factory without `dependencies` was accepted. | `dependencies` is required, even `[]`: `NEO_FACTORY_DEPENDENCIES_REQUIRED`. | List every token the factory resolves. `validation: 'compatible'` does not lift this in the plugin. |
| A factory received the whole container. | It receives a `FactoryContext`: `resolve`, `resolveAll`, `resolveMany` and `signal` only. | Move `initialize`, `destroy`, `override` and `createScope` calls out of factories. |
| `{ ...ctx }` and `Object.keys(ctx)` saw `signal`. | `signal` is an accessor of the context prototype: a copy does not have it. | Read `ctx.signal`, or copy it by name. |
| A hand-built `CoreContainer`, `Container`, `AsyncContainer`, `ContainerTemplate`, `BoundContainer` or `FactoryContext`. | `resolveMany`, `[Symbol.asyncDispose]` and, on a `FactoryContext`, `signal` are required: `TS2741` otherwise. | Add them: `async [Symbol.asyncDispose]() { await this.destroy(); }`. |
| A resource with only `[Symbol.dispose]` was ignored. | `destroy()` closes it, and awaits a `dispose` that returns a promise. | Remove a manual close, or make it idempotent. |
| `destroy()` finished before it returned. | It is `async`: `override` meanwhile answers `NEO_CONTAINER_BUSY`. | Await `destroy()`. |
| Changing a parent was assumed to rewire the child. | A parent-owned service keeps the parent's dependencies. | Register the consumer in the container whose dependency you changed. |
| `override` depended on a runtime check of `process`. | `testOverrides: true` is a build option, refused when `NODE_ENV=production`. | Set it in the test build. |
| A `useValue` expression could be moved by generation. | It is evaluated once, then shared by reference. | Use a factory for a deferred or per-scope value. |
| The whole API was available implicitly. | `runtime: { profile: 'minimal' }` is opt-in and narrows the type. | Keep `full` if you use events or overrides. |
| Packages that share tokens used the ids of the previous scheme. | Token descriptors are versioned. | Rebuild every package that shares tokens together. |
| A singleton could capture a disposable transient, with or without a symbol disposer. | A strict build fails with `NEO_DISPOSABLE_TRANSIENT_CAPTURED`. | Register it as a singleton, or close it from the singleton's `dispose`. |

[All breaking changes](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/breaking-changes.md).

## Example

Both build one graph. They give the same values.

### Shared

<<< @/../examples/new-api/migration-before.ts#services

<<< @/../examples/new-api/migration-before.ts#code-of

### Before

<<< @/../examples/new-api/migration-before.ts#container

<<< @/../examples/new-api/migration-before.ts#run

### After

<<< @/../examples/new-api/migration-after.ts#container

<<< @/../examples/new-api/migration-after.ts#run

By default the old file is refused:

```
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'Report' requires a dependencies list.
```

Add `dependencies` first: the old shape accepts it.

## Steps

1. Run a consumer on the previous version.
2. Install the new version and apply the table.
3. Build, run, and compare with step 1.

With `scopeInputs`, a `CoreContainer` or `Container` variable no longer accepts a `ContainerTemplate` or `BoundContainer`. Type it as one of them, or `Pick<CoreContainer, 'resolve'>`.

To roll back, keep the previous archives and the lockfile, and restore one consistent set of packages.
