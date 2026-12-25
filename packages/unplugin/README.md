# @djodjonx/neosyringe-plugin

The build plugin for NeoSyringe. Supports Vite, Rollup, Webpack, esbuild, Rspack.

## Installation

Requires TypeScript `~5.9.3 || ~6.0.3 || ~7.1.2`. TypeScript 7.0 is not supported, nor is any other TypeScript 7 version outside `~7.1.2` ([status](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md)): on a TypeScript 7.0 template, run `npm install -D typescript@~6.0.3` first.

```bash
npm install -D @djodjonx/neosyringe-plugin
```

See [Documentation](https://djodjonx.github.io/neosyringe/guide/quick-start).

## `tsc` and `nest build`

On TypeScript 5.9 and 6.0, `tsc` runs the plugin through [ts-patch](https://github.com/nonara/ts-patch). Put `neosyringe-tsc-guard` before the compiler:

```json
{ "scripts": { "prepare": "ts-patch install -s", "build": "neosyringe-tsc-guard && tsc" } }
```

The guard exits 1 while ts-patch has not patched TypeScript: without the patch, `tsc` exits 0 and the program throws at start. Run `npx ts-patch install` after an install with `--ignore-scripts`, which skips `prepare`.

## Bun without a build

`bun run` and `bun test` run containers with the preload, from Bun 1.5.0. Declare it in `bunfig.toml`, in the folder you start Bun from:

```toml
preload = ["@djodjonx/neosyringe-plugin/bun-preload"]

[test]
preload = ["@djodjonx/neosyringe-plugin/bun-preload"]
```

Both keys are needed: `bun test` reads `[test]` only. The project is the nearest `tsconfig.json` above the first TypeScript file Bun loads.

## Deno and Node without a build

The `register` entry runs containers when a TypeScript file loads. It needs Node 22.18.0 or Deno 2.8.3, or newer, and takes no option.

```bash
node --import @djodjonx/neosyringe-plugin/register src/main.ts
deno run --import npm:@djodjonx/neosyringe-plugin/register --allow-read --allow-env src/main.ts
# a project configured by a deno.json
deno run --import npm:@djodjonx/neosyringe-plugin/register --allow-read --allow-env --allow-run=deno src/main.ts
```

On Deno, `--allow-read` lets the plugin read your sources and the compiler, and `--allow-env` lets them read environment variables. `--allow-run=deno` is for a project of a `deno.json`, which is read with `deno info`; a project of a `tsconfig.json` does not need it. `deno test` takes the same flags.

The project is the nearest `tsconfig.json` above the first TypeScript file loaded, else the nearest `deno.json` or `deno.jsonc`.

Limits of the runtimes:

- `deno run --watch` loads the entry from Deno 2.9.2.
- On Deno, once a load hook is there, the message of a failed `import()` also names the line that imports.
- On Node 22.18.0, a `.cjs` file that is the entry, or is imported, cannot `require` an ES module once a load hook is there. Load it with `createRequire`, or use Node 24.
- Node only strips types: a `.tsx` file, an enum or a parameter property in your files does not run.
- On Deno, a container file that holds JSX or decorators does not run: the message says so.
- On Node, an error that only the engine finds when it compiles a container file, such as a `const` declared twice, names the file but a wrong line. `tsc` gives the right one.
