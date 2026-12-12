# Going to production

Follow this checklist before you ship. The recipes show each step in code: [Node HTTP server](/recipes/node-http), [NestJS](/recipes/nestjs) and [Nuxt](/recipes/nuxt).

## Start and stop

- Call `initialize` on the container at start, before the first request. A failure then shows at start, not on the first request.
- Stop accepting requests, wait for the running ones, then destroy the containers at shutdown. Give the wait a deadline.
- Do not disable strict validation to make a workspace compile. An unsupported layout gives an explicit diagnostic.

## Requests

- Use one scope per request. Initialize it with the request signal, run the work, and always destroy it.
- Never keep a scope after its request ended.
- Test request-scoped values, concurrent requests, a failed initialization and a cancelled request. Measure the latency and heap of your own application: the library benchmarks cover the DI cost only.

## Layouts

| Layout | Status |
|---|---|
| One TypeScript project with an explicit plugin `project` | Supported |
| Installed token producer with a compatible tokens manifest | Supported |
| Linked `workspace:*` token producer | Needs the package boundary of [Monorepos](/guide/monorepos). The CLI and the editor may need `preserveSymlinks`, or an archive install |
| Relative or `paths` import of another producer's declaration files | Refused: install the producer as a package |
| Root tsconfig with project references | Not traversed. A root with references only fails the build, and `neosyringe-check` exits 1 with `NEO_PROJECT_REFERENCES_UNSUPPORTED`. A root that also lists its own files warns once and is analysed |
| Very large registration list | 10 000 registrations typecheck without error. This is no HTTP throughput guarantee |
| Very deep constructor chain | Analysis and runtime have different limits; engine stack limits apply to recursive construction |
| Node versions | Tested on Node 22, 24 and 26 |
| Windows | Tested on Node 22 |
| Browsers | A Node run does not imply browser support: run a browser suite first |

The plugin, the CLI and the editor share the analysis, but their TypeScript hosts can resolve workspace links differently. A bundler build alone does not validate the CLI and the editor: run the real entry points of your project.

## Version markers

<Badge type="tip" text="main only" /> marks a heading, a line or a code block that describes an API on the `main` branch that the published npm versions do not have yet. A page or section without it describes what the published versions do.

The published versions are listed on npm (`npm view @djodjonx/neosyringe versions`). What each version changed is in the `CHANGELOG.md` of its package.
