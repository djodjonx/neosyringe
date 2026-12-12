# Profiles and Capabilities

A generated container comes in two profiles. The profile is chosen in the configuration, and the TypeScript type of the container tells you which methods exist.

## The two profiles <Badge type="tip" text="main only" />

| Profile | Type | Methods |
|---------|------|---------|
| `full` (default) | `Container` | `resolve`, `resolveAll`, `resolveMany`, `initialize`, `destroy`, `createScope`, `override`, `overrideMany`, `clearOverrides`, `on` |
| `minimal` (opt-in) | `CoreContainer` | `resolve`, `resolveAll`, `resolveMany`, `initialize`, `destroy`, `createScope` |

Types: `CoreContainer` is the minimal container, `Container` the full one, and `ContainerFor` picks one from the profile.

<<< @/../examples/new-api/profiles.ts#profiles

- Minimal drops the test overrides and the `resolve` event. It does not drop resource handling: `initialize`, `destroy` and the isolation of scopes stay.
- `override`, `overrideMany` and `on` are **absent from the minimal type**: `minimal.override(...)` does not compile (`Property 'override' does not exist on type 'CoreContainer'`), and at run time `override` is `undefined`.
- `createScope()` returns the same profile (`this`).
- Pick `full` when you need events or overrides.

### With scope inputs <Badge type="tip" text="main only" />

A builder with `scopeInputs` returns a `ContainerTemplate` of its profile, and each scope is a `BoundContainer` of that profile: `full` has `override`, `overrideMany`, `clearOverrides` and `on` on the scope, `minimal` has the `CoreContainer` members only. The template has `createScope` and `destroy` in both. See [ContainerTemplate and BoundContainer](/api/types#containertemplate-and-boundcontainer).

### The profile must be a literal

`runtime: { profile: 'minimal' }` is read by the build and by the type. If the profile is not a literal the build can decide (a variable, a call), the build fails with `NEO_CONFIG_UNSUPPORTED` instead of guessing.

## Observation <Badge type="tip" text="main only" />

A build with the `observation` option gives both profiles the same two members, `observe()` and `stateSnapshot()`. The minimal profile gets these two and nothing else of the full profile: it still has no `on('resolve')`, no `override` and no `overrideMany`. The full profile keeps `on('resolve')` as it was, and the resolve event is not changed by the observation. The members are `undefined` in a build without the option, so the types declare them optional. See [Observability](/guide/observability).

## Test overrides <Badge type="tip" text="main only" />

`override`, `overrideMany` and `clearOverrides` exist in the type of the full profile, but they work only if the build enabled them:

| Plugin option | Effect |
|---------------|--------|
| `testOverrides` omitted or `false` | `override()`, `overrideMany()` and `clearOverrides()` reject with `NEO_TEST_API_DISABLED`. |
| `testOverrides: true` | They work. |
| `testOverrides: true` and `NODE_ENV=production` | The build refuses. |

The choice is made at build time. The generated code does not read `process`. See [the mock example](./testing.md#a-scoped-mock-through-a-child-container) and [migration](./migration.md).

An override replaces a **singleton**, and it is awaited:

```typescript
await container.override(loggerToken, () => new FakeLogger());
const service = container.resolve(Service);   // rebuilt around the fake
await container.clearOverrides();
```

Every override and every `clearOverrides()` resets all caches of that container. Objects you resolved before keep pointing at the old dependencies: drop them. The mock is borrowed and is never disposed by the container. `override` of a `multi` token rejects with `NEO_OVERRIDE_MULTI_UNSUPPORTED`.

`overrideMany([[tokenA, factoryA], [tokenB, factoryB]])` replaces several tokens in one transition. The whole batch is checked first: a token twice (`NEO_OVERRIDE_DUPLICATE`), a factory that is not a function (`NEO_OVERRIDE_INVALID`) or a `multi` token refuses it, and then no factory is invoked, nothing is disposed and nothing changes. A valid batch runs one cleanup pass, so each owned singleton is disposed once, then installs every mock together. The mocks are borrowed. An async container needs `initialize()` again, as after `override`. An empty batch is checked against the state of the container and changes nothing. While one transition runs, a second `override`, `overrideMany` or `clearOverrides` rejects with `NEO_CONTAINER_BUSY`, and so do `destroy()` and `resolve()`.

A factory that returns another type than its token is a compile error, with the public `Container` type and with the Program the ts-patch transformer builds. One limit: with `testOverrides` off, the generated member is `overrideMany(_entries: unknown)`, as `override(_token: unknown, _factory)` is. On the transformed Program of such a build, a wrong factory return compiles, and the call still rejects with `NEO_TEST_API_DISABLED` at run time.

## What the numbers say, and what they do not

No page of this documentation promises a size or speed gain. The only measurement we publish is from this command, run on 2026-11-06 with Node `v22.23.2`:

```bash
node scripts/measure-t17-size.mjs
```

It has two parts. The first generates the container for one fixed graph (12 chained factories, 3 `multi` contributions, 1 async singleton, open mode, debug off, `testOverrides` off), transpiles it, and minifies it with esbuild. That is the size of the generated container only, not of an application bundle. The second bundles a small application with the real plugin and esbuild in production mode, once open and once closed, and compares the two.

Gzip is level 9 and Brotli is quality 11. Both compress the **minified** text.

| Variant | Raw bytes | Minified bytes | Gzip bytes | Brotli bytes | Raw vs reference | Minified vs reference |
|---------|-----------|----------------|------------|--------------|------------------|-----------------------|
| `reference-full` | 79594 | 32747 | 3669 | 2973 | - | - |
| `optimized-full` | 80256 | 34050 | 3951 | 3172 | +662 | +1303 |
| `optimized-minimal` | 58965 | 26635 | 3271 | 2676 | -20629 | -6112 |

Read it like this:

- `optimized-full` is **larger** than `reference-full` for this graph, raw, minified, gzip and Brotli. No gain is claimed for it.
- `optimized-minimal` is smaller than `reference-full`, but it is a **different feature set** (no overrides, no events). The script says so itself. Do not read that row as a free speed-up.
- One graph, one run, no dispersion. Another graph can give other numbers.

### Open and closed bundle

The closed bundle uses `optimization: { mode: 'closed', roots: [pipeline], eager: [worker] }`. The open bundle is the same sources without that option. Both are executed and return the same result.

| Bundle | Raw bytes | Minified bytes | Gzip bytes | Brotli bytes | Carries the heavy provider |
|--------|-----------|----------------|------------|--------------|----------------------------|
| open | 59706 | 37646 | 12653 | 9908 | yes |
| closed | 30566 | 15706 | 3241 | 2842 | no |
| open - closed | 29140 | 21940 | 9412 | 7066 | |

The heavy provider is **synthetic**: the script generates a class with 500 methods that return seeded literals, and registers it so that no root reaches it. It is built to make the pruning visible. A real unused provider can be smaller or larger, and its content changes how well it compresses. The `open - closed` row is the open bundle minus the closed bundle. It mixes two changes: the heavy provider that the closed mode removes, and the emitter that the closed mode switches to (when this was measured the optimized emitter was chosen only when the mode was `closed`, and the open bundle used the reference emitter; now the optimized emitter is the default of every profile and mode, and the reference emitter is asked for by name). The container table above shows that the emitter alone moves the sizes (+662 raw, +1303 minified for the full profile). So the delta is not the size of the sentinel alone, and it is not what the closed mode removes from your application. Initial and deferred chunks of this cjs bundle are not split. The esbuild ESM split is measured in [Initial and deferred chunks](#initial-and-deferred-chunks).

The bundle byte counts used to depend on the absolute path of the build. They do not any more for a project built in a real directory. The class suffix and the token ids hash a project-relative identity, and `HashUtils.generateContainerId` receives only the base name of the file. Measured by running `node scripts/measure-t17-size.mjs --json` twice, once with `TMPDIR=/private/tmp/claude-501/t17a` and once with `TMPDIR=/private/tmp/claude-501/t17b/deeper`, so the build directory had another absolute path each time: the two JSON outputs were byte for byte equal (`cmp`), closed bundle 31691 raw. The claim of 2026-11-06 (a directory name that moved both bundles by 110 bytes) was true only when the root was reached through a symlink: TypeScript and the bundler spelled it differently, so the relative path left the root with `../` (macOS `/var` is `/private/var`). That is fixed: a root and a file that name the same place give the same identity. A file outside every known root still hashes its absolute path, so its bytes depend on where that file is.

The script reads the built `core` and `unplugin` packages, so run it after a fresh `pnpm build`. Its header documents the same limit.

Build-time and runtime speed are not measured on this page. The cost of compiling a project has its own method, machine and run, in the [compilation cost benchmark](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/T18-compilation-cost.md) (command `pnpm bench:compile`). Do not mix its numbers with the tables above.

## Initial and deferred chunks

The cjs rows above do not split a bundle into chunks. This command does, for one esbuild ESM bundle. It was run on 2026-11-06:

```bash
node scripts/measure-chunk-split.mjs
```

The script printed: Node `v22.23.2`, zlib `1.3.1-e00f703`, `Darwin 27.2.0 darwin`, `Apple M4 Max x16`, esbuild `0.27.2`, TypeScript `5.9.3`, `@djodjonx/neosyringe` `0.3.0`. Gzip is level 9 and Brotli is quality 11. Both compress the minified text. esbuild only. Rollup is not used.

The container stays in the initial chunk. One synthetic heavy provider (500 generated methods) is reached only through a dynamic import, so its bytes are a deferred chunk. The static control uses a top-level import and has no deferred chunk. Open omits `optimization`. Closed sets `optimization: { mode: 'closed', roots: [port] }`. Full omits `runtime`. Minimal sets `runtime: { profile: 'minimal' }`. Each raw build and each minified build was executed. All five returned `{"tag":"CHUNK_SPLIT_HEAVY","marker":"CHUNK_SPLIT_CONTAINER"}`.

| Scenario | Role | Raw bytes | Minified bytes | Gzip bytes | Brotli bytes |
|----------|------|-----------|----------------|------------|--------------|
| `open-full` | initial | 16814 | 8237 | 2404 | 2128 |
| `open-full` | deferred | 29546 | 22481 | 8698 | 7072 |
| `open-minimal` | initial | 11044 | 6162 | 2020 | 1769 |
| `open-minimal` | deferred | 29546 | 22481 | 8698 | 7072 |
| `closed-full` | initial | 16397 | 8260 | 2440 | 2144 |
| `closed-full` | deferred | 29546 | 22481 | 8698 | 7072 |
| `closed-minimal` | initial | 11338 | 6362 | 2098 | 1843 |
| `closed-minimal` | deferred | 29546 | 22481 | 8698 | 7072 |
| `control-static` | initial | 42658 | 28605 | 11115 | 8713 |

The deferred row is the same in the four split cells: that provider does not change with the profile or the mode. `closed-full` is 16397 raw against `open-full` 16814 raw, and 8260 minified against 8237 minified. No gain is claimed. Minimal is a different feature set. When this was measured the optimized emitter was chosen only when the profile was minimal or the mode was closed. Now it is the default of every profile and mode; the reference emitter is asked for by name. The bytes no longer depend on the absolute build path of a real directory (see above); the class suffix hashes a project-relative identity, and they still depend on the Node zlib version (gzip). One synthetic provider, one machine, no threshold. The method is in [the chunk-split note](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/chunk-split-size.md).
