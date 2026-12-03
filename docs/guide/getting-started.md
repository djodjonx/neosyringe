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

TypeScript 7 is not supported (checked on typescript 7.0.2 on 2026-12-03, [report](../release/typescript-7)). If your template installs TypeScript 7, install TypeScript 6 first: `npm install -D typescript@~6.0.3`.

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
- `typescript` `~5.9.3 || ~6.0.3` — the versions the release is qualified with (`packages/unplugin/package.json:40`, `docs/release/compatibility.md`). Outside it, the build, the ts-patch transformer and `neosyringe-check` stop with `NEO_TYPESCRIPT_UNSUPPORTED` (`packages/unplugin/src/index.ts:205`, `packages/unplugin/src/transformer.ts:62`, `packages/cli/src/index.ts:100`). The editor adds one diagnostic and keeps working (`packages/lsp/src/index.ts:32`). `neosyringe-check doctor` reports a `typescript` error and does not print that code (`packages/cli/src/doctor.ts:205`). A pre-release is a warning: the build warns once and continues (`packages/unplugin/src/index.ts:208`), and `neosyringe-check` prints one warning on stderr and continues (`packages/cli/src/index.ts:110`). <Badge type="tip" text="main only" />
- `unplugin` (required for build plugin)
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
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default {
  plugins: [neoSyringePlugin.rollup()]
};
```

```javascript [Webpack]
// webpack.config.js
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
  plugins: [neoSyringePlugin.webpack()]
};
```

```javascript [Rspack]
// rspack.config.js
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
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

::: details ts-patch setup
Install ts-patch and add a `prepare` script so it patches TypeScript automatically after `npm/pnpm install`. The ts-patch major follows the TypeScript line (`scripts/ci/lib/typescript-pairing.mjs:5-8`): ts-patch 3 with TypeScript 5.9, ts-patch 4 with TypeScript 6. ts-patch 4 refuses TypeScript 5.9 (`scripts/ci/consumer-dist.mjs:1083-1098`), and its own `engines` field asks for Node 22.15 or later.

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
    "prepare": "ts-patch install -s"
  }
}
```

`tsc` and any tool that delegates to it (NestJS CLI's `nest build`, `ts-node`, etc.) will then pick up the transformer automatically.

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

```typescript
// services/logger.ts
export interface ILogger {
  log(msg: string): void;
}

export class ConsoleLogger implements ILogger {
  log(msg: string) {
    console.log(`[LOG] ${msg}`);
  }
}
```

```typescript
// services/user.service.ts
import type { ILogger } from './logger';

export class UserService {
  constructor(private logger: ILogger) {}

  createUser(name: string) {
    this.logger.log(`Creating user: ${name}`);
    return { id: crypto.randomUUID(), name };
  }
}
```

### Step 2: Configure the Container

::: tip Best Practice
Put your container configuration in a **dedicated file** (e.g., `container.ts`). The plugin replaces the entire file content with generated code.
:::

```typescript
// container.ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { ILogger, ConsoleLogger } from './services/logger';
import { UserService } from './services/user.service';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    // Bind interface to implementation
    { token: useInterface<ILogger>(), provider: ConsoleLogger },
    
    // Autowire class (dependencies resolved automatically)
    { token: UserService }
  ]
});
```

### Step 3: Use the Container

```typescript
// main.ts
import { container } from './container';
import { UserService } from './services/user.service';

// Resolve with full type safety - no type assertions!
const userService = container.resolve(UserService);
// Type: UserService ✅ (automatically inferred)

const user = userService.createUser('John Doe');
// Full auto-completion available!

console.log(user); // { id: 'xxx-xxx', name: 'John Doe' }
```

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

## Development Mode

The plugin tells each bundler which files a container was computed from. The Vite 6+ dev server re-transforms that container after one of those files changes, with HMR on or off.

## What's Next?

- [Basic Usage](/guide/basic-usage) - Learn all injection types
- [Lifecycle](/guide/lifecycle) - Singleton vs Transient
- [Scoped Injections](/guide/scoped-injections) - Override parent tokens
- [IDE Plugin](/guide/ide-plugin) - The same analysis as the build, in your editor

