# Use TypeScript alone

Build with TypeScript alone, with no bundler: ts-patch on TypeScript 5.9 and 6, `neosyringe-check build` on 7.1.

## Install

The ts-patch major follows the TypeScript line. ts-patch 4 refuses TypeScript 5.9.

::: code-group

```bash [TypeScript 5.9]
pnpm add @djodjonx/neosyringe
pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli typescript@~5.9.3
```

```bash [TypeScript 6]
# Node 22.15 or later
pnpm add @djodjonx/neosyringe
pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli typescript@~6.0.3
```

```bash [TypeScript 7.1]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli typescript@~7.1.2
```

:::

Check the requirements on [Installation](/guide/installation).

## Configure

<<< @/../examples/setup/tsc/tsconfig.json

## Scripts

`build` runs the guard before `tsc`, on TypeScript 5.9 and 6. `build:ts7` runs `neosyringe-check build`, on 7.1. After each install, `prepare` patches TypeScript 5.9 and 6, and skips TypeScript 7.

<<< @/../examples/setup/tsc/package.json

<<< @/../examples/setup/tsc/prepare.mjs

## Build and run

Run `prepare` once: the scripts came after the install.

```bash
npm run prepare
npm run build      # TypeScript 5.9 and 6
npm run build:ts7  # TypeScript 7.1
npm start
```

The last command prints `[LOG] Creating user: John Doe`.

| Command | TypeScript 5.9 | TypeScript 6.0 | TypeScript 7.1 |
|---|---|---|---|
| `npm run build` | builds | builds | refused |
| `npm run build:ts7` | refused | refused | builds |
| `tsc` | builds | builds | broken: exit 0, the program throws |

A type error names your file, line and column, with `tsc` and with `neosyringe-check build`. An error in the code generated for a container has no line in your source: it is at the `defineBuilderConfig` call of that container, and says so.

The imports the build adds to a file follow yours: `./logger.js` or `./logger`. With no relative import, they follow `moduleResolution`.

The CLI, the bundler plugin, Vitest and the editor also work on the patched TypeScript.

## Common mistakes

- On TypeScript 5.9 and 6, run `npm run build`, not a bare `tsc`. `neosyringe-tsc-guard` stops the build on a TypeScript outside the supported range.
- On TypeScript 7, `tsc` is a native program that never loads the transformer, so a bare `tsc` still exits 0 and emits a program that throws `useInterface<T>() called at runtime`. Run `npm run build:ts7`.
- Set `rootDir` in the tsconfig: TypeScript 7 no longer infers it, so the output would move under `dist/src`.
- A container error stops `tsc` with exit 1, and no file is written. Plugin 0.9.0 left stale files after the fix with `incremental`: delete the `.tsbuildinfo` once.
- A container error stops `neosyringe-check build` with the report of `neosyringe-check`, and nothing is written.
- A wrong scope value stops `tsc` and `neosyringe-check build`. See [the rules](/api/container#on-the-program-the-plugin-rewrites).

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
