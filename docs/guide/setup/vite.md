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

Check the requirements on [Installation](/guide/installation).

## Configure

<<< @/../examples/setup/vite/vite.config.ts

Vite reads TypeScript itself, so you add no other step. The plugin reads the `tsconfig.json` found from the Vite `root`.

In a Vue component, `useInterface` works in a `lang="ts"` or `lang="tsx"` script. The production build checks a resolve call in a component; the dev server and the CLI do not. Put the call in a TypeScript module.

Add this `tsconfig.json` at the root of the app. The file `tsc --init` writes does not fit as it is.

<<< @/../examples/setup/vite/tsconfig.json

Put your sources in a `src` folder, like the ones of the [Quick start](/guide/quick-start). Vite starts from this `index.html`, at the root too.

<<< @/../examples/setup/vite/index.html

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
- The build stops with `NEO_PROJECT_REFERENCES_UNSUPPORTED`: the root `tsconfig.json` only holds references, as in the React and Vue templates of Vite. Keep it and pass `project: 'tsconfig.app.json'` to the plugin.
- `npm start` finds no file: run `npm run build` first, because `run.mjs` reads `dist/assets`. A real app opens `index.html` in a browser instead.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
