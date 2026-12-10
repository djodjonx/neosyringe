# Production support boundaries

Use this table when choosing a layout for a production pilot. The detailed evidence and remedies are in [Monorepos](./monorepos), [Compatibility](../release/compatibility) and [Exact release archives](../release/exact-archives).

| Scenario | Current contract |
|---|---|
| One TypeScript project with an explicit plugin project | Supported and covered by build/consumer tests |
| Installed token producer with a compatible tokens manifest | Supported; identity survives relocation and compatible package copies |
| Linked `workspace:*` token producer | Requires the documented package boundary; the CLI/editor may require `preserveSymlinks` or an archive install |
| Relative/paths import of another producer's declaration files | Refused for an unsupported manifest boundary; install the producer as a package |
| Root tsconfig with project references | References are not traversed automatically. A references-only root fails the plugin build and makes `neosyringe-check` exit 1 with `NEO_PROJECT_REFERENCES_UNSUPPORTED`. A root that also lists its own files keeps one warning and is still analysed. |
| Very large registration list | 10 000 registrations have consumer-type coverage; this is not an HTTP throughput guarantee |
| Very deep constructor chain | Analysis and runtime have different limits; recursive runtime construction remains subject to engine stack limits |
| Node versions | The main CI matrix exercises Node 22, 24 and 26; cite the run for the exact release candidate |
| Windows | The required `windows` CI job runs the build, the unit tests of every package, the end-to-end tests and the installed archives on `windows-latest` with Node 22; cite its run for the exact release candidate |
| Browsers | No qualification is implied by a Node run; run a browser suite before announcing support |

The plugin, CLI and editor share analysis, but their TypeScript hosts can resolve workspace links differently. A successful bundler build alone does not validate the corresponding editor/CLI workspace layout. Exercise the actual development and CI entry points in the pilot.

Start a pilot with request-scoped values, concurrent requests, shutdown, failed initialization and cancellation. Check resource ownership and the application's own latency/heap behavior. The library's synthetic graph benchmarks isolate DI costs; application work, I/O and deployment configuration require their own measurements.

An unsupported layout should produce an explicit diagnostic. Do not disable strict validation to make a workspace silently compile with inconsistent token identities.
