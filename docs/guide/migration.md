# Migrating to the Strict Contracts

How to move a consumer from the previous behaviour to the current one. This page is about NeoSyringe's own changes. To move a tsyringe or InversifyJS app to NeoSyringe, see [Legacy Migration](./legacy-migration.md).

::: warning Which version?
These changes are for the next breaking release. The destruction rule and the factory rule are not patch-level changes. No version number is fixed here.
:::

## What changed, and what to do

| Before (historical npm, `pnpm migration:historical`) | Now | What you do |
|--------|-----|-------------|
| A sync container has no initialize method. An async container throws the LegacyAsync message quoted under the protocol, from initialize and from a resolve. No client was created, because initialize() threw | `initialize()` is on every container (`CoreContainer`, `packages/neosyringe/src/types.ts:163`) | Await it before the first `resolve` when the graph has async work. Calling it on a sync container is harmless. |
| Calling destroy and then resolve raised no error. The probed close count was 1, and that 1 is the FakeDatabase mock from the direct-read probe (`scripts/ci/historical-migration.mjs:94`). The plain BEFORE consumer printed `disposed 0` (`scripts/ci/historical-migration.mjs:532`). The real Database leaks on override | `destroy()` is final. Afterwards `resolve`, `initialize` and `createScope` throw `NEO_CONTAINER_DESTROYED` | Take scopes from a container you keep alive, and destroy the scope instead of the root. |
| Historical override replaced only the overridden token; the already cached Report kept the real Database; the direct resolve printed fake (`scripts/ci/historical-migration.mjs:533`) | Both return `Promise<void>` and reset all caches of that container | Add `await`. Drop objects resolved before the call. |
| Opaque factories (no `dependencies`). Not run on the historical archive | `dependencies` is required, even `[]`. The build says `NEO_FACTORY_DEPENDENCIES_REQUIRED` | List every token the factory resolves. |
| A factory received the whole container. Not run on the historical archive | It receives a `FactoryContext`: `resolve`, `resolveAll`, `resolveMany` and `signal` only (`packages/neosyringe/src/types.ts:297-314`). This row names no error code | Move `initialize`, `destroy`, `override` and `createScope` calls out of factories. |
| A hand-built object typed `CoreContainer`, `Container` or `FactoryContext`, for example a test double. Not run on the historical archive (MG-06) | `resolveMany` is a required member of `CoreContainer` (`packages/neosyringe/src/types.ts:154`) and of `FactoryContext` (`packages/neosyringe/src/types.ts:313`). Without it the object no longer typechecks | Add a `resolveMany` method to the object. |
| A hand-built object typed `FactoryContext`, for example a test double that calls a factory by hand. The consumer fixture that checks it is `tests/consumer-types/negative/signal.ts` (MG-10) | `signal` is a required member (`packages/neosyringe/src/types.ts:305`). Without it the object no longer typechecks (`TS2741`). Nothing changes at run time for a factory the container calls | Add `signal: new AbortController().signal` to the object, or a signal built with `AbortController` that you abort when the test needs a cancelled factory. |
| Code that copies or lists the context a factory receives, for example `{ ...ctx }` or `Object.keys(ctx)`. Not run on the historical archive (MG-11) | `signal` is an accessor of the prototype of the context, not an own property (`packages/core/src/generator/factoryLeaseEmitter.ts:104-112`), so a copy and `Object.keys` do not have it, and `Object.keys` lists one extra own member, `__neoRead`, which returns only the signal. `ctx.signal` and `const { signal } = ctx` are unchanged. The TypeScript type is unchanged (`packages/neosyringe/src/types.ts:305`) | Read `ctx.signal` where you need it, or copy it by name: `{ signal: ctx.signal }`. |
| A hand-built object typed `CoreContainer`, `Container`, `AsyncContainer`, `ContainerTemplate` or `BoundContainer`, for example a test double or an adapter, that has `destroy()` and no `[Symbol.asyncDispose]`. Not run on the historical archive (MG-07) | When the lib declares the symbol (`ESNext` or `ESNext.Disposable`), `[Symbol.asyncDispose]` is a required member of these five types (`packages/neosyringe/src/types.ts:21`, `:119`, `:389`). Without it the object no longer typechecks: `TS2741: Property '[SymbolConstructor.asyncDispose]' is missing` (`tests/consumer-types/negative-disposable/consumer.ts:34` to `:37`). A lib that does not declare the symbol sees no change | Add `async [Symbol.asyncDispose]() { await this.destroy(); }` to the object (`tests/consumer-types/positive-disposable/consumer.ts:61` to `:84`). |
| Assuming a change in a parent rewires the child, or the reverse. Not run on the historical archive | A parent-owned service keeps the parent's dependencies | Register the consumer in the container whose dependency you changed. |
| The historical plugin options do not mention testOverrides or validation. override depended on a runtime check of `process`. The run printed `override checks process.env.NODE_ENV: yes` (`scripts/ci/historical-migration.mjs:469`) | It is a build option: `testOverrides: true`, refused when `NODE_ENV=production`. The run printed `NEO_TEST_API_DISABLED: testOverrides cannot be enabled when NODE_ENV is production` (`packages/core/src/generator/DebugConfig.ts:35`) | Set the plugin option in the test build. |
| An expression in `useValue` could be moved by generation. Not run on the historical archive | It is evaluated once where the configuration is evaluated, then shared by reference | Check expressions with effects. Use a factory for a value that is deferred or that differs per scope. |
| The whole API was available implicitly. Not run on the historical archive | `runtime: { profile: 'minimal' }` is opt-in and narrows the type | Keep `full` if you use events or overrides. |
| Historical CLI 0.4.1 has no tokens-manifest flag. Both producers were `@acme/tokens` with entry src/tokens.ts. This run's historical producer key was `User_547bb74f`. It differs from the candidate key | Versioned descriptors. The candidate producer and the candidate consumer both printed `User_4c3940c5` and the consumer returned `{"value":"same","syncInitialize":"function"}` | Rebuild every package that shares tokens together. |
| A singleton could capture a disposable transient. Not run on the historical archive | A strict build fails with `NEO_DISPOSABLE_TRANSIENT_CAPTURED`. A singleton with `scoped: true` is included. A transient consumer is not | Register that service as a singleton, or construct it inside the singleton and close it from that service's `dispose`. |

The rows about `destroy`, `override`, factories, profiles and `useValue` are exercised by the executed example below and by [states and ownership](./states-and-ownership.md). The token-descriptor row was executed by `pnpm migration:historical` (local, exit 0). A candidate consumer of a historical producer that depends on `@djodjonx/neosyringe` and ships no manifest printed `NEO_TOKEN_BOUNDARY_UNSUPPORTED: manifest-absent @acme/tokens User` (`packages/core/src/analyzer/shared/tokensManifest.ts:330-334`). The same run's candidate producer and candidate consumer, with a manifest, shared `User_4c3940c5`. Both producers were `@acme/tokens` with entry src/tokens.ts (`scripts/ci/historical-migration.mjs:842`). `historical key differs from candidate key: yes`. `same key across the rebuild: no`.

A disposable transient captured by a singleton is a breaking change for strict builds (`packages/core/src/analyzer/validators/DisposableTransientCaptureValidator.ts:76`). A singleton with `scoped: true` is included. A transient consumer is not. The remediation is the row above. The plugin has no escape hatch: it builds with `new Analyzer(program).extractAll()` and no options (`packages/unplugin/src/session.ts:947`), and `validation` only reaches the usage check (`packages/unplugin/src/index.ts:50`). The target is the next major (`docs/guide/migration.md:6`), the ADR004 rule. `validation: 'compatible'` warns only if you call the core analyzer yourself (`packages/core/src/analyzer/validators/DisposableTransientCaptureValidator.ts:304`). The CLI stays strict (`packages/cli/src/index.ts:105`).

## Changes of the candidate stages

The rows above are the strict contracts of the base of the delivery (`ba192b4`), except four that come from the stages E and F and carry an id: the hand-built objects typed `CoreContainer`, `Container` or `FactoryContext` (MG-06, MG-07 and MG-10) and the copied or listed factory context (MG-11). The rows below are the other changes of the candidate stages A to G that existing code can meet. Each row has an id, `(MG-nn)`, that `docs/release/candidate-changelog.md` repeats on its breaking entry. A section of the guide marked <Badge type="tip" text="main only" /> describes an API that is on main and not in the npm versions. The row of the disposable transient captured by a singleton keeps no id: it is a strict contract of the base. The symbol-only case of it is MG-09 below.

| Before | Now | What you do |
|--------|-----|-------------|
| The CLI text report printed one line for each error, `<file>:<line>:<column>  [<type>]  <message>`. (MG-01) | One block for each error. Its first line is `<file>:<line>:<column> <severity> <code>` and the fix follows `Fix:` (`docs/guide/cli.md`). The JSON report keeps `schemaVersion` 1 and gains `hint`. | A script that read the old line reads the new first line, or reads `--json`. |
| The `configureServer` hook of the plugin was synchronous. (MG-02) | It is `async` and loads the devtools middleware when devtools are active (`packages/unplugin/src/index.ts:418`). Vite awaits it. | A setup that calls the hook by hand awaits it. Nothing changes for a bundler config. |
| `Token`, `Injection` and `PropertyToken` defaulted to `any`, and 1000 inline registrations raised TS2589 (`docs/benchmarks/topic-02-13.md`). (MG-03) | `InjectionsOk` is a mapped type over the tuple indices, `Constructor<T>` is `new (...args: never[]) => T`, and those three default to `unknown`. A widened array that holds a wrongly typed factory fails to compile with TS2769. | Type the array as a tuple, or fix the factory it names. Write the token type where you relied on the `any` default. |
| A value was disposed through `dispose` only, and an object that had only `[Symbol.dispose]` or `[Symbol.asyncDispose]` was ignored. (MG-04) | The generated code calls `dispose` when it is a function, else `[Symbol.asyncDispose]`, else `[Symbol.dispose]`, and calls one of them. A symbol member that is neither a function, `null` nor `undefined` gives `TypeError: disposal protocol must be callable` (`docs/guide/disposable.md:73`). See [Disposable Services](./disposable.md). | Make the symbol member a function, or remove it. A value that had only a symbol method is now disposed. |
| A synchronous factory could call `initialize()` while its container was initializing and join its own work. (MG-05) | The call gets `NEO_CONTAINER_BUSY`. See [states and ownership](./states-and-ownership.md). | Call `initialize()` from the code that owns the container, not from a synchronous factory. |
| A synchronous graph whose disposal slots are `dispose()` classes had a `destroy()` that finished before it returned, and `destroy()` did not wait for a promise that `dispose()` returned. (MG-08) | `destroy()` is `async`. It waits for the promises the disposers return and rejects if one rejects. The container is busy until that promise settles: `override()` and `clearOverrides()` called in that window get `NEO_CONTAINER_BUSY` instead of `NEO_CONTAINER_DESTROYED` (`packages/core/tests/generator/t21-disposal-runtime.test.ts:451`, `T21-W18`). See [Disposable Services](./disposable.md#migration). | `await container.destroy()` before the next call, and expect `NEO_CONTAINER_BUSY` from `override()` and `clearOverrides()` until it settles. |
| A transient that has only a `[Symbol.dispose]` or `[Symbol.asyncDispose]` method, captured by a singleton, was not seen as disposable. (MG-09) | A strict build refuses it with `NEO_DISPOSABLE_TRANSIENT_CAPTURED`, like a transient with `dispose()` (`packages/core/tests/analyzer/t21-symbol-disposers.test.ts:165`, `T21-P17`). | Register that service as a singleton, or construct it inside the singleton and close it from that service's `dispose`. |
| On the program the plugin rewrites (ts-patch `tsc`), the `override` and `overrideMany` of a full container took any factory, with or without `testOverrides`: the generated members were typed `unknown`, and only the editor checked the mock. The same program turned an interface or property token into a bare string, so a factory annotated with the public `FactoryContext` and calling `ctx.resolve(useInterface<X>())` failed with TS2345, and `override` and `overrideMany` took any factory for an interface token (`E16-P22`). (MG-12) | The generated members carry the signature of the public contract (`packages/neosyringe/src/types.ts:197`; `packages/core/src/generator/manyEmitter.ts:110` and `:119`), and the transformer writes an interface or property token as `"id" as string & { __brand: ...; __type: X }`. A factory whose return type does not match its token, class or interface, fails to compile (TS2322 on `override`, TS2345 on `overrideMany`; `packages/unplugin/tests/t23-inline-types.test.ts`, `E16-P19`, `E16-P20`, `E16-P22`). The generated `override`, `overrideMany` and `resolveMany`, on the container and on the context of a factory, no longer take a bare `string`: a call that passes a string literal as a token stops compiling there. `resolve` and `resolveAll` of generated factory contexts now require `Token<T>`. The generated container retains a non-generic raw string overload returning `unknown` (or `unknown[]`). An explicit incompatible generic such as `resolve<Date>(Logger)` is rejected after transformation as well as before it. `createScope` still takes the string ids of its inputs on the rewritten program. The emitted JavaScript is the same, and nothing changes at run time: a build without `testOverrides` still rejects with `NEO_TEST_API_DISABLED`. A binding whose type disagrees with the token now fails on `resolve` and `resolveAll` under tsc and ts-patch (TS2322; `packages/unplugin/tests/t23-inline-types.test.ts:735`), as it already did in the editor against the public `Container` type (`packages/neosyringe/src/types.ts:128` and `packages/neosyringe/src/types.ts:134`). A raw string id has an unknown result. | Fix the type of the mock, as the editor already asked. Pass the token (`useInterface<X>()`, a class, `useProperty`), not its string. On `resolve` and `resolveAll`, give the binding the type of the token. |
| A configuration the build could not read was skipped and the build stayed green. `lifecycle: 'transient' as const`, or a const binding of that string, was a singleton. A class written as a member of a namespace import was dropped. (MG-13) | The build fails with `NEO_CONFIG_UNSUPPORTED` at the argument, the list, the element or the value (`packages/core/src/analyzer/collectors/ConfigCollector.ts:321` and `:418`). A static `'transient'` is transient. `import * as t` then `t.Db` is registered (`packages/core/src/analyzer/parsers/InjectionParser.ts:159` and `:352`) | Write the object, the list and each registration inline. Share a list with `definePartialConfig` and list that partial in `extends`. |
| `neosyringe-check` exited 0 on a references-only root, on a project without a container (including a token producer running `--tokens-manifest`), and on a tsconfig that lists a missing file. (MG-14) | Those three runs exit 1. | Run `-p <path>` for each referenced project, pass `--allow-empty` when the project has no container, or fix the file list. |
| `neosyringe-check` and the editor stayed silent on `return defineBuilderConfig({...})`. The build already failed. (MG-15) | Both report `NEO_CONFIG_UNSUPPORTED` at the call (`packages/core/src/analyzer/snapshot.ts:187`). The build message is unchanged (`packages/core/src/analyzer/graphAdapter.ts:169`). | Assign the container to a const, then return the const. |
| A build, `neosyringe-check` or the editor on a TypeScript outside `~5.9.3` continued, or crashed while loading. (MG-16) | The build, the transformer and `neosyringe-check` stop with `NEO_TYPESCRIPT_UNSUPPORTED`, which names the supported range (`packages/core/src/typescriptSupport.ts:6`) and the version found (`packages/core/src/typescriptSupport.ts:108`, `packages/unplugin/src/index.ts:211`, `packages/unplugin/src/transformer.ts:63`, `packages/cli/src/index.ts:100`). The editor adds one diagnostic and keeps working (`packages/lsp/src/index.ts:32`). `neosyringe-check doctor` reports a `typescript` error without that code (`packages/cli/src/doctor.ts:205`). A pre-release warns once and the build and `neosyringe-check` continue (`packages/unplugin/src/index.ts:215`, `packages/cli/src/index.ts:110`). | Install a TypeScript inside the range: `npm install -D "typescript@~5.9.3"`. |
| A factory-built singleton, or a `multi` contribution built by a factory, was closed without waiting: `destroy()` disposed a service it depends on while its disposer was still running. (MG-17) | `destroy()`, `override()`, `overrideMany()` and `clearOverrides()` await that disposer before they dispose the services the value depends on (`packages/core/src/generator/LifecycleEmitter.ts:1488`). A factory-built value that depends on no disposable service is still closed without waiting. The dependencies of such a value close after the disposers that do not wait, and two waiting values are awaited one after the other even when they are unrelated, so `destroy()` lasts the sum along that chain (`packages/core/src/generator/LifecycleEmitter.ts:1298`, `packages/core/src/generator/LifecycleEmitter.ts:1410`). | Await `destroy()`. A dependency of a factory-built resource stays open until that resource has finished closing. |
| A synchronous container whose eager service threw: `initialize()` threw at once, the next `initialize()` resolved, `resolve()` and `createScope()` worked, and `initialize()` after `destroy()` resolved. (MG-18) | `initialize()` returns a promise that rejects with that error, and every later `initialize()` rejects with the same object. `resolve()` and `createScope()` throw `NEO_CONTAINER_FAILED`. `initialize()` after `destroy()` rejects with `NEO_CONTAINER_DESTROYED`. The services built before the throw stay until `destroy()` (`packages/core/src/generator/LifecycleEmitter.ts:1036`). | Await `initialize()` and handle its rejection. After a failure, call `destroy()` and build a new container. |
| A direct import of a marker through a module the tsconfig cannot resolve, a container in a `.js`, `.jsx`, `.mjs` or `.cjs` file seen by the bundler plugin, or two containers in one `const`, left the call in the bundle and the build stayed green. (MG-19) | On the bundler path, a direct imported name fails the build. An unresolved specifier fails with `NEO_CONFIG_UNSUPPORTED: cannot resolve '<specifier>' imported at <file>:<line>:<col> with <tsconfig path>; <marker>() would be left untransformed. Declare the alias in that tsconfig "paths", or pass the plugin option project.` (`packages/unplugin/src/session.ts:1138`). A renamed import or a namespace import does not fail there: the file is returned unchanged when the pre-filter cannot follow the name (`packages/unplugin/src/session.ts:899`, `packages/unplugin/src/markerUtils.ts:198`, `packages/unplugin/src/markerUtils.ts:259`). The bundler plugin refuses a JavaScript container with `[NeoSyringe] <ext> is not supported. Supported extensions: .ts, .tsx.` (`packages/unplugin/src/index.ts:230`). Under ts-patch, a `.js` file with `allowJs` is transformed, not refused. Two containers in one statement fail with `defineBuilderConfig() calls must each have their own variable statement.` (`packages/core/src/analyzer/graphAdapter.ts:180`). | Declare the alias in the tsconfig the plugin reads. Keep a container the bundler plugin sees in `.ts` or `.tsx`. Give each container its own statement. |
| A build started outside the package folder found the tsconfig of the working directory, and a relative `project` was resolved from that directory. (MG-20) | The plugin searches for the tsconfig, and resolves a relative `project`, from the bundler root: Vite `root`, webpack and Rspack `context`, esbuild `absWorkingDir` (`packages/unplugin/src/index.ts:397`, `packages/unplugin/src/index.ts:384`, `packages/unplugin/src/index.ts:387`, `packages/unplugin/src/index.ts:391`). Rollup still uses the working directory (`packages/unplugin/src/index.ts:120`). | Write `project` relative to that root. A Rollup build still depends on the directory the command was started in. |
| A tsconfig that lists no files and only references other projects warned once, and the build continued. (MG-21) | The plugin build fails with `NEO_PROJECT_REFERENCES_UNSUPPORTED` (`packages/unplugin/src/session.ts:1160`). The message names the referenced projects and, when one lists the file, the `project` option to set (`packages/core/src/resolveProjectConfig.ts:71`). A tsconfig that lists its own files and also references still warns once (`packages/unplugin/src/session.ts:1171`). | Set the plugin option `project` to the referenced tsconfig that lists the container file. |
| A failing build under ts-patch printed a JavaScript stack trace from the transformer, for the first failing file, plus the resolve-usage errors. (MG-22) | The same build prints one compiler diagnostic line per error, `file(line,col): error TSnnnn: [NeoSyringe] ...`, and no stack trace (`packages/unplugin/src/transformer.ts:140`, `packages/core/src/analyzer/tsDiagnostic.ts:64`). The process still exits non-zero and writes no JavaScript (`packages/unplugin/src/transformer.ts:262`). Every error of the program is listed (`packages/unplugin/src/transformer.ts:152`). A tsconfig that cannot be read still throws, including a references-only project (`packages/unplugin/src/transformer.ts:90`, `packages/unplugin/src/transformer.ts:139`). The editor import of `toTsDiagnostic` moved to core (`packages/lsp/src/diagnostic.ts:1`). Nothing changes for users of the lsp package. | Read the compiler's error list. A script that matched the stack text must match the diagnostic line. |
| `neosyringe-check` ignored an unknown argument, a positional argument and a `--name=value` form, and analysed the default tsconfig. `-p`, `--project`, `--tokens-manifest` or `--contract-version` without a value was dropped. `--graph` took the next token unless it started with `--`, so `--graph -p tsconfig.json` wrote a file named `-p`. (MG-23) | Those command lines exit 2 before analysis (`packages/cli/src/report.ts:194`, `packages/cli/src/index.ts:128`). The message names the argument. `--graph -p tsconfig.json` writes `neosyringe-graph.html` (`packages/cli/src/report.ts:94`, `packages/cli/src/graphExport.ts:30`). | Write `--project <path>`, not `--project=<path>`. Give `-p`, `--tokens-manifest` and `--contract-version` a value. Put a graph path after `--graph` only when it does not start with `-`. |
| `neosyringe-check --mermaid` exited 0 on an invalid graph, `--json --mermaid` exited 0, and the stdout of `--mermaid` and `--explain` included the progress lines. (MG-24) | `--mermaid` prints the diagram on stdout and exits 1 when the graph has errors (`packages/cli/src/index.ts:286`, `packages/cli/src/index.ts:300`). `--json --mermaid` exits 2 (`packages/cli/src/report.ts:150`). Progress lines for `--mermaid` and `--explain` go to stderr (`packages/cli/src/index.ts:147`). | Read the diagram from stdout. Read progress and the error report from stderr. Do not pass `--json` with `--mermaid`. |
| `Analyzer.extract()` and `extractForFile()` threw `NeoTokenError` for `NEO_TOKEN_UNSUPPORTED` and `NEO_TOKEN_COLLISION`, and `neosyringe-check --json` put that failure in `fatal` with an empty `errors` list. (MG-25) | Both methods return a diagnostic at the registration for either code on an injection token, and for `NEO_TOKEN_UNSUPPORTED` on a required constructor parameter (`packages/core/src/analyzer/collectors/ConfigCollector.ts:576`, `packages/core/src/analyzer/shared/registrationGraph.ts:282`). `NEO_TOKEN_COLLISION` on a constructor parameter still throws: `fatal` in the CLI, one `analysis failed` diagnostic in the editor (`packages/core/src/analyzer/shared/registrationGraph.ts:290`). `--json` lists those errors and has no `fatal`. The exit code stays 1. The editor shows them. A failure that still throws is one diagnostic `[NeoSyringe] analysis failed: <message>` (`packages/lsp/src/index.ts:148`). A positioned unexpected error is `<file>:<line>:<column> <message>` in the text and in `fatal` (`packages/cli/src/index.ts:322`). | Read `errors`. A script that matched `fatal` for these two codes reads `errors`. |
| A build that registered a type from one version of a package and injected the same-named type from another version succeeded. Both uses shared one token id. (MG-26) | The build fails with `NEO_TOKEN_BOUNDARY_UNSUPPORTED: package-version`. The message names the package, the type and both version numbers (`packages/core/src/analyzer/shared/tokensManifest.ts:264`). Two copies of the same version still share one id (`packages/core/src/analyzer/shared/tokensManifest.ts:263`). A copy whose `package.json` has no `version` is accepted. A type used from one copy only keeps its id: the version is not part of the descriptor (`packages/core/src/analyzer/shared/tokenDescriptor.ts:244`). | Install one version of the package, or declare an interface in the project and use that as the token (`packages/core/src/analyzer/shared/tokensManifest.ts:69`). |
| A registration of an abstract class as a token with no provider, or as the `provider` of a class or interface token, passed the bundler build and `neosyringe-check`. (MG-27) | The build and `neosyringe-check` fail at that registration with `Type mismatch: '<Class>' is abstract and cannot be instantiated. Add a concrete provider, or a factory.` (`packages/core/src/analyzer/validators/TypeValidator.ts:69`, `packages/core/src/analyzer/errors/ErrorFormatter.ts:85`). An abstract token with a concrete provider, a factory, or `useExisting` stays valid. | Add a concrete provider, or a factory. |
| `sourceFileName` of `/__neosyringe/data.json` was an absolute path. (MG-28) | It is relative to the Vite root, with forward slashes. The same applies to `diagnostics[].file`, `diagnostics[].containerFile`, and `sourcePath` of the `--graph` page (`packages/unplugin/src/devtools.ts:39`, `packages/cli/src/graphExport.ts:48`). | Resolve it against the Vite root or the working directory. |
| `@djodjonx/neosyringe-lsp` exported type `PluginInfo`. (MG-29) | The export is removed (`packages/lsp/src/index.ts:8`). | Declare the shape locally or use `ts.server.PluginCreateInfo`. |

## Before and after, executed

Both files below hold the four things the protocol below asks for: one singleton with a test override, one async factory, and one parent with its child. `tests/e2e/t20-migration.test.ts` runs both against the candidate and requires the same result. The historical archives do not. `pnpm migration:historical` printed the BEFORE cells for initialize, destroy, override, the plugin options and the token row. It did not run the opaque-factory, parent-rewiring, `useValue`, implicit-API or disposable-transient rows on the historical archive. Those Before cells are marked in the table.

- the singleton: the same values, two disposals of the real `Database` (once when the override resets the container, once at `destroy()`), a mock that is never disposed, and `NEO_CONTAINER_DESTROYED` after `destroy()`;
- the async factory: `NEO_NOT_INITIALIZED` before `initialize()`, the same endpoint after it, one disposal of the client at `destroy()`, and `NEO_CONTAINER_DESTROYED` afterwards;
- the parent and child: the child reads the parent's `Logger`, destroying the child closes nothing in the parent (0 disposals), and destroying the parent closes its `Logger` once.

### Before

<<< @/../examples/new-api/migration-before.ts#container

<<< @/../examples/new-api/migration-before.ts#run

### After

<<< @/../examples/new-api/migration-after.ts#container

<<< @/../examples/new-api/migration-after.ts#run

The changes: `dependencies: [Database]` on the factory, and `await` on `override` and `clearOverrides`.

### What the default build does with the "before" file

With the default plugin options the legacy factory is refused:

```
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'Report' requires a dependencies list.
```

Add the `dependencies` list first. That works with the old shape too, because the field is optional in the type (`packages/neosyringe/src/types.ts:553`), so it can ship before the upgrade.

### `validation: 'compatible'` does not rescue it in the plugin

The plugin option `validation` documents itself as driving only the usage check at the end of the build; the analyzer used to transform each file stays strict (`packages/unplugin/src/index.ts:50` to `:55`, and `packages/unplugin/src/session.ts:947`, where `new Analyzer(program)` gets no options). Running the plugin with `validation: 'compatible'` on the "before" file still fails with `NEO_FACTORY_DEPENDENCIES_REQUIRED`. `tests/e2e/t20-migration.test.ts` runs exactly that.

`validation: 'compatible'` is available when you call the analyzer yourself: `new Analyzer(program, { validation: 'compatible' })` from `@djodjonx/neosyringe-core/analyzer`. There the legacy factory becomes a warning (`NEO_FACTORY_DEPENDENCIES_REQUIRED: ... is opaque`), and the "before" file runs. The test uses that path for its "before" run. The `neosyringe-check` CLI has no option for it.

So there is no plugin-level transition mode on this revision. Declare the dependencies, then upgrade.

### What awaiting is for

If the old instance has an asynchronous `dispose`, a `resolve` placed right after an un-awaited `override` meets a container that is still reconfiguring:

```
NEO_CONTAINER_BUSY
```

`tests/e2e/t20-migration.test.ts` shows it (and that, after `await`, the resolve returns the mock and the old instance was closed once). With a synchronous `dispose`, as in the files above, the reconfiguration is already finished when `override` returns, so the missing `await` is silent. Add the `await` anyway: the type is a promise.

## Migration protocol

1. Write a small consumer on the previous version: one singleton, one async factory, one parent and child, one test override.
2. Install the new version.
3. Apply the table above: `dependencies`, `await`, `testOverrides`, scopes instead of `destroy()` as a reset.
4. Build, run the workflows, compare values and resources with step 1.
5. Only then, and as a separate change, consider [closed mode](./closed-mode.md).

::: warning What `pnpm migration:historical` printed
The command is opt-in (`package.json:14`). It installs the historical pins in a temp directory outside the repo and does not publish. One local run on 2026-11-07 exited 0. This page does not cite a CI run of the job.

Each build ran in a child process whose cwd was that project (`scripts/ci/historical-migration.mjs:851`). The block `builds read nothing under the repo` printed `under the repo: 0` for every build. The BEFORE behaviour numbers did not change when that build stopped using the monorepo tsconfig. The historical key did change: an earlier run quoted `User_2579db41`, which followed the temp directory. This run printed `User_547bb74f`.

BEFORE (historical npm) behaviour:

```
syncInitialize "undefined"
real "report from real"
mocked "report from real"
overriddenDirect "fake"
restored "report from real"
disposed 1
afterDestroy "no error"
asyncBeforeInit, asyncEndpoint and asyncAfterDestroy: [LegacyAsync] This container has async services — call `await container.initialize()` before the first resolve().
asyncClosed 0
sharedLogger true
childLine "parent handled"
parentClosedAfterChild 0
parentClosedAfterParent 1
testOverrides mentioned: no
validation mentioned: no
--tokens-manifest in dist/index.mjs: no
historical producer: User_547bb74f
plain consumer, no direct read: disposed 0
```

`disposed 1` counts the FakeDatabase mock. The direct-read probe (`scripts/ci/historical-migration.mjs:94`) resolves Database after override, and destroy closes that mock. The plain BEFORE consumer, without the probe, printed `disposed 0` (`scripts/ci/historical-migration.mjs:532`). The real Database leaks on override. `initializeError` was printed and then excluded from the comparison (`scripts/ci/historical-migration.mjs:526`), because the AFTER `run()` does not return that key (`examples/new-api/migration-after.ts:144`).

`run()` was rejected with that same LegacyAsync message, inside `initialize()`. No client was created.

AFTER (candidate tarballs) behaviour, with `testOverrides: true`: `mocked` `"report from fake"`, `disposed` 2, `afterDestroy` `NEO_CONTAINER_DESTROYED`, `asyncBeforeInit` `NEO_NOT_INITIALIZED`, `asyncEndpoint` `"/api"`, `asyncClosed` 1, `asyncAfterDestroy` `NEO_CONTAINER_DESTROYED`, `syncInitialize` `"function"`. The other keys stayed equal (`real`, `restored`, `sharedLogger`, `childLine`, `parentClosedAfterChild`, `parentClosedAfterParent`, `overriddenDirect` `"fake"`). The comparison printed `declared` for the eight differences and `equal` for the rest.

The candidate also printed `NEO_FACTORY_DEPENDENCIES_REQUIRED` for the legacy factory under strict validation and under `validation: 'compatible'`, `NEO_DISPOSABLE_TRANSIENT_CAPTURED` for a singleton that captures a disposable transient, and `{"during":"NEO_CONTAINER_BUSY","after":"fake","closed":1,"syncInitialize":"function"}` when `override` was not awaited. Script note, not an observation: the FactoryContext block is the constant string `no code asserted: the guide row does not name one, and this script does not invent one` (`scripts/ci/historical-migration.mjs:666`). Closed mode was not run: `not run here. Closed mode stays on tests/e2e/t20-migration.test.ts` (`tests/e2e/t20-migration.test.ts:106`).
:::

## A holder typed `CoreContainer` that receives a template or a scope

Only for a project that adds `scopeInputs`. A container without `scopeInputs` is typed as before, and its `createScope()` still returns `this` (`packages/neosyringe/src/types.ts:176`).

A builder with `scopeInputs` returns a `ContainerTemplate`, and its `createScope({ values })` returns a `BoundContainer` (`packages/neosyringe/src/types.ts:389` and `:381`). Neither is assignable to `CoreContainer` or `Container`: `createScope` takes values there, and the template has no `resolve`. A field, a parameter or a hand-written double typed `CoreContainer` or `Container` that you assign one of them to stops compiling.

| You hold | Type it |
|----------|---------|
| The builder that declares `scopeInputs` | `ContainerTemplate<I, P>`, or let `defineBuilderConfig` infer it |
| What `createScope({ values })` answered | `BoundContainer<I, P>`, with the same `I` and `P` |
| A parent for `useContainer` | A builder without `scopeInputs`. A template or a bound scope is refused as a parent |

`I` is the tuple of the input tokens, as `typeof` of the list. A function that only resolves can take `Pick<CoreContainer, 'resolve'>` and receive the scope.

## Open to closed is a second change

Do not combine it with the steps above. Declare the public roots and any service that must start (`eager`), then check the access you allowed and the bundle. `tests/e2e/t20-migration.test.ts` applies `optimization: { mode: 'closed', roots: [Report] }` to the `container` of the "after" file (the other containers stay open) and gets the same values and disposals. It also shows that resolving a non-root token from the same file fails the build with `NEO_ROOT_NOT_EXPORTED`.

A closed container requires `validation: 'strict'`. See [From Open to Closed](./closed-mode.md).

## Rolling back

Keep the previous archives and the lockfile. Roll back to a consistent set of packages. Mixing token schemes is not a safe rollback.
