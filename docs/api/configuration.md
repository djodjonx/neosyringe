# Configuration

Configure NeoSyringe in your project.

## Build Plugin

### Vite

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default defineConfig({
  plugins: [neoSyringePlugin.vite()]
});
```

### Rollup

```typescript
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

NeoSyringe reads the TypeScript source. `@rollup/plugin-typescript` compiles files before any plugin sees them and is refused with `NEO_BUNDLER_UNSUPPORTED`. Use `rollup-plugin-esbuild` as above.

### Webpack

```javascript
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

`ts-loader` with `transpileOnly: true` works in place of `esbuild-loader`.

### esbuild

```typescript
// esbuild.config.js
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
import esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  outfile: 'dist/bundle.js',
  plugins: [neoSyringePlugin.esbuild()]
});
```

### Rspack

```javascript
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

### Plugin options <Badge type="tip" text="main only" />

Every entry point (`.vite()`, `.rollup()`, `.webpack()`, `.esbuild()`, `.rspack()`) takes `NeoSyringePluginOptions` (`packages/unplugin/src/index.ts:30`):

| Option | Default | Effect |
|--------|---------|--------|
| `project` | nearest `tsconfig.json` from the bundler root | tsconfig to compile with. A relative path starts at that root (Vite `root`, webpack/Rspack `context`, esbuild `absWorkingDir`; Rollup: the working directory) (`packages/unplugin/src/index.ts:44`, `packages/unplugin/src/index.ts:120`). |
| `debug` | `false` | Embeds `_graph` data. Forced off when `NODE_ENV=production`. |
| `devtools` | `false` | Graph page on the Vite dev server only. |
| `validation` | `'strict'` | **Drives only the usage check at the end of the build.** The analyzer that transforms each file stays strict, so `'compatible'` does not make a factory without `dependencies` legal (`packages/unplugin/src/index.ts:50` to `:55`). See the [migration guide](/guide/migration#validation-compatible-does-not-rescue-it-in-the-plugin). |
| `testOverrides` | `false` | Turns on `override()`, `overrideMany()` and `clearOverrides()`. Refused when `NODE_ENV=production`. |
| `observation` | `false` | Adds `observe()` and `stateSnapshot()` to every container, and events around each construct, initialize step and dispose (`packages/unplugin/src/index.ts:64`). Allowed when `NODE_ENV=production`: it is meant for production. Off, the output is the output of a build without the option. See [Observability](/guide/observability). |

## TypeScript LSP Plugin

Add to `tsconfig.json` for IDE error detection:

```json
{
  "compilerOptions": {
    "plugins": [
      { "name": "@djodjonx/neosyringe-lsp" }
    ]
  }
}
```

::: tip VS Code
Remember to select "Use Workspace Version" for TypeScript.
:::

## BuilderConfig Options

```typescript
defineBuilderConfig({
  // Container name (for debugging)
  name: 'AppContainer',
  
  // List of injections
  injections: [
    { token: UserService },
    { token: useInterface<ILogger>(), provider: ConsoleLogger }
  ],
  
  // Inherit from partial configs
  extends: [loggingPartial, databasePartial],
  
  // Parent container (NeoSyringe or legacy)
  useContainer: parentContainer,

  // Open is the default and keeps every registration.
  // Closed keeps roots, eager services, and what they need.
  optimization: { mode: 'closed', roots: [UserService], eager: [Warmup] }
});
```

A `scopeInputs: [requestToken]` entry gives each scope its values <Badge type="tip" text="main only" />. See [scopeInputs](#scopeinputs).

### optimization

Type: `Optimization` on `BuilderCapabilities`.

Absent and `{ mode: 'open' }` keep every registration. That is the default.

`{ mode: 'closed', roots, eager? }` keeps each root, each eager service, and the dependencies those need. `roots` is a literal array of tokens or `{ all: token }`. An eager service starts once during `initialize()` and is not a public root. `resolve` of anything else fails with `NEO_ROOT_NOT_EXPORTED`.

Moving an existing container from open to closed is an application choice. Name the public roots, and name any service that must start even though callers do not resolve it.

A closed container requires `validation: 'strict'`.

### runtime <Badge type="tip" text="main only" />

Type: `{ profile?: 'full' | 'minimal' }`

`'full'` (default) gives a `Container`. `'minimal'` gives a `CoreContainer` without `override`, `overrideMany`, `clearOverrides` and `on`. The profile must be a literal the build can read; anything else is `NEO_CONFIG_UNSUPPORTED`. See [Profiles](/guide/profiles).

### initialization <Badge type="tip" text="main only" />

Type: `{ concurrency?: number }` (`packages/neosyringe/src/types.ts:350`)

How many async singletons `initialize()` builds at once. Default `1`: one after the other, in dependency order. A larger value is a positive integer literal. `0`, a negative number, a fraction, a variable, a string, a spread or computed member and an `initialization` that is not an object literal are `NEO_CONFIG_UNSUPPORTED` at the value (`packages/core/src/analyzer/parsers/ConfigParser.ts:215`). It belongs to the builder: a partial cannot declare it, and `initialize()` takes no option for it. With a value above 1, independent services may start in any order, and two failures at once reject with an `AggregateError`. See [Async Factories](/guide/async-factories#starting-async-services-at-the-same-time).

```typescript
export const container = defineBuilderConfig({
  name: 'App',
  initialization: { concurrency: 4 },
  injections: [/* ... */],
});
```

### scopeInputs <Badge type="tip" text="main only" />

Type: `readonly InputToken[]` (`packages/neosyringe/src/types.ts:664`)

The values each scope is given by `createScope({ values })`: a literal list of `useInterface<T>()` and `useProperty(...)` tokens. Every input is required and borrowed. The builder then returns a model that creates scopes and is destroyed, and does not resolve. A partial cannot declare it, and a class token is not an input. See [ContainerTemplate and BoundContainer](/api/types#containertemplate-and-boundcontainer) for the types and [states and ownership](/guide/states-and-ownership#scope-inputs) for the lifetime of the values.

### name

Type: `string`

Optional but **recommended**. The container name is used for:

1. **Error messages** - Helps identify which container has an issue
2. **Container ID** - Generates unique class names when multiple containers are in the same file
3. **Debugging** - Passed to the generated container constructor

```typescript
defineBuilderConfig({
  name: 'UserModule'
});

// Error: [UserModule] Service not found or token not registered: XYZ
```

**Multiple containers per file**:

When declaring multiple containers in the same file, the `name` field **must be unique**:

```typescript
// ✅ GOOD - Unique names
export const userContainer = defineBuilderConfig({
  name: 'UserModule',  // Generates: class NeoContainer_UserModule
  injections: [/* ... */]
});

export const productContainer = defineBuilderConfig({
  name: 'ProductModule',  // Generates: class NeoContainer_ProductModule
  injections: [/* ... */]
});
```

```typescript
// ❌ ERROR - Duplicate names
export const containerA = defineBuilderConfig({
  name: 'MyContainer',
  injections: [/* ... */]
});

export const containerB = defineBuilderConfig({
  name: 'MyContainer',  // Error: Duplicate container name!
  injections: [/* ... */]
});
```

If no `name` is provided, a hash-based ID is generated (not recommended):

```typescript
defineBuilderConfig({
  injections: [/* ... */]  // Generates: class NeoContainer_a1b2c3d4
});
```

See [Multiple Containers](../guide/multi-containers.md) for details.

### injections

Type: `Injection[]`

Required. List of services to register.

The list below is a deliberate excerpt that shows one row per shape. It is not one container: the last row needs a parent container, and the factory rows are the compiled regions of `examples/new-api/factories.ts` shown under `useFactory` and `dependencies` below.

```typescript
defineBuilderConfig({
  injections: [
    // Class autowiring
    { token: UserService },
    
    // Interface binding
    { token: useInterface<ILogger>(), provider: ConsoleLogger },
    
    // Explicit provider
    { token: BaseService, provider: ConcreteService },
    
    // Factory and property token: see `useFactory` and `dependencies` below
    
    // Pre-built value
    { token: useInterface<AppConfig>(), useValue: { apiUrl: '...', timeout: 5000 } },

    // With lifecycle
    { token: RequestContext, lifecycle: 'transient' },
    
    // Scoped override
    { token: useInterface<ILogger>(), provider: MockLogger, scoped: true }
  ]
});
```

A row such as `{ token: useInterface<IAuditLogger>(), useExisting: ConsoleLogger }` is a second token for a registered service <Badge type="tip" text="main only" />. See [useExisting](#useexisting).

### extends

Type: `PartialConfig[]`

Optional. Inherit injections from partial configs.

```typescript
const loggingPartial = definePartialConfig({
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger }
  ]
});

defineBuilderConfig({
  extends: [loggingPartial],
  injections: [
    { token: UserService }  // Can use ILogger
  ]
});
```

### useContainer

Type: `Container | any`

Optional. Parent container for delegation.

```typescript
// NeoSyringe parent
defineBuilderConfig({
  useContainer: sharedKernel,
  injections: [...]
});

// Legacy container (tsyringe, etc.)
const legacy = declareContainerTokens<{...}>(tsyringeContainer);
defineBuilderConfig({
  useContainer: legacy,
  injections: [...]
});
```

## Supported shapes

The build reads a configuration only from an object written inline in `defineBuilderConfig` or `definePartialConfig`.

In that object, a spread (`...base`), a key written as a string (`'injections'`), or a computed key (`[key]`) fails at that property with `NEO_CONFIG_UNSUPPORTED`. The message names `a configuration property` and says to write it as `` `key: value` `` with an identifier key. A shorthand property other than `injections` or `extends` stays as it is.

A registration, a list, or an `extends` element outside the rows below fails at that node with `NEO_CONFIG_UNSUPPORTED`. To share registrations, write them in `definePartialConfig` and list that partial in `extends`.

| Shape | Read | Refused |
|-------|------|---------|
| Configuration argument | An object written inline | A variable, `satisfies`, or `as` |
| Configuration property | `name: 'A'` with an identifier key | A spread, a string key, or a computed key |
| `injections` | An array written inline, including `[]` | A variable, or `as` around the array |
| One registration | `{ token: Name }` with an identifier key | A spread, a variable, a conditional, `satisfies`, a shorthand (`{ token }`), or a quoted key |
| `extends` | An array of partials written inline (`part`, or `ns.part`) | A variable, a spread, a `definePartialConfig(...)` call written inside the list, or a call or conditional that names no partial (`pick()`, `flag ? a : b`) |
| `lifecycle` | A static `'singleton'` or `'transient'`: a literal, a template literal, `as const`, a const binding, a const annotated `Lifecycle`, or a string enum member | A value TypeScript only knows as `string` (`declare const life: string`) |
| `multi`, `scoped`, `useFactory` | A static `true` or `false`, including a const binding | A value TypeScript only knows as `boolean` (`declare const flag: boolean`) |
| Class token | An identifier, or a member of a namespace import (`import * as t`, then `t.Db`) | |

## PartialConfig Options

### injections

Type: `Injection[]`

Optional. List of services registered by this partial. See [Injection Options](#injection-options).

### expects

Type: `Array<Token<any>>`

Optional. Tokens this partial expects its host container to provide. Accepts the same token expressions used in `token:` fields: `useInterface<T>()` or a class constructor.

```typescript
const userPartial = definePartialConfig({
  expects: [
    useInterface<ICacheClient>(),
    useInterface<ITokenService>(),
  ],
  injections: [
    { token: Login },
    { token: Register },
  ]
});
```

The analyzer validates that:
1. During partial validation, expected tokens are treated as available (no false-positive errors).
2. When this partial is used in a `defineBuilderConfig`, the builder must provide all tokens listed in `expects`.

## Injection Options

```typescript
interface Injection<T> {
  token: Token<T>;
  provider?: Provider<T>;
  useFactory?: boolean;
  useValue?: T;
  lifecycle?: 'singleton' | 'transient';
  scoped?: boolean;
  multi?: boolean;
}
```

On main the type also has `useExisting?: Token<T>`, `dependencies?: readonly DependencyRef[]` and `ownership?: 'owned' | 'borrowed'` <Badge type="tip" text="main only" />, each described below.

The real type is a union of five disjoint shapes (`packages/neosyringe/src/types.ts:532`).

### token

Type: `Token<T>` (required)

What to register. Can be:

- Class constructor: `UserService`
- Interface token: `useInterface<ILogger>()`
- Property token: `useProperty<string>(ApiService, 'apiUrl')`

### provider

Type: `Provider<T>`

What provides the instance. Can be:

- Class constructor: `ConsoleLogger`
- Factory function: `(context) => new Service()` with `useFactory: true` and a `dependencies` list. `context` has `resolve`, `resolveAll` and `resolveMany` for the declared tokens only. <Badge type="tip" text="main only" />

If omitted, the token itself is used (autowiring).

### useValue

Type: `T`

Register a pre-built value directly. The value is embedded in the generated container as-is.

```typescript
// Register a config object
{ token: useInterface<AppConfig>(), useValue: { apiUrl: '...', timeout: 5000 } }
```

- Always singleton — `resolve()` always returns the same object
- Cannot be used with primitive types (string, number, boolean) — use `useProperty` instead

### useExisting <Badge type="tip" text="main only" />

Type: `Token<T>`

Register `token` as an alias of another registered token. The alias answers what the target answers: a singleton target gives one object, a transient target a new one at every read, and the target keeps its owner. The alias builds nothing and caches nothing.

```typescript
{ token: useInterface<ILogger>(), useExisting: ConsoleLogger }
```

- The target is a class or an interface token registered in this container, in a partial it extends, or provided by a `useContainer` parent. It may be an alias itself.
- The value of the target must be assignable to the value of the token.
- No `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `dependencies` or `multi` next to it (`NEO_CONFIG_UNSUPPORTED`). `scoped` is allowed. The token is a class or an interface token, not a property token.
- `override` targets the target; an override of the alias is `NEO_OVERRIDE_ALIAS_UNSUPPORTED`.

See [aliases](../guide/aliases.md).

### multi

Type: `boolean`

Register multiple providers for the same token. Use `container.resolveAll(token)` to get all of them.

```typescript
{ token: useInterface<IPlugin>(), provider: AuthPlugin,    multi: true },
{ token: useInterface<IPlugin>(), provider: LogPlugin,     multi: true },

const plugins = container.resolveAll(useInterface<IPlugin>());
```

- A token cannot be registered both with and without `multi: true`
- Providers are resolved in registration order

### useFactory

Type: `true`

Marks the provider as a factory function. The `Injection` type requires it for a factory (`packages/neosyringe/src/types.ts:552`).

<<< @/../examples/new-api/factories.ts#arrow

### dependencies <Badge type="tip" text="main only" />

Type: `readonly DependencyRef[]`. A `DependencyRef` is a token, or `{ all: token }` for `resolveAll`.

Every token the factory resolves. Required by strict validation, even as `[]`: a factory without it fails the build with `NEO_FACTORY_DEPENDENCIES_REQUIRED`. The type marks the field optional (`packages/neosyringe/src/types.ts:553`), so the type does not catch the omission.

<<< @/../examples/new-api/factories.ts#all-dependency

The factory receives a `FactoryContext` (`resolve`, `resolveAll`, `resolveMany`, `signal`). Asking for an undeclared token throws `NEO_UNDECLARED_FACTORY_DEP`. Using the context, or reading its `signal`, after the factory returned throws `NEO_FACTORY_CONTEXT_EXPIRED`.

### ownership

Type: `'owned' | 'borrowed'`. Factories only; `useValue` accepts `'borrowed'` and cannot be `'owned'` (`NEO_CONFIG_UNSUPPORTED`).

`'borrowed'` means the container never calls `dispose` on the result. See [States, Scopes and Ownership](/guide/states-and-ownership).

### lifecycle

Type: `'singleton' | 'transient'`

Default: `'singleton'`

How instances are managed.

```typescript
{ token: UserService, lifecycle: 'singleton' }  // One instance
{ token: RequestContext, lifecycle: 'transient' }  // New each time
```

### scoped

Type: `boolean`

Default: `false`

If `true`, resolve locally instead of delegating to parent.

```typescript
// Override parent's ILogger with local MockLogger
{ token: useInterface<ILogger>(), provider: MockLogger, scoped: true }
```

See [Scoped Injections](/guide/scoped-injections) for details.

