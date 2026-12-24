# Set up with esbuild

Add the NeoSyringe plugin to an esbuild build script, build it and run the result.

## Install

::: code-group

```bash [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin esbuild typescript
```

```bash [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin esbuild typescript
```

```bash [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin esbuild typescript
```

:::

Check the requirements on [Installation](/guide/installation).

## Configure

<<< @/../examples/setup/esbuild/esbuild.config.js

esbuild reads TypeScript itself, so you add no other step.

Add this `tsconfig.json` at the root of the project. The file `tsc --init` writes does not fit as it is.

<<< @/../examples/setup/esbuild/tsconfig.json

Put your sources in a `src` folder, like the ones of the [Quick start](/guide/quick-start).

## Scripts

<<< @/../examples/setup/esbuild/package.json

## Build and run

```bash
npm run build
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

## Common mistakes

- `Cannot use import statement outside a module`: the script uses `import`, so `package.json` needs `"type": "module"`.
- The script names `src/main.ts` relative to the folder you run it from: run `npm run build` at the root of the project.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
