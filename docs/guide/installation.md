# Installation

Packages, requirements and the build step for your toolchain.

## Requirements

TypeScript 7 is not supported outside `~7.1.2` ([report](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md)). TypeScript 7.0 is not supported. If your template installs one, run `npm install -D typescript@~6.0.3` first.

`typescript` `~5.9.3 || ~6.0.3 || ~7.1.2` is the range this release supports. Outside it, the build, the ts-patch transformer and `neosyringe-check` stop with `NEO_TYPESCRIPT_UNSUPPORTED`. A pre-release warns and continues. One exception: a pre-release of TypeScript 7 or later whose `x.y.z` is outside the range is not supported and stops the same way, such as `7.2.0-dev.20261217.1` or `7.1.0-beta`.

On Bun and Deno, use `~5.9.3` or `~6.0.3`: run `bun add -d "typescript@~6.0.3"` or `deno add -D "npm:typescript@~6.0.3"`. TypeScript 7 stops there with `NEO_TYPESCRIPT_UNSUPPORTED`. `bunx neosyringe-check` runs on Node when Node is installed, and then takes the range of Node.

## Packages

| Package | Use |
|---|---|
| `@djodjonx/neosyringe` | Runtime API. Your code imports it. |
| `@djodjonx/neosyringe-plugin` | Build plugin. Only your build config imports it. |
| `@djodjonx/neosyringe-cli` | Optional. The [CLI](/tools/cli): checks the graph in a terminal or in CI, and builds with TypeScript 7.1 alone. |
| `@djodjonx/neosyringe-lsp` | Optional. The [editor plugin](/tools/editor): shows the errors of the build in your editor. |
| `@djodjonx/neosyringe-core` | Internal analyzer. Do not import it. No compatibility promise between versions. The packages that use it pin one exact version. |

::: code-group

```bash [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin
```

```bash [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin
```

```bash [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin
```

:::

## A tsconfig.json or a deno.json is required

The plugin reads your compiler options from a `tsconfig.json`: the one its `project` option names, or else the one TypeScript finds from the project root. A Deno project needs none: when no `tsconfig.json` is found, the plugin reads the `deno.json` or `deno.jsonc`. It then runs `deno info`, so a Deno run needs `--allow-run=deno`. TypeScript 7.1 reads only a `tsconfig.json`. With neither file, the build of a container file stops with this error:

```text
[NeoSyringe] Could not find tsconfig.json in <project root>. Pass project to select a tsconfig.
```

## Set up your toolchain

- [Vite](/guide/setup/vite)
- [Rollup and Rolldown](/guide/setup/rollup)
- [webpack and Rspack](/guide/setup/webpack)
- [esbuild](/guide/setup/esbuild)
- [TypeScript alone (tsc)](/guide/setup/tsc)
- [Bun](/guide/setup/bun)
- [Deno](/guide/setup/deno)
- [Development tools](/guide/setup/development)

## Next

- [Quick start](/guide/quick-start): write your first container.
