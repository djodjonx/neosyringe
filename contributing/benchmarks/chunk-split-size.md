# Chunk split size

Measured on 2026-11-06 with this command, from the repo root, after `pnpm build`:

```bash
node scripts/measure-chunk-split.mjs
```

esbuild only. Rollup is not used. `scripts/ci/consumer-dist.mjs` is a CI check, not a measure. No threshold. Nothing under `.github/` is changed.

## What ran

`scripts/measure-chunk-split.mjs` builds `tests/e2e/fixtures/chunk-split/app.ts` with the real plugin (`packages/unplugin/src/index.ts:71`) and esbuild. The build options are `bundle: true`, `splitting: true`, `format: 'esm'`, `metafile: true`, `write: false`, `platform: 'node'` (`scripts/measure-chunk-split.mjs:288-293`). Each cell is built twice, minify off then on. `NODE_ENV` is `production`, and `process.env.NODE_ENV` is defined as `"production"`. Plugin validation stays strict (`packages/unplugin/src/index.ts:159`).

The script printed:

- Node `v22.23.2`, zlib `1.3.1-e00f703`
- `Darwin 27.2.0 darwin`
- `Apple M4 Max x16`
- esbuild `0.27.2`
- TypeScript `5.9.3`
- `@djodjonx/neosyringe` `0.3.0`

Gzip is level 9 and Brotli is quality 11. Both compress the **minified** text.

Four cells: open or closed, full or minimal. Open omits `optimization`. Closed sets `optimization: { mode: 'closed', roots: [port] }`. Full omits `runtime`. Minimal sets `runtime: { profile: 'minimal' }`. The static control is the same container with a top-level `import { Heavy } from './heavy'` and no `import()`.

The heavy provider is generated into the build directory: 500 methods, xorshift32 seed `0x2545f491`. It is not a registered token. The root factory is the only thing that loads it, through `await import('./heavy')`. The container stays in the entry file.

Roles come from the esbuild metafile, not from file names. esbuild also sets `entryPoint` on the dynamic chunk (`scripts/measure-chunk-split.mjs:143-144`). The initial root is the output that has `entryPoint` and that no other output imports. An output reached from that root only through `imports[].kind === 'import-statement'` is initial. An output reached only by a path that uses `dynamic-import` is deferred. Raw and minified outputs are paired by the set of `outputs[*].inputs` keys.

Each raw build and each minified build was executed. All five returned `{"tag":"CHUNK_SPLIT_HEAVY","marker":"CHUNK_SPLIT_CONTAINER"}`.

The bytes depended on the absolute build path when they were measured, and they depend on the Node zlib version (gzip). Now the class suffix hashes a project-relative identity (`packages/core/src/generator/Generator.ts:249-259`, `packages/core/src/analyzer/shared/artifactIdentity.ts:216-243`), and `HashUtils.generateContainerId` receives only the base name of the file (`packages/core/src/analyzer/graphAdapter.ts:273-278`, `packages/core/src/analyzer/shared/HashUtils.ts:157-160`). This note did not repeat the measure after that change. The script builds in a fixed directory per checkout. Another checkout, or another Node zlib build, can print other gzip bytes. These numbers are not a promise.

## Bytes

| Scenario | Role | Raw bytes | Minified bytes | Gzip bytes | Brotli bytes | Sentinel | Marker |
|----------|------|-----------|----------------|------------|--------------|----------|--------|
| `open-full` | initial | 16814 | 8237 | 2404 | 2128 | no | yes |
| `open-full` | deferred | 29546 | 22481 | 8698 | 7072 | yes | no |
| `open-minimal` | initial | 11044 | 6162 | 2020 | 1769 | no | yes |
| `open-minimal` | deferred | 29546 | 22481 | 8698 | 7072 | yes | no |
| `closed-full` | initial | 16397 | 8260 | 2440 | 2144 | no | yes |
| `closed-full` | deferred | 29546 | 22481 | 8698 | 7072 | yes | no |
| `closed-minimal` | initial | 11338 | 6362 | 2098 | 1843 | no | yes |
| `closed-minimal` | deferred | 29546 | 22481 | 8698 | 7072 | yes | no |
| `control-static` | initial | 42658 | 28605 | 11115 | 8713 | yes | yes |

`control-static` has no deferred chunk.

## What this does not say

The deferred chunk is the same in the four split cells. The heavy provider is not removed in closed mode: the root factory reaches it. `closed-full` is 16397 raw against `open-full` 16814 raw, and 8260 minified against 8237 minified. No gain is claimed.

Minimal is a different feature set. At `4a37987` the optimized emitter was chosen only when the profile was minimal or the mode was closed (`packages/core/src/generator/Generator.ts:201-203` at `4a37987`). Now it is the default of every profile and mode; the reference emitter is asked for by name (`packages/core/src/generator/Generator.ts:162-166`, `packages/core/src/generator/Generator.ts:320-322`). Do not read the smaller initial chunk as a free saving.

One synthetic provider, one graph, one machine, esbuild only. Rollup is not measured. A real provider can be smaller or larger, and its text changes how well it compresses. The single cjs bundles of `scripts/measure-t17-size.mjs` still do not split chunks (`scripts/measure-t17-size.mjs:191`).

## Size of one container, open and closed bundle (moved from the profiles guide)

No page of the documentation promises a size or speed gain. This command was run on 2026-11-06 with Node `v22.23.2`:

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

The heavy provider is **synthetic**: the script generates a class with 500 methods that return seeded literals, and registers it so that no root reaches it. It is built to make the pruning visible. A real unused provider can be smaller or larger, and its content changes how well it compresses. The `open - closed` row is the open bundle minus the closed bundle. It mixes two changes: the heavy provider that the closed mode removes, and the emitter that the closed mode switches to (when this was measured the optimized emitter was chosen only when the mode was `closed`, and the open bundle used the reference emitter; now the optimized emitter is the default of every profile and mode, and the reference emitter is asked for by name). The container table above shows that the emitter alone moves the sizes (+662 raw, +1303 minified for the full profile). So the delta is not the size of the sentinel alone, and it is not what the closed mode removes from your application. Initial and deferred chunks of this cjs bundle are not split. The esbuild ESM split is measured in [Bytes](#bytes) above.

The bundle byte counts used to depend on the absolute path of the build. They do not any more for a project built in a real directory. The class suffix and the token ids hash a project-relative identity, and `HashUtils.generateContainerId` receives only the base name of the file. Measured by running `node scripts/measure-t17-size.mjs --json` twice, once with `TMPDIR=/private/tmp/claude-501/t17a` and once with `TMPDIR=/private/tmp/claude-501/t17b/deeper`, so the build directory had another absolute path each time: the two JSON outputs were byte for byte equal (`cmp`), closed bundle 31691 raw. The claim of 2026-11-06 (a directory name that moved both bundles by 110 bytes) was true only when the root was reached through a symlink: TypeScript and the bundler spelled it differently, so the relative path left the root with `../` (macOS `/var` is `/private/var`). That is fixed: a root and a file that name the same place give the same identity. A file outside every known root still hashes its absolute path, so its bytes depend on where that file is.

The script reads the built `core` and `unplugin` packages, so run it after a fresh `pnpm build`. Its header documents the same limit.

Build-time and runtime speed are not measured on this page. The cost of compiling a project has its own method, machine and run, in the [compilation cost benchmark](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/T18-compilation-cost.md) (command `pnpm bench:compile`). Do not mix its numbers with the tables above.
