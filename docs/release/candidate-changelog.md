# Candidate changelog, stages A to H

This is the list of changes between the base of the delivery, `ba192b4`, and the candidate, grouped by the stage that made them. It is not a release note: no version number is chosen here and `CHANGELOG.md` files are written by release-please. Each entry names the commits it comes from, read with `git log ba192b4..HEAD`; the last entry names the change that adds this file, whose commit does not exist yet.

An entry marked **Breaking** changes what existing code gets. It carries a `[MG-nn]` id, and the migration guide has a row with the same id: `docs/guide/migration.md`. `tests/ci/changelog-migration.test.ts` checks both directions.

## Stage A: contract, baseline, lifecycle, identity (topics 00, 05, 06, 10)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-plugin`.

- The evidence registry and the unsafe-type check of the delivery, and a 24-cell contract matrix run on both emitters (`d786eff`, `c51ee89`, `5a45e4e`).
- A runtime benchmark that runs one process for each case, a performance budget, and an informative CI job (`df13afe`, `45ebd93`, `bb8d6a7`, `d9a5b24`, `501c503`, `1e73ffa`).
- The lifecycle and ownership contract is locked by a seeded corpus, and a singleton whose stored value is `undefined` is returned instead of raising `NeoServiceNotFoundError` (`c0cd409`, `26fa2cf`, `1934d9c`).
- **Breaking** [MG-05]: a sync factory that calls `initialize()` while its container is initializing gets `NEO_CONTAINER_BUSY` instead of joining its own work (`26fa2cf`).
- The internal names of a generated container come from a project-relative artifact identity, so one source gives the same generated code under two checkout roots (`90310a3`, `70672aa`).

## Stage B: types and deep graphs (topics 02, 13)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe`.

- **Breaking** [MG-03]: injections are checked with a mapped type, `Constructor<T>` is `new (...args: never[]) => T`, and the `any` defaults of `Token`, `Injection` and `PropertyToken` are now `unknown`. 1000 and 10000 inline registrations compile without TS2589 (`312316c`, `d73bdd4`, `da6641b`).
- Cycle search uses an explicit stack and lifecycle ordering a heap, so deep graphs no longer raise `RangeError` (`cbc19d1`, `1afe365`).

## Stage C: one analysis, typed emitted code, source maps (topics 03, 23)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-plugin`.

- One analysis snapshot for each Program, read by the CLI, the editor and the build, which report the same diagnostics (`5653da1`, `868461d`).
- Emitted fragments declare their helper needs, and generated names do not collide (`17d7d8c`, `c3f338b`).
- Source maps of copied factories follow their carried origins (`ca2dea7`, `4f9e3b9`).
- Emitted containers carry no `any` and no strict diagnostic, and their getters are typed (`c324540`, `7ab49b6`, `9e0ecc4`, `55be064`, `a5a2561`, `fa53bd9`, `61e09f3`).
- Source maps of a factory copied from another file survive a Rollup or Vite build: the plugin folds the extra sources into source 0 of its map, and `generateBundle` gives them a source of their own in the chunk map, the `.map` file and the inline comment (`db13220`).
- `declareContainerTokens` has no `any` in its signature, and the unsafe-type check reads every `packages/*/src` file and runs in the CI test job (`4ee7036`, `5f1ff21`).

## Stage D: generated code cost (topics 01, 09, 14)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-plugin`.

- Dynamic resolves go through one shared dispatch table, with linear dispatch up to 128 rows (`ab70d4e`, `a0ded22`, `d0edbb6`, `476bfc0`, `09c263a`, `84c096e`).
- Full and open containers build each class service inside one accessor and share their empty tables (`e4f15be`, `5cad746`, `229c8fd`, `89951ac`, `a3562b1`).
- Lifecycle helpers are emitted only when needed, the container file no longer imports itself, and the `es2021` floor is documented (`2a2fd0d`, `fff578a`, `d731b9f`, `ac5823a`, `058ffaa`).
- One factory policy for each declaration and one lease for each call (`f0d9420`, `8388af9`, `689ec8c`, `9f0d89c`).

## Stage E: new container operations and disposal (topics 16, 17, 18, 20, 21)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe`, `@djodjonx/neosyringe-plugin`, `@djodjonx/neosyringe-ui`, `@djodjonx/neosyringe-lsp`.

- `resolveMany` on containers, factory contexts and usage analysis (`f644ced`, `6baf3c1`, `46733cb`, `6739c58`).
- An atomic `overrideMany` on full containers with test overrides (`fafe2d7`, `7e207b8`, `d87eea6`, `0666635`).
- Typed scope inputs bound by `createScope({ values })` (`7c2e1e2`, `959b890`, `a34ed9c`, `205cbba`).
- Native `useExisting` aliases (`c9c5634`, `10663ef`, `c5aef60`, `f1756a1`, `e681a71`).
- **Breaking** [MG-04]: a disposed value is released through `dispose`, else `Symbol.asyncDispose`, else `Symbol.dispose`, and a symbol member that is neither a function, `null` nor `undefined` throws a `TypeError`. Scopes support `await using` (`3253155`, `4707309`, `350bb41`, `cd61e36`).
- **Breaking** [MG-06]: `resolveMany` is a required member of `CoreContainer` and of `FactoryContext`, so a hand-built object typed as one of them, a test double for example, stops compiling (`f644ced`, `6baf3c1`, `6739c58`).
- **Breaking** [MG-07]: `[Symbol.asyncDispose]` is a required member of `CoreContainer`, `Container`, `AsyncContainer`, `ContainerTemplate` and `BoundContainer` when the lib declares the symbol, so a hand-built object without it stops compiling with TS2741 (`4707309`, `cd61e36`).
- **Breaking** [MG-08]: the `destroy()` of a synchronous graph of `dispose()` classes is `async`, waits for a promise that `dispose()` returns, and a call of `override()` or `clearOverrides()` made while it settles gets `NEO_CONTAINER_BUSY` instead of `NEO_CONTAINER_DESTROYED` (`4707309`, `350bb41`, `cd61e36`).
- **Breaking** [MG-09]: a transient that has only a symbol disposer, captured by a singleton, is refused with `NEO_DISPOSABLE_TRANSIENT_CAPTURED` in a strict build (`3253155`, `4707309`).
- **Breaking** [MG-12]: on the program the plugin rewrites, `override`, `overrideMany` and `resolveMany` of a full container, and the context of a factory, check the factory against its token for a class, an interface and a property token, with or without `testOverrides`. A mock whose type does not match its token stops compiling (TS2322 on `override`, TS2345 on `overrideMany`), and a bare `string` is no longer accepted as a token by `override`, `overrideMany` and `resolveMany` (container and context). `resolve` and `resolveAll` of generated factory contexts require a typed token; only `createScope` retains its generated string input form. The transformer writes an interface or property token as `"id" as string & {...}`, so a factory annotated with the public `FactoryContext` compiles and the emitted JavaScript is unchanged. A build without `testOverrides` still refuses at run time. The public `resolve` and `resolveAll` of the generated container gain a first overload `resolve<T>(token: Token<T>): T`. A binding whose type disagrees with the token now fails under tsc and ts-patch (TS2322; `packages/unplugin/tests/t23-inline-types.test.ts:735`, `packages/unplugin/tests/t23-inline-types.test.ts:759` and `packages/unplugin/tests/t23-inline-types.test.ts:767`), as it already did in the editor against the public `Container` type (`packages/neosyringe/src/types.ts:128` and `packages/neosyringe/src/types.ts:134` are `Token<T>` only). A raw string id on a generated container returns `unknown` or `unknown[]`. An incompatible explicit generic is rejected on both `resolve` and `resolveAll`, including inside factory contexts. Existing inference fixes: `39ccf97`, `36a602c`, `f73a091`.
- **Breaking** [MG-13]: a configuration the build cannot read fails with `NEO_CONFIG_UNSUPPORTED` at that node, a static `'transient'` stays transient, and a class token written through a namespace import is registered (this change).
- **Breaking** [MG-14]: `neosyringe-check` exits 1 on a references-only root, on a project without a container (including a token producer running `--tokens-manifest`), and on a tsconfig that lists a missing file. Pass `-p <path>`, `--allow-empty`, or fix the file list (this change).
- **Breaking** [MG-15]: `neosyringe-check` and the editor report `NEO_CONFIG_UNSUPPORTED` for a `defineBuilderConfig` call that is neither assigned to a variable nor `export default`. The build message is unchanged (this change).
- **Breaking** [MG-16]: a TypeScript outside the supported range stops the build, the transformer and `neosyringe-check` with `NEO_TYPESCRIPT_UNSUPPORTED`. The editor adds one diagnostic and keeps working. `neosyringe-check doctor` reports the error. A pre-release warns once and the build and `neosyringe-check` continue (this change).
- **Breaking** [MG-17]: `destroy()`, `override()`, `overrideMany()` and `clearOverrides()` await the disposer of a factory-built singleton or `multi` contribution before they dispose the services it depends on. A factory-built value with no disposed dependency still closes without waiting (this change).
- **Breaking** [MG-18]: on a container with no asynchronous factory, a failing eager service makes `initialize()` reject instead of throw, and the container stays failed: `resolve()` and `createScope()` throw `NEO_CONTAINER_FAILED`. `initialize()` on a destroyed container rejects with `NEO_CONTAINER_DESTROYED` (this change).
- **Breaking** [MG-19]: a container call the plugin would leave untransformed fails the build. On the bundler path, a direct imported name the tsconfig cannot resolve fails with `NEO_CONFIG_UNSUPPORTED: cannot resolve '<specifier>' imported at <file>:<line>:<col> with <tsconfig path>; <marker>() would be left untransformed. Declare the alias in that tsconfig "paths", or pass the plugin option project.` (`packages/unplugin/src/session.ts:1138`). A renamed import or a namespace import stays silent there (`packages/unplugin/src/session.ts:899`, `packages/unplugin/src/markerUtils.ts:198`, `packages/unplugin/src/markerUtils.ts:259`). The bundler plugin refuses a `.js`, `.jsx`, `.mjs` or `.cjs` file that calls a marker with `[NeoSyringe] <ext> is not supported. Supported extensions: .ts, .tsx.` (`packages/unplugin/src/index.ts:230`). Under ts-patch, a `.js` file with `allowJs` is transformed, not refused. Two `defineBuilderConfig()` calls in one variable statement fail with `defineBuilderConfig() calls must each have their own variable statement.` (`packages/core/src/analyzer/graphAdapter.ts:180`) (this change).
- **Breaking** [MG-20]: the plugin searches for the tsconfig, and resolves a relative `project`, from the bundler root (Vite `root`, webpack and Rspack `context`, esbuild `absWorkingDir`). Rollup still uses the working directory (`packages/unplugin/src/index.ts:120`, `packages/unplugin/src/index.ts:397`) (this change).
- **Breaking** [MG-21]: a tsconfig that lists no files and references other projects fails the plugin build with `NEO_PROJECT_REFERENCES_UNSUPPORTED`. The message names those projects and, when one lists the file, the `project` option (`packages/unplugin/src/session.ts:1160`, `packages/core/src/resolveProjectConfig.ts:71`) (this change).
- **Breaking** [MG-22]: a failing ts-patch build prints compiler diagnostic lines in place of a stack trace. The exit status stays non-zero, no JavaScript is written, and every error of the program is listed (`packages/unplugin/src/transformer.ts:140`, `packages/unplugin/src/transformer.ts:262`, `packages/unplugin/src/transformer.ts:152`). A tsconfig that cannot be read still throws (`packages/unplugin/src/transformer.ts:90`, `packages/unplugin/src/transformer.ts:139`). The editor import of `toTsDiagnostic` moved to core (`packages/lsp/src/diagnostic.ts:1`, `packages/core/src/analyzer/tsDiagnostic.ts:46`). Nothing changes for users of the lsp package (this change).
- **Breaking** [MG-23]: `neosyringe-check` refuses an unknown argument, a positional argument, a `--name=value` form, and `-p`, `--project`, `--tokens-manifest` or `--contract-version` without a value, and exits 2 before any analysis (`packages/cli/src/report.ts:194`, `packages/cli/src/index.ts:128`). `--graph` no longer takes a value that starts with `-` (`packages/cli/src/report.ts:94`) (this change).
- **Breaking** [MG-24]: `neosyringe-check --mermaid` exits 1 on an invalid graph, `--json --mermaid` exits 2, and the stdout of `--mermaid` and `--explain` no longer holds the progress lines (`packages/cli/src/index.ts:147`, `packages/cli/src/index.ts:286`, `packages/cli/src/report.ts:150`) (this change).
- **Breaking** [MG-25]: `NEO_TOKEN_UNSUPPORTED` and `NEO_TOKEN_COLLISION` on an injection token, and `NEO_TOKEN_UNSUPPORTED` on a required constructor parameter, are diagnostics at the registration (`packages/core/src/analyzer/collectors/ConfigCollector.ts:576`, `packages/core/src/analyzer/shared/registrationGraph.ts:282`). `NEO_TOKEN_COLLISION` on a constructor parameter still stops the analysis (`packages/core/src/analyzer/shared/registrationGraph.ts:290`). `Analyzer.extract()` and `extractForFile()` return them instead of throwing, and `neosyringe-check --json` lists them in `errors` with no `fatal`. The exit code stays 1. A failure that still throws is one editor diagnostic `[NeoSyringe] analysis failed: <message>` (`packages/lsp/src/index.ts:148`). A positioned unexpected error is `<file>:<line>:<column> <message>` (`packages/cli/src/index.ts:322`) (this change).
- **Breaking** [MG-26]: a type declared by two installed versions of one package fails the build with `NEO_TOKEN_BOUNDARY_UNSUPPORTED: package-version`. The message names the package, the type and both versions (`packages/core/src/analyzer/shared/tokensManifest.ts:264`). Two copies of the same version still share one id (`packages/core/src/analyzer/shared/tokensManifest.ts:263`). A copy whose `package.json` has no `version` is accepted. A type used from one copy only keeps its id (`packages/core/src/analyzer/shared/tokenDescriptor.ts:244`) (this change).
- **Breaking** [MG-27]: a registration that would instantiate an abstract class fails the build and `neosyringe-check` at that registration. The message is `Type mismatch: '<Class>' is abstract and cannot be instantiated. Add a concrete provider, or a factory.` An abstract token with a concrete provider, a factory, or an alias stays valid (`packages/core/src/analyzer/validators/TypeValidator.ts:69`, `packages/core/src/analyzer/errors/ErrorFormatter.ts:85`) (this change).
- **Breaking** [MG-28]: `sourceFileName` of `/__neosyringe/data.json` is relative to the Vite root, with forward slashes. `diagnostics[].file`, `diagnostics[].containerFile`, and `sourcePath` of the `--graph` page are relative the same way (`packages/unplugin/src/devtools.ts:39`, `packages/cli/src/graphExport.ts:48`) (this change).
- **Breaking** [MG-29]: `@djodjonx/neosyringe-lsp` no longer exports the type `PluginInfo`. Declare the shape locally or use `ts.server.PluginCreateInfo` (`packages/lsp/src/index.ts:8`) (this change).
- **Breaking** [MG-30]: the package `@djodjonx/neosyringe-plugin` ships the bin `neosyringe-tsc-guard`, and the documented no-bundler build is `neosyringe-tsc-guard && tsc`. On a TypeScript outside the supported range, TypeScript 7 included, it exits 1 with `NEO_TYPESCRIPT_UNSUPPORTED` before `tsc` runs; a pre-release warns and continues. A bare `tsc` on TypeScript 7 still exits 0 and emits a program that throws at start (`packages/unplugin/src/tscGuard.ts:13-23`, `packages/unplugin/package.json:10-12`) (this change).
- **Breaking** [MG-31]: the six published packages declare `engines.node` `>=22` and Node 20, at end of life, leaves the CI matrix, which runs Node 22, 24 and 26. Coverage is uploaded from Node 22 (`packages/core/package.json:49`, `.github/workflows/ci.yml:15`, `.github/workflows/ci.yml:40`) (this change).
- **Breaking** [MG-32]: a factory the build does not flag async (not `async`, return type not `Promise` or `PromiseLike`) that returns a native `Promise` throws `NEO_FACTORY_RETURNED_PROMISE` instead of storing the promise as the service, and one that returns a thenable that is not a `Promise` is injected as that object instead of a `Promise`. A factory the build flags async is awaited as before. The observation settles only a factory the build flags async (`packages/core/src/generator/FactoryEmitter.ts`) (this change).
- **Breaking** [MG-33]: a `definePartialConfig(...)` call written directly in `extends` fails the build, `neosyringe-check`, the transformer and the editor with `NEO_CONFIG_UNSUPPORTED` at the call, instead of being skipped with its registrations lost. Declare the partial in a const and list that const in `extends` (`packages/core/src/analyzer/collectors/ConfigCollector.ts:822`) (this change).
- A CommonJS project that resolves modules with `node16` typechecks its imports of `@djodjonx/neosyringe`, `@djodjonx/neosyringe-plugin`, `@djodjonx/neosyringe-core` and `@djodjonx/neosyringe-ui`: each `require` condition names the `.d.cts` declaration and each `import` condition the `.d.mts` one (`packages/neosyringe/package.json:13-14`). `require('@djodjonx/neosyringe-plugin/transformer')` and `require('@djodjonx/neosyringe-lsp')` are typed as functions (this change).
- `destroy()`, `override()`, `overrideMany()` and `clearOverrides()` observe a promise a disposer returns as soon as it is collected: a disposer that rejects while another is still pending is reported in the `AggregateError` and no `unhandledRejection` is emitted (this change).
- `destroy()`, `override()`, `overrideMany()` and `clearOverrides()` dispose a service before every disposable service it reaches through services with no disposer or through a `multi` token, and the dependency of an asynchronously disposed service waits for its promise (this change).
- A child container no longer keeps a value it read from its parent alive: a parent transient resolved through a child is collected once the caller drops it (this change).
- An abort delivered after `initialize({ signal })` finished its work no longer changes what the promise settles with and is not counted in `cancellations` (this change).

## Stage F: initialization, cancellation, observation (topics 11, 12, 19, 22)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe`, `@djodjonx/neosyringe-plugin`.

- Bounded concurrent initialization with `initialization: { concurrency }` (`83171bf`, `c074cff`, `d5ee6b5`).
- Cooperative cancellation with `initialize({ signal })` (`ed11a84`, `2facfb8`, `a0a569e`, `397391c`).
- **Breaking** [MG-10]: `signal` is a required member of `FactoryContext`, so a hand-built object typed as one stops compiling with TS2741 (`ed11a84`, `2facfb8`, `397391c`).
- **Breaking** [MG-11]: the context a factory receives is built by one lease for each call and reads `signal` through an accessor of its prototype, so `{ ...ctx }` does not copy `signal` and `Object.keys(ctx)` lists one more own member (`8388af9`, `2facfb8`).
- The `observation` build option with scalar events and a state snapshot (`217565d`, `8cd814f`, `6f66a0f`).
- Integration composition is qualified, and disposal uses one shared slot member (`de8407e`, `8eb37ad`, `7ac2c63`, `53b4084`).
- Runtime regressions of `initialize`, resolve and the factory context are removed, and closed root sets are built once for each container class (`9325585`, `61ce841`, `ec10ff2`, `f7fbab4`, `b893e36`, `1e6e261`, `ae0c557`).

## Stage G: session, diagnostics, light entries (topics 04, 07, 15, 19, 22)

Packages with code changes: `@djodjonx/neosyringe-cli`, `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-lsp`, `@djodjonx/neosyringe`, `@djodjonx/neosyringe-ui`, `@djodjonx/neosyringe-plugin`.

- One incremental project session for each environment (`816be37`, `c5d147e`).
- **Breaking** [MG-01]: one converter gives each analysis error a stable code, a chain, a source position and a fix. The CLI text report is now one block for each error. A read-only `neosyringe-check doctor` and executed examples come with it (`a2c4975`, `8f35328`).
- **Breaking** [MG-02]: `@djodjonx/neosyringe-ui/serialize` is a light entry, and the plugin loads the devtools middleware from an `async configureServer` when devtools are active (`4da1e80`, `b8d25c4`).
- The cancellation and lease helpers are shared once for each module (`1b8290d`, `7fb3767`, `2a64e2d`, `e0b576e`, `50ff410`).
- Measurements of the stage are recorded (`60cdc30`, `fd61e14`).

## Stage H: pilot, workspaces, final qualification (topics 04, 08, 12)

Packages with code changes: `@djodjonx/neosyringe-plugin` (`47c3a40`) and `@djodjonx/neosyringe-lsp` (this change). The pilot is under `examples/` and changes no package.

- The `node:http` pilot with request scopes, drain and observation, run from the archives (`25874cb`, `94df0b2`).
- The session keeps a symlinked package under `node_modules` and its token boundary (`ac8264a`, `47c3a40`).
- A test that ran T21-P13 for every cell runs it once for each cell (`289d8fd`).
- Final qualification of the candidate: one candidate manifest with the hash of each archive, an audit of the archives, a ledger of the evidence of topics 00 to 23, and the four extra proofs `integration-composition`, `scopes-soak`, `watch-soak` and `workspace-consumer` (this change).
- Stage G of topic 07 left two checks open: source maps after minification and in the Vite dev transform, and an editor session with two TypeScript projects. Both are tests now (`packages/unplugin/tests/t07-sourcemap-bundlers.test.ts`, `packages/lsp/tests/t07-multi-project.test.ts`), and the second one changed `packages/lsp/src/index.ts` (this change).

## Stage J: tooling, identities, workspaces (topics 00, 04, 07, 10, 15 and `workspace-consumer`)

Packages with code changes: `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-plugin`, `@djodjonx/neosyringe-cli`, `@djodjonx/neosyringe-lsp`. The `typescript` peer range of those four packages is the patch line of the one TypeScript version the candidate is qualified with, instead of an open lower bound that announced versions nobody ran (`fbedf8d`).

- The plugin session reads every root of the tsconfig, whatever file the bundler transforms first, so one source gives one output in any order. A Vite dev server closes its session when the server closes. A declaration edited with no event reaches every Vite environment. An esbuild rebuild parses only the files that changed. A tsconfig with `references` warns with the code `NEO_PROJECT_REFERENCES_UNSUPPORTED` (`9ed78ef`, `978147a`).
- The ids of a bundle come from the project-relative path, also when the project root is reached through a symlink. A file outside every root keeps its name and a hash of its path, not its path. The offset that names a container's declaration counts a CRLF as one character, so a CRLF checkout and an LF checkout give one name (`f2fea8f`).
- A producer package read as source outside `node_modules` is refused with `NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link <package> <name>`: through a `workspace:*` link (the CLI, the editor, a plain `ts.Program`), and also, in any host that runs the resolver (the plugin included), through a relative import or a tsconfig `paths` entry. Its fixes are the archive install (all three) and `preserveSymlinks` (a link only). It was read as local source, with a local key and no message. It is an error where there was silence, announced here and in `docs/guide/monorepos.md`; it carries no `MG` id, so the migration guide has no row for it, and the call is the maintainer's (`e2273b9`, `d66c69f`).
- The generated container's public `resolve` and `resolveAll` gain a first overload `resolve<T>(token: Token<T>): T`, using the `Token` alias the generated file already declares. On the program the ts-patch transformer builds, `container.resolve(Greeter)` infers `Greeter`. A binding whose type disagrees with the token now fails under tsc and ts-patch (TS2322), as it already did in the editor against the public `Container` type (`packages/neosyringe/src/types.ts:128` and `packages/neosyringe/src/types.ts:134` are `Token<T>` only). A string id still compiles. The break is the one on the MG-12 breaking entry (`f73a091`).
- `neosyringe-check doctor --probe-build` builds a generated marker with the installed plugin and esbuild (`packages/cli/src/doctor.ts`). Executed proofs: the five bundler snippets and the tsc + ts-patch example of the getting-started page from the archives (the esbuild snippet did not run as written until `d4e5bc0`: it had no `import` of esbuild and no entry; it now does, and runs with nothing injected; the ts-patch example runs on a patched copy of TypeScript, and its mini-project calls `container.resolve(Greeter)`, the plain call the page shows), a bad and a fixed fixture for each of the 14 diagnostic codes, minified webpack and esbuild frames (`61e80c7`, `d56547c`, `2bb044c`).
- The qualification refuses a `passed` row whose proofs are all tests of the dossier itself, with the gap code `DOSSIER_ONLY_PROOF` (`a2ddeb5`).
- A script measures the first build and the first devtools access (`de998a9`).
- A failed `destroy()` names the container and each registration whose disposer failed, in the order of `errors`. `NEO_CONTAINER_FAILED` names the first step of `initialize()` that failed (`at <registration>`), and stays `container initialization failed` when no step ran. `NEO_UNDECLARED_FACTORY_DEP` names the token. A function token with no name is printed as `(anonymous)` (this change).

