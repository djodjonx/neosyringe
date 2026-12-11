# Set up with Vite

Add the NeoSyringe plugin to a Vite app, build it and run the result.

## Install

::: code-group

```bash [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin vite typescript
```

```bash [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin vite typescript
```

```bash [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin vite typescript
```

:::

Check the requirements on [Installation](/guide/getting-started#installation).

## Configure

<<< @/../examples/setup/vite/vite.config.ts

Vite reads TypeScript itself, so you add no other step. The plugin reads the `tsconfig.json` found from the Vite `root`.

## Scripts

<<< @/../examples/setup/vite/package.json

`start` runs `run.mjs`. The built script is made for a browser, so `run.mjs` gives Node a stub `document` before it imports the built file.

<<< @/../examples/setup/vite/run.mjs

## Build and run

```bash
npm run build
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

## Common mistakes

- The build stops with `Could not find tsconfig.json`: add a `tsconfig.json` at the root of the app, or pass `project` to the plugin.
- `npm start` finds no file: run `npm run build` first, because `run.mjs` reads `dist/assets`. A real app opens `index.html` in a browser instead.

## Next

- [Installation](/guide/getting-started#installation): requirements and the TypeScript range.
- [Plugin options](/api/configuration#plugin-options): every option of the plugin.
