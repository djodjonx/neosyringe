# Production support evidence

The user-facing checklist is the site page `docs/recipes/production.md`. This file keeps the evidence behind each row: the test names, the CI matrix and the jobs to cite for an exact release. The detailed evidence and remedies are in [Monorepos](https://djodjonx.github.io/neosyringe/guide/monorepos), [Compatibility](./compatibility.md) and [Exact release archives](./exact-archives.md).

`tests/ci/production-support-docs.test.ts` (P1) checks that every test of `consumer-types-scale.test.ts` cited here exists.

| Scenario | Current contract |
|---|---|
| One TypeScript project with an explicit plugin project | Supported and covered by build/consumer tests |
| Installed token producer with a compatible tokens manifest | Supported; identity survives relocation and compatible package copies |
| Linked `workspace:*` token producer | Requires the documented package boundary; the CLI/editor may require `preserveSymlinks` or an archive install |
| Relative/paths import of another producer's declaration files | Refused for an unsupported manifest boundary; install the producer as a package |
| Root tsconfig with project references | References are not traversed automatically. A references-only root fails the plugin build and makes `neosyringe-check` exit 1 with `NEO_PROJECT_REFERENCES_UNSUPPORTED`. A root that also lists its own files keeps one warning and is still analysed. |
| Very large registration list | CI typechecks 10 000 registrations in two shapes: one repeated inline class, and 10 000 distinct classes with constructors on up to three earlier classes, one file each (also on TypeScript 6.0.3 and from the packed archive). Tests: `consumer-types-scale.test.ts::D2 10000 distinct classes from the source have no TS2590 and no TS2589` and `consumer-types-scale.test.ts::D3 10000 distinct classes from the packed archive have no TS2590 and no TS2589`. This is not an HTTP throughput guarantee |
| Very deep constructor chain | Analysis and runtime have different limits; recursive runtime construction remains subject to engine stack limits |
| Node versions | The main CI matrix exercises Node 22, 24 and 26; cite the run for the exact release |
| Windows | Four required CI jobs run on `windows-latest` with Node 22, each after `pnpm build`: `windows-core` runs `pnpm --filter @djodjonx/neosyringe-core run test --shard=${{ matrix.shard }}/2` in two shards (`.github/workflows/ci.yml:250-269`); `windows-packages` runs `pnpm -r --workspace-concurrency=1 --no-bail --filter "!@djodjonx/neosyringe-core" --filter "!@djodjonx/neosyringe-plugin" run test` (`.github/workflows/ci.yml:271-286`); `windows-plugin` runs `pnpm --filter @djodjonx/neosyringe-plugin run test` (`.github/workflows/ci.yml:725-740`); `windows-e2e` runs `pnpm test:e2e --shard=${{ matrix.shard }}/2` in two shards and, in the first one, `node scripts/ci/consumer-dist.mjs`, the installed archives (`.github/workflows/ci.yml:288-313`); cite their run for the exact release |
| Browsers | A Node run does not imply browser support; run a browser suite before announcing support |

The plugin, CLI and editor share analysis, but their TypeScript hosts can resolve workspace links differently. A successful bundler build alone does not validate the corresponding editor/CLI workspace layout. Exercise the actual development and CI entry points in the pilot.

Start a pilot with request-scoped values, concurrent requests, shutdown, failed initialization and cancellation. Check resource ownership and the application's own latency/heap behavior. The library's synthetic graph benchmarks isolate DI costs; application work, I/O and deployment configuration require their own measurements.

An unsupported layout should produce an explicit diagnostic. Do not disable strict validation to make a workspace silently compile with inconsistent token identities.
