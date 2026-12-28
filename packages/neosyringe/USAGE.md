# NeoSyringe — Offline Usage Guide

Condensed reference bundled with the npm package, for offline/sandboxed environments
without access to the full docs at <https://djodjonx.github.io/neosyringe/>.

## Packages

| Package | What it's for | Import from it? |
|---|---|---|
| `@djodjonx/neosyringe` | Runtime API: `defineBuilderConfig`, `useInterface`, `useProperty`, types | Yes — your application code |
| `@djodjonx/neosyringe-plugin` | Build integration (Vite/Rollup/Webpack/esbuild/Rspack plugin, `tsc`/ts-patch transformer) | Yes — build config only |
| `@djodjonx/neosyringe-core` | Internal analyzer/generator, shared by the plugin, LSP, and CLI | No — implementation detail |

## Minimal Setup

```bash
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin
```

```typescript
// vite.config.ts (or rollup.config.js / webpack.config.js / rspack.config.js / esbuild build script)
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default {
  plugins: [neoSyringePlugin.vite()], // .rollup() / .webpack() / .esbuild() / .rspack()
};
```

TypeScript `~5.9.3 || ~6.0.3 || ~7.1.2` is supported. TypeScript 7.0 is not supported. Every route needs a `tsconfig.json`: the plugin reads your compiler options from it, and the build of a container file stops without one.

No bundler? On TypeScript 5.9 and 6.0, use ts-patch with the `tsconfig.json` snippet below, and build with `neosyringe-tsc-guard && tsc`. On TypeScript 7.1, `tsc` loads no transformer: build with `neosyringe-check build`, from `@djodjonx/neosyringe-cli`.

```json
// tsconfig.json (ts-patch, no bundler required)
{
  "compilerOptions": {
    "plugins": [
      { "transform": "@djodjonx/neosyringe-plugin/transformer", "transformProgram": true }
    ]
  }
}
```

## Your First Container

Import an interface with `type`, and assign constructor parameters to declared fields: the Vite TypeScript template sets `verbatimModuleSyntax` and `erasableSyntaxOnly`.

In `container.ts`, a bare `return defineBuilderConfig(...)` is NOT supported (see "Key Facts" below); assign to a const first.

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

## Lifecycle of a Container

```typescript
// A graph with an async factory: initialize before the first resolve.
await container.initialize();
const userService = container.resolve(UserService);

// A scope: a new container with the same recipes and the same parents, and empty caches.
const scope = container.createScope();
await scope.initialize(); // only needed when the graph has async work
// ... use scope.resolve(...)
await scope.destroy();

// At shutdown: dispose the services the container owns.
await container.destroy();
```

## Key Facts (easy to get wrong)

- **`useInterface<T>()` token identity is by type declaration, not call site.** Calling it for the same interface `T` in different files produces the *same token* everywhere. Confining registrations to one file per module is a readability convention, not a technical requirement.
- **A class without type parameters, or whose type arguments are all defaults, is one token in both spellings**: registered as `Foo`, it resolves as `useInterface<Foo>()` too. Registered as `useInterface<Foo>()`, it resolves as `Foo` only when the container reads the class (a `provider`, a factory's `dependencies` or a parent) and can import or declare it: a `resolve` call and `roots` do not count, and the check refuses `Foo` otherwise. `override` and `overrideMany` take either spelling; where the container cannot answer `Foo`, the check and the build refuse an override of `Foo` too. The token a `resolve` listener receives keeps the spelling of the registration.
- **`useValue` only works with interface tokens (`useInterface<T>()`) and property tokens (`useProperty<T>()`)** — not class-constructor tokens. `{ token: SomeClass, useValue: instance }` throws `TypeMismatchError`. Use `{ token: SomeClass, provider: () => instance, useFactory: true, dependencies: [] }` instead.
- **`defineBuilderConfig(...)` must be assigned to a variable** (`const container = defineBuilderConfig({...})`, optionally `return container;` afterward) or written as `export default defineBuilderConfig({...})`. A bare `return defineBuilderConfig({...})` is rejected at build time (`UnsupportedContainerShapeError`).
- **Multiple containers in one file each get their own generated class**, uniquified by a hash — not by the `name` field. `name` is optional: it is the label of the error messages. A name must be unique in its file: the same name twice fails the build with `Duplicate container name 'X' in this file.` Containers of two files may share one.
- **`useContainer` shares instances** (the child resolves the parent's actual singleton). **`extends` / `definePartialConfig` shares recipes** (each container gets its own independent instances). Pick based on whether you need shared state or just shared boilerplate.

## Testing with Vitest

The test runner needs the build plugin too. `vitest.config.ts`:

```typescript
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [neoSyringePlugin.vite({ testOverrides: true })],
});
```

`testOverrides: true` turns on `override`, `overrideMany` and `clearOverrides`. Await each of them. Jest is not supported.

## Troubleshooting — Error Text → Cause → Fix

| Error (verbatim, key part) | Cause | Fix |
|---|---|---|
| `Missing injection: 'X' required by 'Y' is not registered...` | `Y`'s constructor needs `X`, and nothing in this container (or its parent/extends chain) registers it | Register `X` in this container, a `useContainer` parent, or an `extends`-ed partial |
| `Circular dependency detected: A -> B -> A` | Two services depend on each other | Restructure — introduce an abstraction or invert the dependency direction |
| `Type mismatch: Provider 'X' is not assignable to token type 'Y'` | The provider class doesn't implement the interface the token was declared for | Use a provider that actually implements the interface |
| `useValue cannot be used with primitive type 'string'...` | `useValue` was given a primitive (string/number/boolean) | Use a property token: `{ token: useProperty<string>(TargetClass, 'paramName'), useValue: value }` |
| `useValue cannot be used with a class token. Use provider: X...` | `useValue` was used with a class-constructor token instead of an interface token | `{ token: X, provider: () => instance, useFactory: true, dependencies: [] }` |
| `Async factory for 'X' cannot use lifecycle: 'transient'` | An async factory was registered with `lifecycle: 'transient'` | Remove `lifecycle: 'transient'` — async factories are always singleton |
| `Duplicate registration: 'X' is already registered...` | The same token is registered twice (locally, or already provided by a parent/partial) | Remove the duplicate, or add `scoped: true` for an intentional override |
| `Token 'X' is registered both with and without 'multi: true'` | Mixed `multi`/non-`multi` registrations for the same token | Add `multi: true` to the registration that lacks it. Replace an alias, or remove it |
| `NEO_MULTI_REQUIRES_RESOLVE_ALL: Constructor parameter 'p' of 'C' takes 'X', which only has multi: true registrations...` | A required constructor parameter is typed with a token that only has `multi: true` registrations: it would receive `undefined` | Register `X` once without `multi: true`, or read every contribution with `resolveAll(X)`. An optional parameter (`p?: X`) is not refused |
| `NEO_MULTI_REQUIRES_RESOLVE_ALL: 'X' is registered without multi: true` | `resolveAll(X)` or `{ all: X }` of a token never registered with `multi: true`: the list would be empty | Add `multi: true` to the registration of `X` (a closed container then lists `{ all: X }` in `roots`). An alias or a scope input: read it with `resolve` |
| `defineBuilderConfig() must be assigned to a variable...` | A bare `return defineBuilderConfig({...})` with no intermediate variable | `const container = defineBuilderConfig({...}); return container;` |
| `NeoServiceNotFoundError: [Name] Service not found or token not registered: X` (at **runtime**, not build time) | You resolved a token that isn't registered in that specific container (or its parent/legacy chain) | Check you're resolving from the right container; confirm the token is actually registered there |
| `NeoSyringe: useInterface<T>() called at runtime. The build plugin is missing.` (at **runtime**) | The code runs without the build plugin: it is missing from the build config, or from the test config | Add the plugin to the config that runs the code: the build config, and `vitest.config.ts` for the tests |

## Full Documentation

This file is intentionally condensed. For the complete guide (injection types, lifecycle,
scoped injections, multi-container patterns, legacy migration, IDE plugin, CLI validator,
full API reference), see <https://djodjonx.github.io/neosyringe/> when you have network access.
