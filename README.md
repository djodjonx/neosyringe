<p align="center">
  <img src="https://raw.githubusercontent.com/djodjonx/neosyringe/main/logo/logo.png" alt="NeoSyringe" width="200">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@djodjonx/neosyringe"><img src="https://img.shields.io/npm/v/@djodjonx/neosyringe.svg?style=flat-square" alt="npm version"></a>
  <a href="https://github.com/djodjonx/neosyringe/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/djodjonx/neosyringe/ci.yml?style=flat-square&label=tests" alt="Tests"></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9%20%7C%206.0%20%7C%207.1-blue.svg?style=flat-square" alt="TypeScript"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square" alt="License: MIT"></a>
  <a href="https://djodjonx.github.io/neosyringe/"><img src="https://img.shields.io/badge/docs-VitePress-0d9488.svg?style=flat-square" alt="Documentation"></a>
</p>

<h1 align="center">Compile-Time Dependency Injection</h1>

<p align="center">
  <strong>NeoSyringe</strong> shifts DI resolution from <strong>Runtime</strong> to <strong>Build-Time</strong>.<br>
  No reflection, no decorators, just pure TypeScript.
</p>

<p align="center">
  <a href="https://djodjonx.github.io/neosyringe/"><strong>📚 Read the Documentation →</strong></a>
</p>

<p align="center">
  <a href="https://djodjonx.github.io/neosyringe/guide/quick-start">Getting Started</a> •
  <a href="https://djodjonx.github.io/neosyringe/guide/">Why NeoSyringe?</a> •
  <a href="https://djodjonx.github.io/neosyringe/api/types">API Reference</a>
</p>

---

## ✨ Features

- **IDE Plugin** - The same analysis as the build, with **all errors shown at once**, precise error positioning
- **Use Interfaces as Tokens** - `useInterface<ILogger>()` without manual Symbols
- **Generated Containers** - Resolution is decided at build time. Full or minimal profile; sizes are measured, never promised (see the Profiles guide)
- **Compile-Time Safety** - Missing dependencies, cycles, and duplicates detected in your IDE
- **Pure Classes** - No decorators, no DI imports in your business code
- **Comprehensive Validation** - Validates across parent containers, extends, and partialConfigs
- **Gradual Migration** - Bridge existing containers (tsyringe, InversifyJS)
- **CI Validation** - CLI to verify your dependency graph
- **Graph Visualization** - Interactive dependency graph via CLI export, Vite devtools, or VSCode extension
- **ts-patch support** - Works with plain `tsc`, no bundler required

See [production support boundaries](https://djodjonx.github.io/neosyringe/recipes/production) for workspace layouts and platform qualification.

## 📦 Installation

Requires Node.js 22.12 or later. A `tsconfig.json` is required. Requires TypeScript `~5.9.3 || ~6.0.3 || ~7.1.2`. TypeScript 7.0 is not supported, nor is any other TypeScript 7 version outside `~7.1.2` ([status](https://github.com/djodjonx/neosyringe/blob/main/contributing/release/typescript-7.md)): on a TypeScript 7.0 template, run `npm install -D typescript@~6.0.3` first.

```bash
# npm
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin

# pnpm
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin
```

## 🚀 Quick Example

Pure TypeScript classes, no decorators.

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
  private logger: ILogger;

  constructor(logger: ILogger) {
    this.logger = logger;
  }

  createUser(name: string) {
    this.logger.log(`Creating user: ${name}`);
    return { id: crypto.randomUUID(), name };
  }
}
```

```typescript
// container.ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { type ILogger, ConsoleLogger } from './services/logger';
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

At build time, the plugin replaces `defineBuilderConfig(...)` with a generated container. No decorators, no reflection.

## 🧪 Live Examples

| Example | |
|---------|--|
| Nuxt 4 — DDD | [![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz_small.svg)](https://stackblitz.com/github/djodjonx/neosyringe/tree/main/examples/nuxt) |
| NestJS — REST API | [![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz_small.svg)](https://stackblitz.com/github/djodjonx/neosyringe/tree/main/examples/nestjs) |

## 📖 Documentation

For complete documentation, visit **[djodjonx.github.io/neosyringe](https://djodjonx.github.io/neosyringe/)**

No network access (offline, sandboxed CI, agent environments)? `@djodjonx/neosyringe` ships a condensed **[USAGE.md](https://github.com/djodjonx/neosyringe/blob/main/packages/neosyringe/USAGE.md)** inside the npm package itself — check `node_modules/@djodjonx/neosyringe/USAGE.md` for setup, key gotchas, and an error-text-to-fix troubleshooting table.

| Topic | Description |
|-------|-------------|
| [Getting Started](https://djodjonx.github.io/neosyringe/guide/quick-start) | Installation and first container |
| [Why NeoSyringe?](https://djodjonx.github.io/neosyringe/guide/) | Comparison with traditional DI |
| [Injection Types](https://djodjonx.github.io/neosyringe/guide/registering) | Classes, interfaces, factories, primitives |
| [Lifecycle](https://djodjonx.github.io/neosyringe/guide/lifecycle) | Singleton vs transient |
| [Multiple Containers](https://djodjonx.github.io/neosyringe/guide/multi-containers) | Organize multiple containers per file |
| [Scoped Injections](https://djodjonx.github.io/neosyringe/guide/parent-container) | Override parent container tokens |
| [Parent Container](https://djodjonx.github.io/neosyringe/guide/parent-container) | SharedKernel architecture |
| [Legacy Migration](https://djodjonx.github.io/neosyringe/guide/migrate-from-other-di) | Bridge tsyringe, InversifyJS |
| [Migrating to Strict Contracts](https://djodjonx.github.io/neosyringe/guide/upgrading) | Before/after for factories, overrides, destroy |
| [States, Scopes and Ownership](https://djodjonx.github.io/neosyringe/guide/container-states) | Who closes what, factory limits |
| [From Open to Closed](https://djodjonx.github.io/neosyringe/guide/profiles) | Roots, eager, multi, parent boundaries |
| [Profiles and Capabilities](https://djodjonx.github.io/neosyringe/guide/profiles) | Full and minimal, measured sizes |
| [Alternatives](https://djodjonx.github.io/neosyringe/guide/comparison) | Documented capabilities, dated and sourced |
| [Generated Code](https://djodjonx.github.io/neosyringe/guide/how-it-works) | What the compiler produces |
| [CLI Validator](https://djodjonx.github.io/neosyringe/tools/cli) | Validate in CI/CD |
| [IDE Plugin](https://djodjonx.github.io/neosyringe/tools/editor) | The same analysis as the build, in your editor |
| [API Reference](https://djodjonx.github.io/neosyringe/api/types) | Types and functions |

## 🔧 Build Plugin Setup

<details>
<summary><strong>Vite</strong></summary>

```typescript
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default defineConfig({
  plugins: [neoSyringePlugin.vite()]
});
```
</details>

<details>
<summary><strong>Rollup</strong></summary>

```typescript
import esbuild from 'rollup-plugin-esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default {
  plugins: [neoSyringePlugin.rollup(), esbuild()]
};
```
</details>

<details>
<summary><strong>Webpack</strong></summary>

```javascript
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
  resolve: { extensions: ['.ts', '.js'] },
  module: {
    rules: [{ test: /\.ts$/, loader: 'esbuild-loader' }]
  },
  plugins: [neoSyringePlugin.webpack()]
};
```
</details>

<details>
<summary><strong>Rspack</strong></summary>

```javascript
const { neoSyringePlugin } = require('@djodjonx/neosyringe-plugin');

module.exports = {
  resolve: { extensions: ['.ts', '.js'] },
  module: {
    rules: [{ test: /\.ts$/, loader: 'builtin:swc-loader', options: { jsc: { parser: { syntax: 'typescript' } } } }]
  },
  plugins: [neoSyringePlugin.rspack()]
};
```

Start with the [Getting Started guide](https://djodjonx.github.io/neosyringe/guide/quick-start). The full Rspack setup is on [Set up with Rspack](https://djodjonx.github.io/neosyringe/guide/setup/webpack#rspack). For a NestJS app compiled with `nest build`, follow the [NestJS recipe](https://djodjonx.github.io/neosyringe/recipes/nestjs): it uses ts-patch, not Rspack.
</details>

<details>
<summary><strong>TypeScript compiler (ts-patch) — no bundler needed</strong></summary>

Install ts-patch and add the transformer to your `tsconfig.json`. Use ts-patch 3 with TypeScript 5.9, and ts-patch 4 with TypeScript 6 (Node 22.15 or later; ts-patch 4 refuses TypeScript 5.9). TypeScript 7.1 takes no ts-patch:

```bash
pnpm add -D ts-patch@3 @djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli typescript@~5.9.3  # TypeScript 5.9
pnpm add -D ts-patch@4 @djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli typescript@~6.0.3  # TypeScript 6
pnpm add -D @djodjonx/neosyringe-plugin @djodjonx/neosyringe-cli typescript@~7.1.2             # TypeScript 7.1
```

```json
{
  "compilerOptions": {
    "plugins": [
      { "transform": "@djodjonx/neosyringe-plugin/transformer", "transformProgram": true }
    ]
  }
}
```

Add to `package.json` scripts so ts-patch patches TypeScript on install, and so `neosyringe-tsc-guard` stops the build on a TypeScript outside the supported range, or on one that ts-patch has not patched:

```json
{
  "scripts": {
    "prepare": "ts-patch install -s",
    "build": "neosyringe-tsc-guard && tsc"
  }
}
```

`tsc` (and any CLI that uses it, like `nest build`) will then run the NeoSyringe transformer automatically. Run `npm run build`, not a bare `tsc`: on TypeScript 7, `tsc` is native and loads no transformer, so only the guard stops the build with `NEO_TYPESCRIPT_UNSUPPORTED`. On TypeScript 7.1, add no `prepare` script: build with `neosyringe-check build`, from `@djodjonx/neosyringe-cli`, as `npm run build:ts7`:

```json
{ "scripts": { "build:ts7": "neosyringe-check build" } }
```
</details>

## 🛡️ IDE Support

The tsserver plugin does not load on TypeScript 7. Use the [VS Code extension](https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension) there: it reads the workspace TypeScript and shows the same errors in the Problems panel.

Get **the same analysis as the build** in your editor. It runs on each TypeScript program update; no latency is promised: the editor plugin has no latency measurement (the nearest one, of the build plugin's incremental session, is in [the benchmarks](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/G04-incremental-session.md)):

```bash
pnpm add -D @djodjonx/neosyringe-lsp
```

```json
{
  "compilerOptions": {
    "plugins": [
      { "name": "@djodjonx/neosyringe-lsp" }
    ]
  }
}
```

**What you get**:
- ✅ **All missing dependencies** shown at once (not just the first error)
- ✅ **Precise error positioning** on the exact token with the problem
- ✅ **Clean error messages** without internal hash IDs
- ✅ **Cross-file validation** works correctly with imported services
- ✅ **Context-aware** validates across parent containers and extends

See [IDE Plugin Guide](https://djodjonx.github.io/neosyringe/tools/editor) for setup details.

## 🔍 CLI Validator

Validate your dependency graph in CI/CD:

```bash
pnpm add -D @djodjonx/neosyringe-cli
npx neosyringe-check
# or specify a custom tsconfig:
npx neosyringe-check --project tsconfig.build.json
```

See [CLI Guide](https://djodjonx.github.io/neosyringe/tools/cli) for all options.

## 📄 License

MIT
