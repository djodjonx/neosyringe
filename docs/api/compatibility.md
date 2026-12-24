# Compatibility

The versions and platforms NeoSyringe is tested on. A row is here only when a file of the repository sets it: `engines`, a peer range, or a CI job.

| Item | Supported | Packages, pages or platforms |
|------|-----------|------------------------------|
| TypeScript | `~5.9.3 \|\| ~6.0.3 \|\| ~7.1.2` | That is the range on Node.js. Bun and Deno take `~5.9.3 \|\| ~6.0.3`. TypeScript 7.0 is not supported, nor is any other TypeScript 7 version outside `~7.1.2`. On a TypeScript 7.0 template, install a supported version first. |
| Node.js | `>=22.12.0` | `@djodjonx/neosyringe`, `@djodjonx/neosyringe-core`, `@djodjonx/neosyringe-plugin`, `@djodjonx/neosyringe-cli`, `@djodjonx/neosyringe-lsp`, `@djodjonx/neosyringe-ui` |
| Bun | `>=1.2.22` | `Bun.build` with the plugin, on TypeScript 5.9 or 6.0; the preload from 1.5.0. CI runs on Bun 1.2.22 and 1.5.0. [Set up](/guide/setup/bun). |
| Deno | `>=2.8.3` | `deno run` and `deno test` with `--import npm:@djodjonx/neosyringe-plugin/register`; `--watch` from 2.9.2. A `deno.json` works without a `tsconfig.json`: add `--allow-run=deno`. CI runs on 2.8.3 and 2.9.9, and checks that 2.6.3 is refused. [Set up](/guide/setup/deno). |
| Node.js without a build | `>=22.18.0` | `node --import @djodjonx/neosyringe-plugin/register`. CI runs on 22.18.0 and 26.15.1, and checks that 22.17.1 is refused. [Set up](/guide/setup/development). |
| Toolchains | Set up with one of these | [Vite](/guide/setup/vite), [Rollup](/guide/setup/rollup) and Rolldown, [webpack](/guide/setup/webpack) and Rspack, [esbuild](/guide/setup/esbuild), [tsc with ts-patch](/guide/setup/tsc) |
| Operating system | Linux and Windows | CI runs on `ubuntu-latest` with Node 22, 24 and 26, and on `windows-latest` with Node 22. |

The TypeScript range is the peer range of the core, the plugin, the CLI and the language server. A TypeScript outside it stops the build with `NEO_TYPESCRIPT_UNSUPPORTED`: see the [error reference](/api/errors).

To install, see [Installation](/guide/installation).

## TypeScript 7.1

What runs on `7.1.2` on Node.js. Bun and Deno refuse TypeScript 7. A path marked no stops with `NEO_TYPESCRIPT_UNSUPPORTED` and names its replacement. The [report](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md) holds the runs.

<table>
<thead><tr><th>Path</th><th>On 7.1.2</th><th>Use instead</th></tr></thead>
<tbody>
<tr><td>bundler plugin</td><td>yes</td><td>—</td></tr>
<tr><td>CLI</td><td>yes</td><td>—</td></tr>
<tr><td>VS Code extension</td><td>yes</td><td>—</td></tr>
<tr><td>tsc transformer</td><td>no</td><td>bundler plugin, or <code>neosyringe-check build</code></td></tr>
<tr><td>tsserver plugin</td><td>no</td><td>VS Code extension</td></tr>
</tbody>
</table>
