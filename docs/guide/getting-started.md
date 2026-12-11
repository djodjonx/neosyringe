# Getting Started

This guide will help you install NeoSyringe and create your first container in 5 minutes.

## Package Overview

NeoSyringe is split across three packages — you'll only ever install and import from the first two:

| Package | What it's for | You import from it? |
|---|---|---|
| `@djodjonx/neosyringe` | Runtime API: `defineBuilderConfig`, `useInterface`, `useProperty`, types (`Container`, `BuilderConfig`, ...) | ✅ Yes — this is what your application code imports |
| `@djodjonx/neosyringe-plugin` | Build integration: the Vite/Rollup/Webpack/esbuild plugin, and the `tsc`/ts-patch transformer | ✅ Yes — only in your build config (`vite.config.ts`, `tsconfig.json`, ...) |
| `@djodjonx/neosyringe-core` | Internal analyzer + code generator shared by the plugin, the [LSP](./ide-plugin.md), and the [CLI](./cli.md) | ❌ No — this is an implementation detail. You should never need to `import` from it directly; if you find yourself doing so, something is probably better solved another way. |

## Installation

TypeScript 7 is not supported (checked on typescript 7.0.2 on 2026-12-03, [report](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md)). If your template installs TypeScript 7, install TypeScript 6 first: `npm install -D typescript@~6.0.3`.

::: code-group

```bash [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin
```

```bash [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin
```

```bash [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin
```

:::

::: info Peer Dependencies
- `typescript` `~5.9.3 || ~6.0.3` — the versions the release is qualified with (`packages/unplugin/package.json:41`, `contributing/release/compatibility.md`). Outside it, the build, the ts-patch transformer and `neosyringe-check` stop with `NEO_TYPESCRIPT_UNSUPPORTED` (`packages/unplugin/src/index.ts:205`, `packages/unplugin/src/transformer.ts:62`, `packages/cli/src/index.ts:100`). The editor adds one diagnostic and keeps working (`packages/lsp/src/index.ts:32`). `neosyringe-check doctor` reports a `typescript` error and does not print that code (`packages/cli/src/doctor.ts:205`). A pre-release is a warning: the build warns once and continues (`packages/unplugin/src/index.ts:208`), and `neosyringe-check` prints one warning on stderr and continues (`packages/cli/src/index.ts:110`). <Badge type="tip" text="main only" />
- No other peer to install. `unplugin` is a dependency of the plugin and comes with it (`packages/unplugin/package.json:37`). `ts-patch` is an optional peer, only for the `tsc` route below (`packages/unplugin/package.json:40`, `packages/unplugin/package.json:43-47`).
:::

::: warning A tsconfig.json is required
The plugin reads your compiler options from a `tsconfig.json`: the one its `project` option names (`packages/unplugin/src/index.ts:48`), or else the one TypeScript finds from the project root, the Vite `root` for Vite (`packages/unplugin/src/index.ts:133`, `packages/unplugin/src/index.ts:417`, `packages/core/src/resolveProjectConfig.ts:19-21`). Without one, the build of a container file stops with this error (`packages/core/src/resolveProjectConfig.ts:22-25`):

```text
[NeoSyringe] Could not find tsconfig.json in <project root>. Pass project to select a tsconfig.
```
:::

## Configure Your Build

NeoSyringe works with all major bundlers via `unplugin`, or directly with `tsc` via ts-patch — no bundler required.

::: code-group

```typescript [Vite]
// vite.config.ts
import { defineConfig } from 'vite';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default defineConfig({
  plugins: [neoSyringePlugin.vite()]
});
```

```typescript [Rollup]
// rollup.config.js
import esbuild from 'rollup-plugin-esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default {
  input: 'src/main.ts',
  output: {
    file: 'dist/bundle.js',
    format: 'esm'
  },
  plugins: [neoSyringePlugin.rollup(), esbuild()]
};
```

```javascript [Webpack]
// webpack.config.js
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
  resolve: { extensions: ['.ts', '.js'] },
  module: {
    rules: [{ test: /\.ts$/, loader: 'esbuild-loader' }]
  },
  plugins: [neoSyringePlugin.webpack()]
};
```

```javascript [Rspack]
// rspack.config.js
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
  resolve: { extensions: ['.ts', '.js'] },
  module: {
    rules: [{ test: /\.ts$/, loader: 'builtin:swc-loader', options: { jsc: { parser: { syntax: 'typescript' } } } }]
  },
  plugins: [neoSyringePlugin.rspack()]
};
```

```typescript [esbuild]
// esbuild.config.js
import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

await esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  outfile: 'dist/out.js',
  format: 'esm',
  platform: 'node',
  plugins: [neoSyringePlugin.esbuild()]
});
```

```json [tsc + ts-patch]
// tsconfig.json — no bundler needed, works with plain tsc
{
  "compilerOptions": {
    "plugins": [
      { "transform": "@djodjonx/neosyringe-plugin/transformer", "transformProgram": true }
    ]
  }
}
```

:::

Each bundler needs a step that reads TypeScript, and NeoSyringe runs before it. Vite has one. Rollup uses `rollup-plugin-esbuild` (`npm install -D rollup-plugin-esbuild esbuild`), webpack uses `esbuild-loader` (`npm install -D esbuild-loader`; `ts-loader` with `transpileOnly: true` also works), and Rspack uses its built-in `builtin:swc-loader`. Put `neoSyringePlugin.rollup()` before `esbuild()`. `@rollup/plugin-typescript` compiles files before NeoSyringe can read them: the build stops with `NEO_BUNDLER_UNSUPPORTED`.

::: details ts-patch setup
Install ts-patch, add a `prepare` script so it patches TypeScript automatically after `npm/pnpm install`, and put `neosyringe-tsc-guard` before `tsc` in your `build` script. The ts-patch major follows the TypeScript line (`scripts/ci/lib/typescript-pairing.mjs:5-8`): ts-patch 3 with TypeScript 5.9, ts-patch 4 with TypeScript 6. ts-patch 4 refuses TypeScript 5.9 (`scripts/ci/consumer-dist.mjs:1312-1333`), and its own `engines` field asks for Node 22.15 or later.

```bash
# TypeScript 5.9
pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin
# TypeScript 6 (Node 22.15 or later)
pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin
```

```json
// package.json
{
  "scripts": {
    "prepare": "ts-patch install -s",
    "build": "neosyringe-tsc-guard && tsc"
  }
}
```

`tsc` and any tool that delegates to it (NestJS CLI's `nest build`, `ts-node`, etc.) will then pick up the transformer automatically.

Run `npm run build`, not a bare `tsc`. `neosyringe-tsc-guard` reads the installed TypeScript and exits 1 with `NEO_TYPESCRIPT_UNSUPPORTED` outside `~5.9.3 || ~6.0.3` (`packages/unplugin/src/tscGuard.ts:15`, `packages/unplugin/package.json:10-12`). A pre-release prints one warning and the build continues (`packages/unplugin/src/tscGuard.ts:16-20`). On TypeScript 7, `tsc` is a native executable that never loads the transformer, so a bare `tsc` and any command that skips the `build` script still exit 0 and emit a program that throws `defineBuilderConfig() called at runtime` (`scripts/ci/consumer-dist.mjs:1250-1258`).

**Interface tokens on ts-patch.** On the program the transformer builds, an interface or property token is written `"id" as string & { __brand: 'InterfaceToken'; __type: X }`. The checker sees the interface type, so the factory of an interface token is checked as the one of a class token, and a factory annotated with the public `FactoryContext` can call `ctx.resolve(useInterface<X>())`. The emitted JavaScript is the same string `"id"`. No string overload exists and no public type was loosened.
:::

::: details NestJS 12+ with the Rspack builder
NestJS v12 deprecated its webpack builder in favor of Rspack (the default for monorepos, and available via `--builder rspack` otherwise). Point Nest at a custom Rspack config the same way you'd customize its webpack one — merge `neoSyringePlugin.rspack()` into the `plugins` array Nest already builds, rather than replacing the config outright:

```javascript
// rspack.config.js
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = function (options, rspack) {
  return {
    ...options,
    plugins: [...options.plugins, neoSyringePlugin.rspack()],
  };
};
```

Verified end-to-end against a real Rspack build (`@rspack/core`) outside of Nest specifically — Nest's own CLI wiring (the exact `nest-cli.json` field name and CLI flag for a custom Rspack config path) can differ across versions, so check [NestJS's own Rspack builder docs](https://docs.nestjs.com) for the current option name in your version.
:::

## Create Your First Container

### Step 1: Define Your Services

Create pure TypeScript classes and interfaces. **No decorators needed!**

<<< @/../examples/getting-started/services/logger.ts#logger

<<< @/../examples/getting-started/services/user.service.ts#user-service

The service declares its field and assigns it in the constructor. A constructor parameter property (`constructor(private logger: ILogger) {}`) works with NeoSyringe too (`tests/e2e/generated-code.test.ts:548`), but the Vite TypeScript template sets `erasableSyntaxOnly`, which forbids it.

### Step 2: Configure the Container

::: tip Best Practice
Put your container configuration in a **dedicated file** (e.g., `container.ts`). The plugin replaces the `defineBuilderConfig(...)` call with generated code and keeps the rest of the file ([How It Works](./generated-code.md#what-ends-up-in-your-build)): `main.ts` still imports `container` from it, and the built bundle runs (`tests/e2e/getting-started.test.ts:164-172`).
:::

<<< @/../examples/getting-started/container.ts#container

`ILogger` is an interface, so it is imported with `type`. The Vite TypeScript template sets `verbatimModuleSyntax`, and a plain import of a type fails with `TS1484`.

### Step 3: Use the Container

<<< @/../examples/getting-started/main.ts#main

::: tip Type Safety
The `resolve()` method automatically infers the return type from the token. No manual type assertions needed!
:::

## Project Structure

Recommended project structure:

```
src/
├── container.ts          # ✅ Container configuration
├── services/
│   ├── logger.ts         # Pure service
│   └── user.service.ts   # Pure service
└── main.ts               # Application entry
```

::: tip Tree Shaking
Import services directly instead of using barrel exports (`index.ts`) for better tree shaking in client-side code.
:::

## Calling `resolve`

Call `resolve` on the const from `defineBuilderConfig` or on its `createScope()` result: [Where the build checks `resolve`](/guide/basic-usage#where-the-build-checks-resolve) lists the receivers the build follows and the ones it cannot.

## Development Mode

The plugin tells each bundler which files a container was computed from. The Vite 6+ dev server re-transforms that container after one of those files changes, with HMR on or off.

## What's Next?

- [Basic Usage](/guide/basic-usage) - Learn all injection types
- [Lifecycle](/guide/lifecycle) - Singleton vs Transient
- [Scoped Injections](/guide/scoped-injections) - Override parent tokens
- [IDE Plugin](/guide/ide-plugin) - The same analysis as the build, in your editor

