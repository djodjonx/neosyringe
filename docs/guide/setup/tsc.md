# Use TypeScript alone

Build with TypeScript alone, with no bundler: ts-patch on TypeScript 5.9 and 6, `neosyringe-check build` on 7.1.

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

```bash [TypeScript 7.1]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-cli typescript@~7.1.2
```

:::

Check the requirements on [Installation](/guide/installation).

## Configure

<<< @/../examples/setup/tsc/tsconfig.json

## Scripts

`build` runs `neosyringe-check build` on TypeScript 7.1. `prepare` patches TypeScript after each install, and `build:ts-patch` runs the guard before `tsc`, on 5.9 and 6.

<<< @/../examples/setup/tsc/package.json

## Build and run

```bash
npm run build           # TypeScript 7.1
npm run build:ts-patch  # TypeScript 5.9 and 6
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

## Common mistakes

- On TypeScript 5.9 and 6, run `npm run build:ts-patch`, not a bare `tsc`. `neosyringe-tsc-guard` stops the build on a TypeScript outside the supported range.
- On TypeScript 7, `tsc` is a native program that never loads the transformer, so a bare `tsc` still exits 0 and emits a program that throws `defineBuilderConfig() called at runtime`. Run `npm run build`.
- Set `rootDir` in the tsconfig: TypeScript 7 no longer infers it, so the output would move under `dist/src`.
- A container error stops `neosyringe-check build` with the report of `neosyringe-check`, and nothing is written.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
