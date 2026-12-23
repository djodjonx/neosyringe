# @djodjonx/neosyringe-plugin

The build plugin for NeoSyringe. Supports Vite, Rollup, Webpack, esbuild, Rspack.

## Installation

Requires TypeScript `~5.9.3 || ~6.0.3 || ~7.1.2`. TypeScript 7.0 is not supported, nor is any other TypeScript 7 version outside `~7.1.2` ([status](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md)): on a TypeScript 7.0 template, run `npm install -D typescript@~6.0.3` first.

```bash
npm install -D @djodjonx/neosyringe-plugin
```

See [Documentation](https://djodjonx.github.io/neosyringe/guide/quick-start).

## Bun without a build

`bun run` and `bun test` run containers with the preload, from Bun 1.5.0. Declare it in `bunfig.toml`, in the folder you start Bun from:

```toml
preload = ["@djodjonx/neosyringe-plugin/bun-preload"]

[test]
preload = ["@djodjonx/neosyringe-plugin/bun-preload"]
```

Both keys are needed: `bun test` reads `[test]` only. The project is the nearest `tsconfig.json` above the first TypeScript file Bun loads.
