# Container config

The fields of `defineBuilderConfig` and `definePartialConfig`, and of the registrations they list. To add the build plugin to a bundler, see the setup page of yours: [Vite](/guide/setup/vite), [Rollup and Rolldown](/guide/setup/rollup), [webpack and Rspack](/guide/setup/webpack), [esbuild](/guide/setup/esbuild) or [tsc with ts-patch](/guide/setup/tsc). The options of the plugin are on [Plugin options](/api/plugin-options).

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

In this sample, `ILogger` is a logger interface of your application, `databasePartial` another partial config, `parentContainer` a container built elsewhere and `Warmup` a service to start with the container.

A `scopeInputs: [requestToken]` entry gives each scope its values. See [scopeInputs](#scopeinputs).

### optimization

Type: `Optimization` on `BuilderCapabilities`.

Absent and `{ mode: 'open' }` keep every registration. That is the default.

`{ mode: 'closed', roots, eager? }` keeps each root, each eager service, and the dependencies those need. `roots` is a literal array of tokens or `{ all: token }`. An eager service starts once during `initialize()` and is not a public root. `resolve` of anything else fails with `NEO_ROOT_NOT_EXPORTED`.

Moving an existing container from open to closed is an application choice. Name the public roots, and name any service that must start even though callers do not resolve it.

A closed container requires `validation: 'strict'`.

### runtime

Type: `{ profile?: 'full' | 'minimal' }`

`'full'` (default) gives a `Container`. `'minimal'` gives a `CoreContainer` without `override`, `overrideMany`, `clearOverrides` and `on`. The profile must be a literal the build can read; anything else is `NEO_CONFIG_UNSUPPORTED`. See [Profiles](/guide/profiles).

### initialization

Type: `{ concurrency?: number }`

How many async singletons `initialize()` builds at once. Default `1`: one after the other, in dependency order. A larger value is a positive integer literal. `0`, a negative number, a fraction, a variable, a string, a spread or computed member and an `initialization` that is not an object literal are `NEO_CONFIG_UNSUPPORTED` at the value. It belongs to the builder: a partial cannot declare it, and `initialize()` takes no option for it. With a value above 1, independent services may start in any order, and two failures at once reject with an `AggregateError`. See [Async Factories](#starting-async-services-at-the-same-time).

```typescript
export const container = defineBuilderConfig({
  name: 'App',
  initialization: { concurrency: 4 },
  injections: [/* ... */],
});
```

### Starting async services at the same time

`initialize()` builds the async singletons one after the other. `initialization: { concurrency: N }` on the builder lets up to `N` of them run at once. It is opt-in: with `N` above 1, independent services may finish in another order than they were declared.

In the next sample, `databaseToken` and `cacheToken` are the interface tokens of two resources, and `openDatabase` and `openCache` the async functions that open them.

<<< @/../examples/new-api/concurrency.ts#concurrency

- **A literal of the builder.** `N` is a positive integer literal, read when the plugin builds the container. `0`, a negative number, `1.5`, a variable, a string, a spread member or a computed member is `NEO_CONFIG_UNSUPPORTED`, reported at that value. It is not an argument of `initialize()`, and a partial that declares it is refused. The type is `InitializationOptions`.
- **The default is 1.** With no option, or `concurrency: 1`, `initialize()` is written exactly as it is with no option, and its steps run in the order they always had. So is a container with fewer than two async steps. `N` is capped to the number of steps.
- **A step waits for every async step it needs.** There is one step per async singleton and per async `multi` contribution. A step starts when every step it reaches has finished, also when it reaches it through a sync factory or class, a `multi` token it reads with `resolveAll`, or an alias. The `dependencies` of a factory are part of that graph. Steps start in the order a sequential initialization would run them.
- **An opaque factory waits for every earlier step.** A factory with no `dependencies` list (`validation: 'compatible'`, an opaque factory) declares nothing, so the build cannot tell which steps it resolves. Its step, and the step of a registration that reads one through a sync factory or class, starts only when every step that comes before it in the sequential order has finished. The emitted list names only the nearest earlier step that waits the same way and the steps after it, because that step already waits for every step before it; a container whose factories are all opaque writes one dependency per step. A step that comes after it and does not reach it is not held back. This keeps the order safe but gives up the overlap for that step: list its `dependencies` to get it back. Closed mode refuses an opaque factory.
- **Parents and eager roots keep their place.** The `useContainer` parents are initialized first, one after the other, then the parents are checked once more. The `eager` roots run after the last step.
- **A cycle is refused before anything runs.** Steps that wait for each other make `generate()` throw, at build time.

### When a concurrent initialization fails

After the first failure no new step starts. The steps already started are waited for, then the rollback runs as described in [Container lifecycle](/guide/container-states#when-initialization-fails). A step that finishes after the failure is rolled back too: its owned value is disposed once.

- **One failure** rejects with that same error object, as with `N = 1`.
- **Two or more failures** reject with an `AggregateError`. Its message is `initialization failed`, its `errors` are the failures in the order they happened, and its `cause` is the first one. This is the one difference from `N = 1`, where only the first factory that fails runs. Code that tests `error instanceof` a factory's own error type must look at `error.cause` when it opts in.

A promise that is still pending cannot be cancelled by the container. It waits for the real end of every started factory before it rolls back, so a slow factory delays the rejection. A factory can be asked to stop with a signal: see [Cancelling an initialization](/api/container#cancelling-an-initialization).

### scopeInputs

Type: `readonly InputToken[]`

The values each scope is given by `createScope({ values })`: a literal list of `useInterface<T>()` and `useProperty(...)` tokens. Every input is required and borrowed. The builder then returns a model that creates scopes and is destroyed, and does not resolve. A partial cannot declare it, and a class token is not an input. See [ContainerTemplate and BoundContainer](/api/container#containertemplate-and-boundcontainer) for the types and [states and ownership](/guide/scopes#scope-inputs) for the lifetime of the values.

### name

Type: `string`

Optional but **recommended**. The container name is used for:

1. **Error messages** - Helps identify which container has an issue
2. **Duplicate check** - Two containers of one file cannot have the same name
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
  name: 'UserModule',
  injections: [/* ... */]
});

export const productContainer = defineBuilderConfig({
  name: 'ProductModule',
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

If no `name` is provided, every container has the same label at run time (not recommended):

```typescript
defineBuilderConfig({
  injections: [/* ... */]  // Error: [NeoContainer] Service not found or token not registered: XYZ
});
```

See [Multiple Containers](../guide/multi-containers.md) for details.

### injections

Type: `Injection[]`

Required. List of services to register.

The list below is a deliberate excerpt that shows one row per shape. It is not one container: the last row needs a parent container, and the factory rows are the compiled regions of `examples/new-api/factories.ts` shown under `useFactory` and `dependencies` below.

In it, `BaseService` is the class callers ask for and `ConcreteService` the class built for it, `AppConfig` is your configuration type, `RequestContext` a service made new at each `resolve()`, and `MockLogger` a test double of your `ILogger`.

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

A row such as `{ token: useInterface<IAuditLogger>(), useExisting: ConsoleLogger }` is a second token for a registered service. See [useExisting](#useexisting).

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

In the second half of this sample, `tsyringeContainer` is the container you already build with tsyringe.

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
| One registration | `{ token: Name }` with an identifier key | A spread, a variable, a conditional, `satisfies`, a shorthand (`{ token }`), a quoted key, or an unknown key (`{ token: A, lifecyle: 'transient' }`: the key is not one of the ten keys of a registration) |
| `extends` | An array of partials written inline (`part`, or `ns.part`) | A variable, a spread, a `definePartialConfig(...)` call written inside the list, or a call or conditional that names no partial (`pick()`, `flag ? a : b`) |
| `lifecycle` | A static `'singleton'` or `'transient'`: a literal, a template literal, `as const`, a const binding, a const annotated `Lifecycle`, or a string enum member | A value TypeScript only knows as `string` (`declare const life: string`) |
| `multi`, `scoped`, `useFactory` | A static `true` or `false`, including a const binding | A value TypeScript only knows as `boolean` (`declare const flag: boolean`) |
| Class token | An identifier, or a member of a namespace import (`import * as t`, then `t.Db`) | |
| `provider` | A class name (`Impl`), a member of a namespace import (`t.Impl`), or a function literal (`() => new Impl()`, `function () { ... }`) | Anything that is not a name: a conditional (`prod ? A : B`), a parenthesised name (`(A)`), an `as` cast (`A as any`), a non-null assertion (`A!`), a call (`pick()`), or a function literal in parentheses without `useFactory: true` |

## PartialConfig Options

### injections

Type: `Injection[]`

Optional. List of services registered by this partial. See [Injection Options](#injection-options).

### expects

Type: `Array<Token<any>>`

Optional. Tokens this partial expects its host container to provide. Accepts the same token expressions used in `token:` fields: `useInterface<T>()` or a class constructor.

Here `ICacheClient` and `ITokenService` are interfaces the host provides, and `Login` and `Register` the services that need them.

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

### extends

- **Since:** `@djodjonx/neosyringe` 0.9.0

Type: `PartialConfig[]`

Optional. Other partials this one is built from. A container that extends this partial gets their registrations too.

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

The type also has `useExisting?: Token<T>`, `dependencies?: readonly DependencyRef[]` and `ownership?: 'owned' | 'borrowed'`, each described below.

The real type is a union of five disjoint shapes.

### token

Type: `Token<T>` (required)

What to register. Can be:

- Class constructor: `UserService`
- Interface token: `useInterface<ILogger>()`
- Property token: `useProperty<string>(ApiService, 'apiUrl')`

### provider

Type: `Provider<T>`

What provides the instance. Can be:

- Class constructor: `ConsoleLogger`, a class declaration or a class held by a const (`const FooImpl = class { constructor(bar: Bar) {} }`). Its constructor parameters are read like a declaration's. Any other value whose constructor the build cannot read (`const Mixed = WithLog(Base)`, `const Alias = FooDecl`, a declared constructor type with parameters) is refused with `NEO_CONFIG_UNSUPPORTED` at the provider.
- Factory function: `(context) => new Service()` with `useFactory: true` and a `dependencies` list. `context` has `resolve`, `resolveAll` and `resolveMany` for the declared tokens only.

If omitted, the token itself is used (autowiring).

The build reads a class name or a member of a namespace import, nothing else. Any other expression (a conditional, a parenthesised name, an `as` cast, a non-null assertion, a call) fails at the provider with `NEO_CONFIG_UNSUPPORTED`, because the build cannot tell which class it names. To choose a class from a flag, register a factory: `{ token, useFactory: true, dependencies: [], provider: () => (prod ? new A() : new B()) }`.

### useValue

Type: `T`

Register a pre-built value directly. The value is embedded in the generated container as-is.

```typescript
// Register a config object
{ token: useInterface<AppConfig>(), useValue: { apiUrl: '...', timeout: 5000 } }
```

- Always singleton — `resolve()` always returns the same object
- For a string, a number or a boolean, the token is a property token: `{ token: useProperty<string>(ApiService, 'apiUrl'), useValue: '...' }`

### useExisting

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

`IPlugin` is a plugin interface of your application, and `AuthPlugin` and `LogPlugin` two classes that implement it.

```typescript
{ token: useInterface<IPlugin>(), provider: AuthPlugin,    multi: true },
{ token: useInterface<IPlugin>(), provider: LogPlugin,     multi: true },

const plugins = container.resolveAll(useInterface<IPlugin>());
```

- A token cannot be registered both with and without `multi: true`
- Providers are resolved in registration order

### useFactory

Type: `true`

Marks the provider as a factory function. The `Injection` type requires it for a factory.

`IConfig` is your configuration interface.

<<< @/../examples/new-api/factories.ts#arrow

### dependencies

Type: `readonly DependencyRef[]`. A `DependencyRef` is a token, or `{ all: token }` for `resolveAll`.

Every token the factory resolves. Required by strict validation, even as `[]`: a factory without it fails the build with `NEO_FACTORY_DEPENDENCIES_REQUIRED`. The type marks the field optional, so the type does not catch the omission.

`IMiddleware` is one step of a request chain, and `Pipeline` the class that receives all the steps.

<<< @/../examples/new-api/factories.ts#all-dependency

The factory receives a `FactoryContext` (`resolve`, `resolveAll`, `resolveMany`, `signal`). Asking for an undeclared token throws `NEO_UNDECLARED_FACTORY_DEP`. Using the context, or reading its `signal`, after the factory returned throws `NEO_FACTORY_CONTEXT_EXPIRED`.

### ownership

Type: `'owned' | 'borrowed'`. Factories only; `useValue` accepts `'borrowed'` and cannot be `'owned'` (`NEO_CONFIG_UNSUPPORTED`).

`'borrowed'` means the container never calls `dispose` on the result. [Container lifecycle](/guide/container-states#who-owns-what) has the table of owners.
The container closes only instances it built. `useValue` cannot be declared `ownership: 'owned'`: the build fails with `NEO_CONFIG_UNSUPPORTED` and says to register a factory instead. The container does not guess the ownership of a resource hidden inside a library: pass it with `useValue` or `ownership: 'borrowed'`.

**Transients.** The container never closes a transient. A strict build refuses a disposable transient captured by a singleton with `NEO_DISPOSABLE_TRANSIENT_CAPTURED`. A singleton marked `scoped: true` is still refused. A transient consumer is not, including one marked `scoped: true`. A partial that another partial extends is judged as a listed one. A transient of a parent is judged on what that parent is given. A transient whose type has no `dispose` call stays allowed. `ownership: 'borrowed'` on a transient does not lift the refusal. The container does not dispose the transient for you: register it as a singleton, or construct it inside the singleton and close it from that service's own `dispose`. `validation: 'compatible'` reports a warning only when you construct the core analyzer yourself. The plugin calls `new Analyzer(program).extractAll()` with no options, and its `validation` option reaches only the usage check. The CLI constructs `new Analyzer(program)` with no options and fails on `extractAllErrors`.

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

See [Scoped Injections](/guide/parent-container#override-a-parent-token) for details.

