# Compatibility

The versions and platforms NeoSyringe is tested on. A row is here only when a file of the repository sets it: `engines`, a peer range, or a CI job.

| Item | Supported | Packages, pages or platforms |
|------|-----------|------------------------------|
| TypeScript | `~5.9.3 \|\| ~6.0.3 \|\| ~7.1.2` | Other TypeScript 7 versions are not supported. On a TypeScript 7.0 template, install a supported version first. |
| Node.js | `>=22` | `@djodjonx/neosyringe`, `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-cli`, `@djodjonx/neosyringe-lsp`, `@djodjonx/neosyringe-ui` |
| Node.js | `>=22.12.0` | `@djodjonx/neosyringe-plugin` |
| Toolchains | Set up with one of these | [Vite](/guide/setup/vite), [Rollup](/guide/setup/rollup) and Rolldown, [webpack](/guide/setup/webpack) and Rspack, [esbuild](/guide/setup/esbuild), [tsc with ts-patch](/guide/setup/tsc) |
| Operating system | Linux and Windows | CI runs on `ubuntu-latest` with Node 22, 24 and 26, and on `windows-latest` with Node 22. |

The TypeScript range is the peer range of the core, the plugin, the CLI and the language server. A TypeScript outside it stops the build with `NEO_TYPESCRIPT_UNSUPPORTED`: see the [error reference](/api/errors).

To install, see [Installation](/guide/installation).
