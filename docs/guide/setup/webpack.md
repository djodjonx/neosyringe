# Set up with webpack or Rspack

Add the NeoSyringe plugin to a webpack build, with `esbuild-loader` to read TypeScript.

## Install

::: code-group

```bash [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin webpack esbuild-loader esbuild typescript
```

```bash [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin webpack esbuild-loader esbuild typescript
```

```bash [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin webpack esbuild-loader esbuild typescript
```

:::

Check the requirements on [Installation](/guide/installation).

## Configure

<<< @/../examples/setup/webpack/webpack.config.js

`ts-loader` with `transpileOnly: true` also works in place of `esbuild-loader`. Its major follows your TypeScript version:

```bash
npm install -D ts-loader@9    # TypeScript 5.9 and 6.0
npm install -D ts-loader@10   # TypeScript 7.1
```

Add this `tsconfig.json` at the root of the project.

<<< @/../examples/setup/webpack/tsconfig.json

Put your sources in a `src` folder, like the ones of the [Quick start](/guide/quick-start).

## Scripts

<<< @/../examples/setup/webpack/package.json

`build.js` runs webpack through its Node API, so you need no `webpack-cli`.

<<< @/../examples/setup/webpack/build.js

## Build and run

```bash
npm run build
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

## Rspack

Rspack reads TypeScript with its built-in `builtin:swc-loader`, and `@rspack/core` is the only package to install besides the plugin. The `tsconfig.json` and the `src` folder stay the same.

```bash
npm install -D @djodjonx/neosyringe-plugin @rspack/core typescript
```

<<< @/../examples/setup/rspack/rspack.config.js

<<< @/../examples/setup/rspack/package.json

<<< @/../examples/setup/rspack/build.js

## Common mistakes

- A build script that reads only the `error` of the callback misses a wrong container or `resolve` call. It is an error of the compilation: read `stats.hasErrors()` too, as `build.js` does. In watch mode the process goes on, and the error leaves at the next good build.
- A build with no TypeScript loader fails: NeoSyringe needs a step that reads TypeScript after it. Keep the loader of `rules`.
- Both configs are CommonJS files, so `package.json` has no `"type": "module"`.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
