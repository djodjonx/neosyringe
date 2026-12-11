# Use TypeScript alone

Run NeoSyringe from `tsc` with ts-patch, with no bundler.

## Install

The ts-patch major follows the TypeScript line. ts-patch 4 refuses TypeScript 5.9.

::: code-group

```bash [TypeScript 5.9]
pnpm add @djodjonx/neosyringe
pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin typescript
```

```bash [TypeScript 6]
# Node 22.15 or later
pnpm add @djodjonx/neosyringe
pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin typescript
```

:::

Check the requirements on [Installation](/guide/getting-started#installation).

## Configure

<<< @/../examples/setup/tsc/tsconfig.json

## Scripts

`prepare` patches TypeScript after each install. The guard runs before `tsc`.

<<< @/../examples/setup/tsc/package.json

## Build and run

```bash
npm run build
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

## Common mistakes

- Run `npm run build`, not a bare `tsc`. `neosyringe-tsc-guard` stops the build on a TypeScript outside the supported range.
- On TypeScript 7, `tsc` is a native program that never loads the transformer, so a bare `tsc` still exits 0 and emits a program that throws `defineBuilderConfig() called at runtime`.

## Next

- [Installation](/guide/getting-started#installation): requirements and the TypeScript range.
- [Plugin options](/api/configuration#plugin-options): every option of the plugin.
