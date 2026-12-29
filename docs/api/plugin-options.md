# Plugin options

Every entry point (`.vite()`, `.rollup()`, `.rolldown()`, `.webpack()`, `.esbuild()`, `.rspack()`) takes `NeoSyringePluginOptions` as its one argument. Each option has its own entry below, then the two other places where you configure NeoSyringe: the ts-patch transformer and the TypeScript LSP plugin.

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default defineConfig({
  plugins: [neoSyringePlugin.vite({ project: './tsconfig.app.json' })]
});
```

To add the plugin to your bundler, see the [setup pages](/guide/setup/vite).

## `debug`

**Type**

```ts
debug?: boolean
```

**Default**

`false`

**Details**

Embeds `_graph` data in each generated container. Only an explicit `true` embeds it. It is forced off when `NODE_ENV=production`, with no way to override that.

**See also**

- [Graph viewer](/tools/graph)

## `devtools`

**Type**

```ts
devtools?: boolean
```

**Default**

`false`

**Details**

Serves a graph page at `/__neosyringe/` on the Vite dev server only. The open page updates on each save and shows the errors of the containers. It has no effect on a production build, or with another bundler.

**See also**

- [Graph viewer](/tools/graph)

## `observation`

**Type**

```ts
observation?: boolean
```

**Default**

`false`

**Details**

Adds `observe()` and `stateSnapshot()` to every container, and events around each construct, initialize step and dispose. Unlike `debug` and `testOverrides` it is allowed when `NODE_ENV=production`: it is meant for production. Off, the output is the output of a build without the option.

**See also**

- [Observability](/guide/observability)

## `project`

**Type**

```ts
project?: string
```

**Default**

The nearest `tsconfig.json` from the bundler root. When there is none, the nearest `deno.json` or `deno.jsonc`.

**Details**

The configuration to compile with: a tsconfig, a `deno.json` or a `deno.jsonc`. A `tsconfig.json` wins over a `deno.json`, also one in a parent folder.

With a `deno.json`, the imports are the ones Deno resolves: the import map, `jsr:` and `npm:`, with or without `node_modules`. NeoSyringe runs `deno info` for that, so Deno 2.8.3 or newer must be in the `PATH` or run the build, and a Deno run needs `--allow-run=deno`. When the `deno` of the `PATH` is not the running one, give the path of the running one to `--allow-run`. TypeScript 7.1 does not read a `deno.json`.

A relative path starts at the root of the bundler: Vite `root`, webpack and Rspack `context`, esbuild `absWorkingDir`. Rollup and Rolldown: the working directory.

Bun: a relative path starts at the working directory. Without `project`, the search for the `tsconfig.json` starts at `root` of the build config, else at the common directory of the entry points, and goes upwards.

**See also**

- [Installation](/guide/installation)

## `testOverrides`

**Type**

```ts
testOverrides?: boolean
```

**Default**

`false`

**Details**

Turns on `override()` and `clearOverrides()` in the generated container, and `overrideMany()`. A build with `NODE_ENV=production` refuses it. The flag is fixed at build time: the generated code does not read `process`.

**See also**

- [Testing](/guide/testing)

## `validation`

**Type**

```ts
validation?: 'strict' | 'compatible'
```

**Default**

`'strict'`

**Details**

**Drives only the usage check at the end of the build.** The analyzer that transforms each file stays strict, so `'compatible'` does not make a factory without `dependencies` legal. In `'compatible'`, an unknown NeoSyringe receiver is a warning and does not fail the build; in `'strict'` it is an error.

**See also**

- [Upgrading guide](/guide/upgrading)

## ts-patch transformer

With `tsc` and no bundler, add the transformer to `tsconfig.json`. It needs ts-patch and runs as a program transformer.

```json
{
  "compilerOptions": {
    "plugins": [
      { "transform": "@djodjonx/neosyringe-plugin/transformer", "transformProgram": true }
    ]
  }
}
```

The transformer reads `debug`, `testOverrides`, `observation` and `project` from its own entry, with the meaning given above. A relative `project` starts at the working directory. See [Set up with tsc and ts-patch](/guide/setup/tsc).

## TypeScript LSP plugin

Add to `tsconfig.json` for IDE error detection:

```json
{
  "compilerOptions": {
    "plugins": [
      { "name": "@djodjonx/neosyringe-lsp" }
    ]
  }
}
```

::: tip VS Code
Remember to select "Use Workspace Version" for TypeScript.
:::

See [Editor plugin](/tools/editor).
