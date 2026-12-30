# Types

Type definitions for NeoSyringe. The types of a container are in the [Container API](/api/container), the functions in [Functions](/api/functions).

## Lifecycle

```typescript
type Lifecycle = 'singleton' | 'transient';
```

Defines how instances are managed:

| Value | Description |
|-------|-------------|
| `singleton` | One instance per container (default) |
| `transient` | New instance on every `resolve()` |

## Constructor

```typescript
type Constructor<T = unknown> = new (...args: never[]) => T;
```

Represents a concrete class constructor. An abstract class is not one.

## Token

```typescript
type Token<T = unknown> = Constructor<T> | (abstract new (...args: never[]) => T) | InterfaceToken<T> | PropertyToken<T, unknown>;
```

A token that can be resolved by the container:

- **Constructor**: A class reference (e.g., `UserService`)
- **Abstract class**: Read as a token (e.g., `resolve(Mailer)`). It is not a provider, and it cannot be registered alone
- **InterfaceToken**: Created by `useInterface<T>()`
- **PropertyToken**: Created by `useProperty<T>(Class, 'param')`

## InterfaceToken

```typescript
type InterfaceToken<T> = {
  __brand: 'InterfaceToken';
  __type: T;
};
```

A compile-time token for interfaces. Created by `useInterface<T>()`.

::: warning Internal Type
You don't create this directly. Use `useInterface<T>()` instead.
:::

## PropertyToken

```typescript
type PropertyToken<T, C = unknown> = {
  __brand: 'PropertyToken';
  __type: T;
  __class: C;
  __name: string;
};
```

A token for primitive values bound to a specific class parameter. Created by `useProperty<T>(Class, 'param')`.

## Provider

```typescript
type Provider<T> = Constructor<T> | Factory<T>;
```

What creates instances:

- **Constructor**: A class to instantiate
- **Factory**: A function that creates the instance

## Factory

A function that receives a limited context and returns an instance, or a promise of it. Only a factory the build flags async is awaited by `initialize()`: an `async` function, or a function whose return type is named `Promise` or `PromiseLike`. A factory the build does not flag async that answers a native `Promise` throws `NEO_FACTORY_RETURNED_PROMISE`; any other value, a thenable included, is the service as it is.

### The context: `resolveMany` and `signal`

```typescript
type Factory<T> = (context: FactoryContext) => T | PromiseLike<T>;

interface FactoryContext {
  readonly signal: AbortSignalLike;
  resolve<T>(token: Token<T>): T;
  resolveAll<T>(token: Token<T>): T[];
  resolveMany<const T extends readonly Token<unknown>[]>(tokens: T): ValuesOf<T>;
}
```

The context has `resolve`, `resolveAll`, `resolveMany` and `signal` only. It is not the container. `signal` aborts when the initialization the factory runs for is cancelled or the container is destroyed, and never aborts for a factory called outside an initialization. That signal is shared by every such call, so a listener added to it is never called and never removed: do not add one per call. `signal` is an accessor of the prototype of the context, not an own property: `ctx.signal` and `const { signal } = ctx` read it, `{ ...ctx }` does not copy it and `Object.keys(ctx)` does not list it. The generated context has one more own function member, `__neoRead`, which checks that the context has not expired and returns only the signal. Declare what it may resolve in `dependencies`.

`ILoggedConfig` is a configuration that holds a logger, `ILogger` the logger interface and `ConsoleLogger` the class behind it.

<<< @/../examples/new-api/factories.ts#typed-factory

The registration lists the token the factory resolves in `dependencies`.

### What the build checks in a factory

- **`dependencies` is required**, even as `[]`. A factory without it fails the build with `NEO_FACTORY_DEPENDENCIES_REQUIRED`. The TypeScript type of an injection still lets you omit it: the type does not warn you, the build does.
- An entry is a token, or `{ all: token }` for `resolveAll`.
- The factory receives a `FactoryContext` with `resolve`, `resolveAll`, `resolveMany` and `signal`. It has no `initialize`, `destroy`, `override`, `on` or `createScope`. `signal` aborts when the initialization the factory runs for is cancelled or the container is destroyed; a factory called outside an initialization gets one that never aborts (see [What a factory sees](/api/container#what-a-factory-sees)).
- A literal `ctx.resolve(T)`, `ctx.resolveAll(T)` or an element of a literal `ctx.resolveMany([...])` for a token that is not in `dependencies` fails the build with `NEO_UNDECLARED_FACTORY_DEP`, at the call (`resolveAll` needs `{ all: T }`). The build reads only an inline factory, a parameter it can follow and a token it can read: a helper that receives the context, a destructured parameter, an alias of the context, a provider written elsewhere and a list that is not a literal are not read. In those cases the same token throws `NEO_UNDECLARED_FACTORY_DEP` when the factory asks for it at run time.
- The context is only valid while the factory runs. Keeping it and calling it later, or reading its `signal`, throws `NEO_FACTORY_CONTEXT_EXPIRED`.
- A factory may return a value or a promise. A promise makes the token async: `initialize()` waits for it.
- An async factory cannot be `lifecycle: 'transient'`: the build fails with `NEO_ASYNC_TRANSIENT`.
- A factory that calls `resolve`, `resolveAll` or `resolveMany` directly on a captured container, declared in its file or imported, such as `otherContainer.resolve(Dep)`, fails the build with `NEO_UNDECLARED_FACTORY_DEP` ("resolves a captured container instead of its context"). Only indirect access is out of reach of the build: a helper function that holds the container, or a receiver that is not a plain variable. Nothing checks it. Pass the value in as a token instead. A container read from built declarations (`.d.ts`) has no definition to read: the call on it fails as `NEO_UNKNOWN_CONTAINER`, not as this rule.

## Injection

A single injection definition: what to register and how it is built.

### More fields, with `useExisting`

```typescript
// Simplified. The real type is a union of five disjoint shapes:
// autowire, class for a token, factory, useValue, alias.
interface Injection<T = any> {
  token: Token<T>;
  provider?: Provider<T>;
  useFactory?: boolean;
  useValue?: T;
  useExisting?: Token<T>;
  dependencies?: readonly DependencyRef[];
  ownership?: 'owned' | 'borrowed';
  lifecycle?: Lifecycle;
  scoped?: boolean;
  multi?: boolean;
}
```

The fields:

| Property | Type | Description |
|----------|------|-------------|
| `token` | `Token<T>` | **Required**. What to register |
| `provider` | `Provider<T>` | Optional. What provides the instance |
| `useFactory` | `boolean` | Explicit factory flag |
| `lifecycle` | `Lifecycle` | `'singleton'` (default) or `'transient'` |
| `scoped` | `boolean` | If `true`, resolve locally (override parent) |
| `dependencies` | `readonly DependencyRef[]` | Tokens a factory resolves. Required in strict, even `[]` |
| `ownership` | `'owned' \| 'borrowed'` | Who closes the result. `useValue` is borrowed |
| `useExisting` | `Token<T>` | Makes the registration an alias of another token. Carries no `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `dependencies` or `multi`; `scoped` is allowed. See [aliases](../guide/aliases.md) |

## Alias

```typescript
type Alias<T extends Token<unknown>, U extends Token<unknown>> = {
  readonly token: T;
  readonly useExisting: U;
  readonly scoped?: boolean;
  // provider, useFactory, useValue, lifecycle, ownership, multi and dependencies: never
} & ([ValueOf<U>] extends [ValueOf<T>] ? unknown : never);
```

The shape of an alias registration, and the check the `injections` list applies to every `useExisting`. The pair is valid when the value of the target is assignable to the value of the token: a class instance, the `T` of `useInterface<T>()`. A subtype is accepted, a wrong type is a type error on the registration, and `Alias<typeof Service, typeof Other>` is `never` when `Other` has not the value of `Service`. The build checks the same relation with the checker, because the structure of two interfaces does not tell them apart at run time.

### What the build refuses in an alias

| Written | Reported |
|---|---|
| `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `dependencies` next to `useExisting` | `NEO_CONFIG_UNSUPPORTED`, at the registration |
| `multi: true` on the alias | `NEO_CONFIG_UNSUPPORTED` |
| a property token (`useProperty`) as the alias token | `NEO_CONFIG_UNSUPPORTED` |
| an alias in `optimization.eager` | `NEO_CONFIG_UNSUPPORTED`, at the element |
| a token or a `useExisting` that names no class or interface token (a literal, for example) | `NEO_CONFIG_UNSUPPORTED`, at the registration |
| a target that is a `multi` token | `NEO_MULTI_REQUIRES_RESOLVE_ALL`, at the token of the alias |
| a target no container provides | `NEO_MISSING_PROVIDER`, at the token of the alias |
| aliases that point at each other, or a service that reads an alias of itself | `NEO_CYCLE` |
| a token registered twice (alias and registration, or two aliases), or an alias of a scope input | `NEO_DUPLICATE_PROVIDER` |
| a singleton that reads a disposable transient through an alias | `NEO_DISPOSABLE_TRANSIENT_CAPTURED`, as for a direct read |
| a target whose value is not the value of the token | a `type-mismatch`, at the registration |

The types refuse part of this table, and the build refuses all of it. `Alias<T, U>` is the shape of the registration, and the guard of `injections` rejects a value type that does not fit, and `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `multi` or `dependencies` next to `useExisting`. The other rows are reported by the build only: a property token as the alias token when its value type fits, an alias in `optimization.eager`, a token that names no token, a target that is a `multi` token, a target no container provides, a cycle, a token registered twice, and a disposable transient captured by a singleton. The `type-mismatch` of the build also stays silent where the checker cannot tell the type of a token, such as an abstract or generic class. The full list of codes is in [errors](../api/errors.md).

## PartialConfig

```typescript
interface PartialConfig {
  injections?: Injection[];
  extends?: readonly PartialConfig[];
  expects?: Array<Token<any>>;
}
```

A reusable configuration block.

| Property | Type | Description |
|----------|------|-------------|
| `injections` | `Injection[]` | Services provided by this partial |
| `extends` | `PartialConfig[]` | Other partials this one is built from |
| `expects` | `Array<Token<any>>` | Token references expected from the host container |

The `expects` field accepts the same token expressions used in `token:` fields:
- `useInterface<T>()` for interface tokens
- A class constructor for class tokens

See [definePartialConfig](/api/functions#definepartialconfig) for usage.

## BuilderConfig

The main configuration of a container.

### More fields, with `scopeInputs`

```typescript
interface BuilderConfig extends PartialConfig, BuilderCapabilities {
  name?: string;
  scopeInputs?: readonly InputToken[];
  useContainer?: CoreContainer | Record<string, unknown>;
}

type BuilderCapabilities = {
  optimization?: Optimization;   // open (default) or closed with roots
  runtime?: RuntimeProfile;      // { profile?: 'full' | 'minimal' }
};
```

The fields:

| Property | Type | Description |
|----------|------|-------------|
| `name` | `string` | Container name (for debugging) |
| `injections` | `Injection[]` | List of injections |
| `scopeInputs` | `readonly InputToken[]` | The values each scope is given: a literal list of `useInterface<T>()` and `useProperty(...)` tokens. The builder then returns a `ContainerTemplate`. See [ContainerTemplate and BoundContainer](/api/container#containertemplate-and-boundcontainer) |
| `extends` | `PartialConfig[]` | Inherit from partials |
| `useContainer` | `CoreContainer \| Record<string, unknown>` | Parent container |
| `optimization` | `Optimization` | `{ mode: 'open' }` (default) or `{ mode: 'closed', roots, eager? }`. See [Profiles and closed mode](/guide/profiles#open-and-closed) |
| `runtime` | `RuntimeProfile` | `{ profile: 'full' \| 'minimal' }`. See [Profiles](/guide/profiles) |

## Observation events and the state snapshot

```typescript
interface ObservationEvent {
  readonly containerId: string;
  readonly scopeId: string;
  readonly registrationId: string;
  readonly phase: 'construct' | 'initialize' | 'dispose';
  readonly kind: 'start' | 'end';
  readonly outcome?: 'ok' | 'error';     // an end only
  readonly durationMs?: number;          // an end only, never negative; absent if the clock failed at the end
  readonly errorCode?: string;           // an error end only, and only a NEO_* code
}

type ObservationSink = (event: Readonly<ObservationEvent>) => unknown;

interface ObserveOptions {
  readonly now?: () => number;           // a monotonic clock in milliseconds
}

interface ObservationSnapshot {
  readonly state: 'created' | 'initializing' | 'cancelling' | 'reconfiguring' | 'ready' | 'failed' | 'destroying' | 'destroyed';
  readonly constructs: number;
  readonly initializes: number;
  readonly disposes: number;
  readonly failures: number;
  readonly cancellations: number;
  readonly inFlight: Readonly<{ construct: number; initialize: number; dispose: number }>;
  readonly activeScopes: number;
}

interface ObservationChannel {
  publish(message: unknown): void;
  readonly hasSubscribers?: boolean;
}

function observationChannel(channel: ObservationChannel): ObservationSink;
```

Every field is a scalar: an event holds no service, token object, error message or stack. How to turn it on and subscribe is in [Observability](/guide/observability). The rest of this section says what each field means, when events are published and what the counters count.

`observationChannel` takes anything with `publish(message)`, a Node `diagnostics_channel` channel included. The package imports nothing from Node, so the types need no `@types/node`. A sink that is not a function, a clock that is not a function, a channel with no `publish`, and an event field that does not exist (`event.value`, `event.message`) are compile errors. The minimal profile has `observe` and `stateSnapshot` and still has no `on` and no `override`.

### What an operation is

An operation has a `start` event and an `end` event. There are three phases.

| Phase | The operation | The end comes |
|-------|---------------|---------------|
| `construct` | A class provider or a factory builds a value. | When the constructor returns, or when the promise of an async factory settles. |
| `initialize` | One async step of `initialize()`: the construct of an async singleton and the store of its value. | When that step has settled. |
| `dispose` | The disposer of one value, from `destroy()`, from an override, or from the rollback of a failed initialization. | When the disposer returns, or when the promise it returns settles. |

Each construct is observed where its creator builds it. A service that is already built is a cache hit: nothing is built, so nothing is published. A `useValue` registration and a scope input are not built by the container and publish nothing. A transient service publishes a pair each time it is resolved. A value that has no disposer is not a disposal.

Each `start` a sink received has exactly one `end`, with `outcome` `ok` or `error`. An operation that began before a sink was subscribed ends without telling that sink, and one that began before the sink left ends without telling it either.

### What an event holds

Only scalars: `containerId`, `scopeId`, `registrationId`, `phase` and `kind`, and on an `end` also `outcome` and `durationMs`, and `errorCode` when the operation failed with a code that looks like `NEO_*`. An event never holds a service, a token object, an error message or a stack. The event is frozen, so a sink cannot change what the next sink receives.

- `registrationId` is the id of the registration in the build artifact: the token id the graph uses, which is the `runtimeKey` of an exported token in the tokens manifest. A contribution to a multi token is `multi:<token id>:<index>`. A table from the build is how you turn an id into a name; the container does not carry names.
- `containerId` is the opaque id of the container artifact. A scope has the id of its container.
- `scopeId` is `root` for the container itself and `s1`, `s2`... for its scopes. Do not use it as a metric label: a service that makes a scope per request makes an unbounded number of ids. Keep it for sampled traces and logs.
- `errorCode` is only a code of the error as the application threw it. A plain `Error` has none, and a `code` such as `ENOENT` or `neo_x` is dropped.
- `durationMs` is never negative. A clock that throws or answers a value that is not a number when the operation ends does not lose the `end`: it is published without `durationMs`. A clock that fails at the `start` gives that sink no event for the operation, neither a `start` nor an `end`.

### The clock

Durations come from a monotonic clock in milliseconds. Pass your own with `observe(sink, { now })`. By default it is `performance.now`, read only while a sink is subscribed, and `Date.now` where there is no `performance`. With no sink subscribed the container reads no clock at all and builds no event object: the counters below still move, and that is all.

### A sink cannot hurt the service

A sink runs inside the operation it observes, so keep it fast. A sink must not call back into the container: not `resolve`, `initialize`, `destroy` or `observe`. It runs before the value it is told about is cached, so a call from it is not a supported way to read that value. What it throws is ignored. A promise it returns, or a value whose `then` throws, never leaves an unhandled rejection. The result of the operation, and the error it threw, are the ones the application would have seen without the sink.

### The state snapshot

`stateSnapshot()` answers a new object of scalars each time, to find a container that is stuck.

- `state` is the state of the container asked. An async container has its state machine (`created`, `initializing`, `cancelling`, `ready`, `failed`, `destroying`, `destroyed`, and `reconfiguring` in the full profile). A sync container is `ready` from the start, `failed` after a failed override, and `destroying` then `destroyed` once `destroy()` has begun.
- `constructs`, `initializes` and `disposes` count the operations that ended `ok`.
- `failures` counts the operations of any phase that ended with an error. An async step that fails counts twice, its construct and its initialize.
- `cancellations` counts the initializations cancelled with `initialize({ signal })`, counted when the signal aborts (see [Cancelling an initialization](/api/container#cancelling-an-initialization)).
- `inFlight` counts the operations begun and not ended, per phase. A value that stays above zero is what is stuck.
- `activeScopes` counts the scopes made by `createScope()` and not destroyed yet: a scope leaves the count when it is marked closed. A scope whose parent was destroyed is still counted until it is destroyed itself.

The counters belong to the container and its scopes together. They move whether or not a sink is subscribed, and the snapshot holds no graph and no reference to the application.

### What it does not do

- It sends nothing over a network and subscribes nothing on its own.
- A container with a `useContainer` parent reports its own operations only. The parent reports through its own `observe()`.
- The disposals of the rollback of a failed initialization are observed with the id of the registration they close. A disposer that is looked up and refused (`NEO_*` protocol `TypeError`) is part of the failure the disposal reports, not an event of its own.
- A sync container has no initialization to observe: its first construct is the first `construct` event.
- A plugin build always gives the `minimal` profile its smaller surface. `emitter: 'reference'` is set on the `Generator` of `@djodjonx/neosyringe-core/generator` only, and it writes the full surface for every profile.

### Who sees what

Both profiles have the two members. The minimal profile gets these two and nothing else of the full profile: no `on('resolve')`, no `override`. The full profile keeps `on('resolve')` as it was ([Profiles](/guide/profiles)).

A sink subscribed to a container sees the events of the whole tree: the container and every scope made from it. A sink subscribed through a scope sees that tree too: the events of the root and of its sibling scopes, not only its own. Several sinks may be subscribed at once; each reads the clock it was given.

The container or the scope that took a sink lets go of it as soon as its `destroy()` is over, after the dispose events it makes have reached the sink. Unsubscribing lets it go earlier. Destroying a scope releases the sinks taken through that scope only; destroying the root releases the sinks taken through the root only. A sink subscribed after the container or the scope is destroyed is never called, and `observe()` still answers a function to unsubscribe. A value that is not a function is refused with a `TypeError`.

### Size and cost

A build that does not ask for the observation is the build that never heard of it: its text is byte for byte the same. A build that asks for it adds, to each container, one helper class, two public members, a few private ones, and for each creator a wrapper method and the body under a second name. An observed container keeps the creator of every class provider, so a class provider that the accessor of the full open profile would have built in place is built by its creator instead.

The runtime bench measures the three modes. With `NEOSYRINGE_BENCH_OBSERVATION=off,on-no-subscriber,on-subscriber` it adds the observation axis to each case: the module sizes (`module.raw`, `module.min`, `module.gzip`) and every time metric are reported per mode, `on-subscriber` subscribing one sink that does nothing. The run of the twelve flat size-10 cases is in the [final observation benchmark](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/stage-j-final.md). Flat full open, module raw/min/gzip: off 33211/15368/4208, on with no subscriber 50396/23150/5883, on with one subscriber 50393/23147/5880.

## Helper types

The other exported types. Most are the pieces the types above are built from.

| Name | Meaning |
|------|---------|
| `AsyncDisposalMembers` | The `[Symbol.asyncDispose]` member of a container and a scope, typed only when the lib of the consumer declares it. |
| `ValueOf` | The value type a token carries. `never` when the type is not a token. |
| `ValuesOf` | The tuple of the values of a tuple of tokens, in the same positions. |
| `InputToken` | A token a scope may receive as a value: an interface token or a property token. A class is not one. |
| `InputEntry` | One scope value, `{ token, useValue }`. |
| `OverrideEntry` | One override pair, `[token, factory]`. |
| `InputGuard` | `unknown` when every value of `createScope` matches its token and no token is missing or extra, otherwise `never`. |
| `OverrideGuard` | `unknown` when every override factory returns the type of its token, otherwise `never`. |
| `ScopeArguments` | The argument list of `createScope` of a builder that has scope inputs. The values are optional when the list is empty. |
| `FactoryContext` | What a factory may use. It is not the container. See [Factory](#factory). |
| `DependencyRef` | An entry of `dependencies`: a token, or `{ all: token }`. |
| `RootRef` | The same type as `DependencyRef`, for the `roots` and `eager` of a closed container. |
| `Optimization` | `{ mode: 'open' }` or `{ mode: 'closed', roots, eager? }`. See [Profiles](/guide/profiles). |
| `RuntimeProfile` | `{ profile?: 'full' \| 'minimal' }`. |
| `Profile` | `'full'` or `'minimal'`. |
| `InitializationOptions` | How `initialize()` starts the async singletons, read at build time. See [Configuration](/api/configuration). |
| `BuilderCapabilities` | The members a builder has and a partial has not: `optimization`, `runtime` and `initialization`. |
| `ContainerFor` | The type `defineBuilderConfig` returns for a configuration. See [Container API](/api/container#corecontainer-and-container). |
| `IDisposable` | A service with a `dispose(): void` method. |
| `IAsyncDisposable` | A service with a `dispose(): Promise<void>` method. |
| `ObservationEvent` | One start or end of an operation of a container. See [Observation events and the state snapshot](#observation-events-and-the-state-snapshot). |
| `ObservationSink` | A function that receives each event. |
| `ObserveOptions` | The options of a subscription to the events. |
| `ObservationSnapshot` | The state and the counters of a container, as scalars. |
| `ObservationChannel` | What `observationChannel` needs of a channel: `publish` and `hasSubscribers`. |
