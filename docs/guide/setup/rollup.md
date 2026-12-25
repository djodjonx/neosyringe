# Set up with Rollup or Rolldown

Add the NeoSyringe plugin to a Rollup build, with `rollup-plugin-esbuild` to read TypeScript.

## Install

::: code-group

```bash [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin rollup rollup-plugin-esbuild esbuild typescript
```

```bash [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin rollup rollup-plugin-esbuild esbuild typescript
```

```bash [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin rollup rollup-plugin-esbuild esbuild typescript
```

:::

Check the requirements on [Installation](/guide/installation).

## Configure

<<< @/../examples/setup/rollup/rollup.config.js

Rollup reads no TypeScript on its own, and NeoSyringe runs before the esbuild plugin: keep the NeoSyringe plugin first.

Add this `tsconfig.json` at the root of the project. The file `tsc --init` writes does not fit as it is.

<<< @/../examples/setup/rollup/tsconfig.json

Put your sources in a `src` folder, like the ones of the [Quick start](/guide/quick-start).

## Scripts

<<< @/../examples/setup/rollup/package.json

## Build and run

```bash
npm run build
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

## Rolldown

Rolldown reads TypeScript itself: install it and keep the plugin alone in `plugins`. The `tsconfig.json` and the `src` folder stay the same.

```bash
npm install -D @djodjonx/neosyringe-plugin rolldown typescript
```

<<< @/../examples/setup/rolldown/rolldown.config.js

<<< @/../examples/setup/rolldown/package.json

## Common mistakes

- `@rollup/plugin-typescript` compiles files before NeoSyringe can read them. The build stops with `NEO_BUNDLER_UNSUPPORTED`, listed in the [error reference](/api/errors). Use `rollup-plugin-esbuild` instead.
- Put the NeoSyringe plugin before `esbuild()` in `plugins`, so NeoSyringe reads the types.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
