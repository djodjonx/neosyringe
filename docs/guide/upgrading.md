# Upgrading NeoSyringe

What changes in your code in this release, and what you do. Coming from tsyringe or InversifyJS? See [Migrate from another DI library](./migrate-from-other-di.md).

This breaking release ships as neosyringe 0.4.0, core 4.0.0, plugin 0.7.0, CLI 0.5.0 and LSP 0.5.0. Changelogs: [neosyringe](https://github.com/djodjonx/neosyringe/blob/main/packages/neosyringe/CHANGELOG.md), [core](https://github.com/djodjonx/neosyringe/blob/main/packages/core/CHANGELOG.md), [plugin](https://github.com/djodjonx/neosyringe/blob/main/packages/unplugin/CHANGELOG.md), [cli](https://github.com/djodjonx/neosyringe/blob/main/packages/cli/CHANGELOG.md), [lsp](https://github.com/djodjonx/neosyringe/blob/main/packages/lsp/CHANGELOG.md).

## 0.3 → 0.4

| Before | After | What you do |
|--------|-------|-------------|
| A sync container has no `initialize`. | `initialize()` is on every container. | Await it before the first `resolve` when the graph has async work. |
| `destroy()` then `resolve` raised no error. | `destroy()` is final: `resolve`, `initialize` and `createScope` throw `NEO_CONTAINER_DESTROYED`. | Take scopes from a container you keep alive. Destroy the scope, not the root. |
| `override` replaced one token; cached services kept the old one. | Both return `Promise<void>` and reset every cache of the container. | Add `await`. Drop objects resolved before the call. |
| A factory without `dependencies` was accepted. | `dependencies` is required, even `[]`: the build says `NEO_FACTORY_DEPENDENCIES_REQUIRED`. | List every token the factory resolves. `validation: 'compatible'` does not lift this in the plugin. |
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
| `declareContainerTokens` asked for a text id. | It asks for the declared class; an interface is refused: `NEO_TOKEN_UNSUPPORTED`. | Match classes; `useFactory` for interfaces. |
| An unresolved `provider`, optional parameter or base could pass on tsconfig.json. | It fails: `unresolved-import`. | Fix the import. |

```text
# A class provider of an abstract class token must have its shape, or the build fails with type-mismatch.
# Extend the class, or add the missing members to the provider.
```

Core API callers:

```ts
// reservedNamesOf moves from core/generator to core/analyzer, next to collectTokenEntries.
import { collectTokenEntries, reservedNamesOf } from '@djodjonx/neosyringe-core/analyzer';

// writeTokensManifest takes the entries, not a program: collect first, then write.
const entries = collectTokenEntries(program, packageRoot, root);
writeTokensManifest({ entries, packageRoot, contractVersion });

// GetImport takes a ClassReference, not a ts.Symbol.
// GraphValidationError has origin, not node and sourceFile; a registration error has origin, not fileName.

// An AnalysisError is plain data: origin, line and character, no node and no sourceFile. NeoBuildError.analysisErrors holds them.
// before: error.sourceFile.fileName, error.node.getStart()
const { origin, line, character } = error; // origin.file, origin.start, origin.length; line and character are 0-based

// new Generator takes the graph and one GeneratorOptions object. Each option has a name; no flag is positional.
// before: new Generator(graph, false, outputDir, true)
const generator = new Generator(graph, { outputDir, debugHelpers: true });
```

With `neosyringe-tsc-guard`, patch first:

```sh
# After plugin 0.8.0, the guard also exits 1 while ts-patch has not patched TypeScript, even before tspc.
npx ts-patch install
```

See the [table of breaking changes](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/breaking-changes.md).

## Before and after

Both build one graph. They give the same values. The changes: `dependencies: [Database]`, and `await` on `override` and `clearOverrides`.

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

1. Run a small consumer on the previous version.
2. Install the new version and apply the table.
3. Build, run, and compare values and resources with step 1.
4. Later, consider [closed mode](./profiles.md#open-and-closed).

With `scopeInputs`, a holder typed `CoreContainer` or `Container` that receives a `ContainerTemplate` or a `BoundContainer` stops compiling. Type it as one of them, or `Pick<CoreContainer, 'resolve'>`.

To roll back, keep the previous archives and the lockfile, and restore one consistent set of packages.
