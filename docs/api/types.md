# Types

Type definitions for NeoSyringe.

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
type Constructor<T = unknown> = new (...args: unknown[]) => T;
```

Represents any class constructor.

## Token

```typescript
type Token<T = any> = Constructor<T> | InterfaceToken<T> | PropertyToken<T, any>;
```

A token that can be resolved by the container:

- **Constructor**: A class reference (e.g., `UserService`)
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

### The context: `resolveMany` and `signal` <Badge type="tip" text="main only" />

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

<<< @/../examples/new-api/factories.ts#typed-factory

The registration lists the token the factory resolves in `dependencies`.

### What the build checks in a factory <Badge type="tip" text="main only" />

- **`dependencies` is required** in strict validation, even as `[]`. A factory without it fails the build with `NEO_FACTORY_DEPENDENCIES_REQUIRED`. The TypeScript type of an injection still lets you omit it: the type does not warn you, the build does.
- An entry is a token, or `{ all: token }` for `resolveAll`.
- The factory receives a `FactoryContext` with `resolve`, `resolveAll`, `resolveMany` and `signal`. It has no `initialize`, `destroy`, `override`, `on` or `createScope`. `signal` aborts when the initialization the factory runs for is cancelled or the container is destroyed; a factory called outside an initialization gets one that never aborts (see [What a factory sees](#what-a-factory-sees)).
- A literal `ctx.resolve(T)`, `ctx.resolveAll(T)` or an element of a literal `ctx.resolveMany([...])` for a token that is not in `dependencies` fails the strict build with `NEO_UNDECLARED_FACTORY_DEP`, at the call (`resolveAll` needs `{ all: T }`). The build reads only an inline factory, a parameter it can follow and a token it can read: a helper that receives the context, a destructured parameter, an alias of the context, a provider written elsewhere and a list that is not a literal are not read, and `validation: 'compatible'` does not check. In those cases the same token throws `NEO_UNDECLARED_FACTORY_DEP` when the factory asks for it at run time.
- The context is only valid while the factory runs. Keeping it and calling it later, or reading its `signal`, throws `NEO_FACTORY_CONTEXT_EXPIRED`.
- A factory may return a value or a promise. A promise makes the token async: `initialize()` waits for it.
- An async factory cannot be `lifecycle: 'transient'`: the build fails with `NEO_ASYNC_TRANSIENT`.
- A factory that calls `resolve` or `resolveAll` directly on a captured container, such as `otherContainer.resolve(Dep)`, fails the build with `NEO_UNDECLARED_FACTORY_DEP` ("resolves a captured container instead of its context"). Only indirect access is out of reach of the build: a helper function that holds the container, or a receiver that is not a plain variable. Nothing checks it. Pass the value in as a token instead.

## Injection

A single injection definition: what to register and how it is built.

### The fields on main, with `useExisting` <Badge type="tip" text="main only" />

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

## Alias <Badge type="tip" text="main only" />

```typescript
type Alias<T extends Token<unknown>, U extends Token<unknown>> = {
  readonly token: T;
  readonly useExisting: U;
  readonly scoped?: boolean;
  // provider, useFactory, useValue, lifecycle, ownership, multi and dependencies: never
} & ([ValueOf<U>] extends [ValueOf<T>] ? unknown : never);
```

The shape of an alias registration, and the check the `injections` list applies to every `useExisting`. The pair is valid when the value of the target is assignable to the value of the token: a class instance, the `T` of `useInterface<T>()`. A subtype is accepted, a wrong type is a type error on the registration, and `Alias<typeof Service, typeof Other>` is `never` when `Other` has not the value of `Service`. The build checks the same relation with the checker, because the structure of two interfaces does not tell them apart at run time.

## PartialConfig

```typescript
interface PartialConfig {
  injections?: Injection[];
  expects?: Array<Token<any>>;
}
```

A reusable configuration block.

| Property | Type | Description |
|----------|------|-------------|
| `injections` | `Injection[]` | Services provided by this partial |
| `expects` | `Array<Token<any>>` | Token references expected from the host container |

The `expects` field accepts the same token expressions used in `token:` fields:
- `useInterface<T>()` for interface tokens
- A class constructor for class tokens

See [definePartialConfig](/api/functions#definepartialconfig) for usage.

## BuilderConfig

The main configuration of a container.

### The fields on main, with `scopeInputs` <Badge type="tip" text="main only" />

```typescript
interface BuilderConfig extends PartialConfig, BuilderCapabilities {
  name?: string;
  scopeInputs?: readonly InputToken[];
  extends?: readonly PartialConfig[];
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
| `scopeInputs` | `readonly InputToken[]` | The values each scope is given: a literal list of `useInterface<T>()` and `useProperty(...)` tokens. The builder then returns a `ContainerTemplate`. See [ContainerTemplate and BoundContainer](#containertemplate-and-boundcontainer) |
| `extends` | `PartialConfig[]` | Inherit from partials |
| `useContainer` | `CoreContainer \| Record<string, unknown>` | Parent container |
| `optimization` | `Optimization` | `{ mode: 'open' }` (default) or `{ mode: 'closed', roots, eager? }`. See [From Open to Closed](/guide/closed-mode) |
| `runtime` | `RuntimeProfile` | `{ profile: 'full' \| 'minimal' }`. See [Profiles](/guide/profiles) |

## CoreContainer and Container

A container resolves services, starts the async ones and is destroyed.

### The methods on main, with `resolveMany` and `initialize({ signal })` <Badge type="tip" text="main only" />

Two profiles, two types:

```typescript
interface CoreContainer {
  resolve<T>(token: Token<T>): T;
  resolveAll<T>(token: Token<T>): T[];
  resolveMany<const T extends readonly Token<unknown>[]>(tokens: T): ValuesOf<T>;
  initialize(options?: InitializeOptions): Promise<void>;
  destroy(): Promise<void>;
  createScope(): this;
  // Present only in a build with the `observation` option, hence optional here.
  observe?(sink: ObservationSink, options?: ObserveOptions): () => void;
  stateSnapshot?(): ObservationSnapshot;
}

interface Container extends CoreContainer {
  override<T>(token: Token<T>, factory: () => T): Promise<void>;
  overrideMany<const E extends readonly OverrideEntry[]>(entries: E & OverrideGuard<E>): Promise<void>;
  clearOverrides(): Promise<void>;
  on(
    event: 'resolve',
    listener: (token: Token<unknown>, instance: unknown) => void,
  ): () => void;
}

type ContainerFor<C> = C extends { runtime: { profile: 'minimal' } } ? CoreContainer : Container;
```

`defineBuilderConfig` returns `ContainerFor<C>`: a `Container` by default, a `CoreContainer` with `runtime: { profile: 'minimal' }`. `AsyncContainer` is a deprecated alias that adds nothing to `CoreContainer`.

| Method | Meaning |
|--------|---------|
| `resolve` | One instance. Throws `NEO_NOT_INITIALIZED` before `initialize()` when the graph has async work. |
| `resolveAll` | A new array with every `multi: true` contribution. |
| `resolveMany` | The values of several tokens as a tuple, in the order of the tokens, resolved one by one like `resolve`. The first error stops the batch. |
| `initialize` | Brings async singletons to ready. Immediate when there is nothing to start. `initialize({ signal })` can be cancelled, see [InitializeOptions](#initializeoptions-and-abortsignallike). |
| `destroy` | Final and idempotent. Closes the singletons this container owns. |
| `[Symbol.asyncDispose]` | Calls `destroy()`, so a container and a scope are `await using` resources. Typed only when the consumer's lib declares `Symbol.asyncDispose` (`AsyncDisposalMembers`); it is on `CoreContainer`, `Container`, `ContainerTemplate` and every scope. See [Disposable Services](/guide/disposable#await-using). |
| `createScope` | A new container with empty caches and the same parents. |
| `override`, `clearOverrides` | Full profile, `testOverrides: true` builds only. Awaited. Reset all caches. |
| `overrideMany` | Full profile, `testOverrides: true` builds only. Awaited. The whole batch is checked first, then one transition (one cleanup pass) installs every mock. A refused batch changes nothing. Refusals: `NEO_OVERRIDE_DUPLICATE`, `NEO_OVERRIDE_INVALID`, `NEO_OVERRIDE_MULTI_UNSUPPORTED`, `NEO_CONTAINER_BUSY`, `NEO_CONTAINER_DESTROYED`, `NEO_CONTAINER_FAILED`, `NEO_TEST_API_DISABLED`. A factory that returns another type than its token is a compile error (`OverrideGuard`). |
| `on` | Full profile. Fires on every successful single `resolve`. Returns an unsubscribe function. |
| `observe`, `stateSnapshot` | Both profiles, `observation: true` builds only: `undefined` in any other build, so both are optional on the type. See [Observation events and the state snapshot](#observation-events-and-the-state-snapshot). |

See [Container lifecycle](/guide/container-states), [Scopes](/guide/scopes) and [Profiles](/guide/profiles).

## InitializeOptions and AbortSignalLike <Badge type="tip" text="main only" />

```typescript
interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

interface InitializeOptions {
  readonly signal?: AbortSignalLike;
}
```

`AbortSignalLike` is the part of an `AbortSignal` that the container reads. It is declared here, not taken from the DOM lib, so the package types compile with `lib: ["ES2021"]` and no `@types/node`. A real `AbortSignal` is assignable to it, so `new AbortController().signal` and `AbortSignal.timeout(ms)` are passed as they are. A string, or an options object with another member, is a compile error.

`InitializeOptions` has one optional member. What `signal` does, how a join behaves and which error a cancelled initialization ends with are below, under [Cancelling an initialization](#cancelling-an-initialization).

### Cancelling an initialization <Badge type="tip" text="main only" />

`initialize({ signal })` takes the signal of an `AbortController`. It is opt-in: a call with no options behaves as it always did.

```typescript
const controller = new AbortController();
const ready = container.initialize({ signal: controller.signal });

// Later, when the caller gives up:
controller.abort(new Error('startup cancelled'));
await ready.catch((error) => {
  // `error` is the object that was passed to abort(), not a copy.
});
```

The option is `InitializeOptions`, one optional member `signal`. Its type is `AbortSignalLike`, the members of an `AbortSignal` that the container reads, written out so the types need neither the DOM lib nor `@types/node`. A real `AbortSignal`, an `AbortSignal.timeout(ms)` and a hand-made object with the same members are all accepted (also with `lib: ["ES2021"]`, without the DOM lib). The generated file declares the same shape for itself and reads `AbortController` from `globalThis` when it is needed; a runtime without that global gets a stand-in with the same members. A listener of that stand-in that throws does not stop the others: the error is reported to the host as an unhandled rejection, and the abort goes on.

### What happens <Badge type="tip" text="main only" />

- **Aborted before the start.** No factory runs, and a `useContainer` parent is not asked to initialize. The promise rejects with `signal.reason` and the container ends failed with that reason as its failure: the next `initialize()` rejects with it, `resolve()` throws `NEO_CONTAINER_FAILED` with it as `cause`.
- **Aborted while it runs.** Two promises are kept. The one you wait on rejects at once with `signal.reason`, the same object. The other is the real work. It ends when the factories that were running have returned and the rollback has run. No new step starts after the abort. `ready` is never published.
- **A factory that honours the signal.** One that rejects when `ctx.signal` aborts, with `signal.reason` or with an error of its own, ends the work at once: the container is failed with that error as its failure, what was built before is closed once, and the promise you waited on already has `signal.reason`. With `destroy()` the factory sees a `NEO_CONTAINER_DESTROYED` reason, `destroy()` ends as soon as the factory has rejected and the close has run, and the promise of `initialize()` rejects with the factory's error.
- **A factory that ignores the signal.** It cannot be interrupted. When it finally returns, its owned value is stored and journaled like any other, and the rollback disposes it once. Until the work ends the container is not resolvable: `resolve()` throws `NEO_NOT_INITIALIZED`, and `createScope`, `override`, `overrideMany` and `clearOverrides` throw `NEO_CONTAINER_BUSY`.
- **Not a signal.** Untyped code that passes an `options.signal` that is `null`, or has no `addEventListener` and `removeEventListener`, gets a rejected `TypeError`, never a throw, and nothing starts.
- **A ready container ignores a later signal.** `initialize({ signal })` on a ready container resolves, even when the signal is already aborted, and nothing is destroyed. The listener on your signal is removed when the work settles, ok, failed or aborted, so a signal you reuse collects no listener.

### Joining a running initialization

While an initialization runs, and also after its signal aborted while the work is still running, a second `initialize()` with no options, or with the same signal, returns the very promise the first call returned (`===`). A different signal is refused with `NEO_INIT_OPTIONS_CONFLICT`, and so is a signal passed after a first call that had none. The refusal changes nothing: the first call keeps running.

```text
NEO_INIT_OPTIONS_CONFLICT: [App] initialize() is running with another signal
```

### What a factory sees

`FactoryContext.signal` is the signal of the initialization the factory runs for. It aborts with the same reason as your signal, and with a `NEO_CONTAINER_DESTROYED` error when `destroy()` is called while the factory runs. Pass it to whatever the factory waits on:

<<< @/../examples/new-api/concurrency.ts#signal

- A factory called outside an initialization (a sync factory resolved after `ready`) gets a signal that never aborts. It is one object, shared by every such call and by every scope of the container class: a listener added to it is never called and never removed. Do not add one per call, because with transient or per-scope factories they would pile up. `_neoSignal` answers it.
- The context expires with the factory call like the rest of it: reading `signal` later throws `NEO_FACTORY_CONTEXT_EXPIRED`.
- `signal` is an accessor of the prototype of the context, not an own property. `ctx.signal` and `const { signal } = ctx` read it. `{ ...ctx }` does not copy it and `Object.keys(ctx)` does not list it. The context also has one own function member, `__neoRead`, which holds the expiry check and returns only the signal: it gives no access to the container. Build the context of a test double by hand, not by copying a real one.
- The signal is the signal of one initialization. Do not use it to carry data of a request.

### Destroy during an initialization

`destroy()` marks the container as closing, installs its own promise, and only then aborts the signal the factories hold, so a listener that calls `destroy()` gets the same promise and a `resolve()` from it throws `NEO_CONTAINER_DESTROYED`. The promise of `destroy()` resolves after the factories that were running have returned and the close has run, so a factory that ignores the signal delays it. With the default sequential initialization (no `concurrency`, or `1`) a destroy starts no further step either, and no eager root: the step that runs is waited for, its late value is journaled and closed, and the call resolves. With `concurrency` above 1 the scheduler starts no queued job once `destroy()` has begun; the jobs that run are waited for and closed, no eager root starts, and the call without options still resolves. The promise of `initialize()` is not rejected early by a destroy: it ends with the work, as before.

### The errors

| What happened | `initialize()` rejects with | The container |
|---------------|-----------------------------|---------------|
| The signal aborts, and the work then ends by the abort | `signal.reason`, the same object, at the moment of the abort | Failed, with `signal.reason` as its failure |
| The signal aborts, then a factory throws `E` | `signal.reason` (the caller was already told) | Failed. The failure is `E`, or a wrapper (same message, `cause` `E`, `cleanupErrors`) when a `dispose` threw during the rollback |
| A factory throws `E` before any abort | `E`, or the wrapper | Failed |
| `concurrency` above 1 and two factories throw | an `AggregateError`, see above | Failed |

The work keeps the first failure it meets: a factory error that is thrown before the next check wins over the abort reason, and the abort reason is what the check throws when nothing failed first. Cleanup errors keep the wrapper described under [When initialization fails](/guide/container-states#when-initialization-fails). No rejection is left unobserved: the work promise is always read, also after the caller stopped waiting.

### A deadline is yours <Badge type="tip" text="main only" />

The container has no timeout and never will pick one. A deadline is a signal you build: `AbortSignal.timeout(ms)` where your runtime has it, or an `AbortController` with a timer that you clear in `finally`:

```typescript
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(new Error('startup took too long')), 10_000);
try {
  await container.initialize({ signal: controller.signal });
} finally {
  clearTimeout(timer);
}
```

A deadline does not interrupt JavaScript. After it, the promise you waited on is rejected, but a factory that ignores the signal is still running, and its value is still closed when it returns. The container is never reported destroyed, and a dependency a running factory uses is never closed, because of a timeout. Forcing the process to stop is a decision of the process or the server; the container never calls `process.exit`.

### Sync containers <Badge type="tip" text="main only" />

A container with no async work has nothing to cancel while it runs. `initialize({ signal })` with a signal that is already aborted rejects with `signal.reason` before the eager roots run, and leaves the container as it was. A signal that is not aborted changes nothing, and its factories get a signal that never aborts.

## Disposal

The rules behind [Cleaning up](/guide/disposable): when the build finds a disposer, in which order it calls them, what the container never closes.

### How disposal works

NeoSyringe detects the disposer at compile time by inspecting the class's declared type: a `dispose` method, or a method keyed by `Symbol.dispose` or `Symbol.asyncDispose` <Badge type="tip" text="main only" />. The generated `destroy()` method:

1. Calls the disposer of each cached singleton **in reverse dependency order** (dependents before dependencies)
2. Checks `instances.has()` first — services never resolved are skipped
3. Clears the instance cache last

When a container has a disposal slot, `destroy()` calls the disposers in reverse dependency order. A disposer is awaited before the services it depends on when its class declares an asynchronous disposer, or when the value was built by a factory. Every other disposer is called without waiting. The services such a disposer depends on are disposed after the disposers that do not wait, one after the other. `destroy()` resolves when every promise has settled. A rejection is gathered, the dependency is still disposed, and `destroy()` rejects with one `AggregateError`.

### Standard protocols <Badge type="tip" text="main only" />

One method releases one instance, and it is called once, on the instance itself. The order is the one the generated code tries at run time:

| Order | Method | Used when |
|-------|--------|-----------|
| 1 | `dispose()` | it is a function, own or inherited |
| 2 | `[Symbol.asyncDispose]()` | no callable `dispose`, and the method is not `null` or `undefined` |
| 3 | `[Symbol.dispose]()` | none of the above |

- A class with three methods runs `dispose()` only. If you want the others, call them from `dispose()`.
- A `dispose` that is not a function gives way to the symbols. A symbol member that is neither a function, `null` nor `undefined` is refused: `destroy()` reports a `TypeError` with the message `disposal protocol must be callable` and still releases the other services.
- Everything a disposer returns is awaited when it is a promise, whatever its declared type: a `dispose(): void` that returns a pending promise at run time is awaited too. Every failure is collected, the cleanup goes on, and `destroy()` rejects with one `AggregateError` that lists them all.
- The build finds a symbol-keyed method through the TypeScript checker, by the identity of the symbol, never by the text of a name. A method called `'Symbol.dispose'`, or keyed by another `unique symbol`, is not a disposer. With no disposable lib in the program the symbols do not exist for the checker and the build finds only `dispose()`.
- A singleton returned by a factory is looked at when it is disposed: a value that is not an object or a function is skipped, and the three methods are tried in the order above. Transients, values, borrowed results, parent services, scope inputs, aliases' targets owned elsewhere and `override()` mocks are never disposed by this container, as before.

The symbols are read from `Symbol` when a value is disposed, never when the module loads, and nothing is installed on `Symbol`. A runtime that has no `Symbol.dispose` simply never finds one.

### `Symbol.asyncDispose` and `await using` <Badge type="tip" text="main only" />

A container and a scope are `await using` resources when the consumer's TypeScript lib declares `Symbol.asyncDispose`: `[Symbol.asyncDispose]()` calls `destroy()`.

```typescript
// tsconfig: "lib": ["ES2022", "ESNext.Disposable"]
async function handle(request: Request) {
  await using scope = container.createScope();
  return scope.resolve(Handler).run(request);
} // scope.destroy() ran here; the parent container is open
```

- The scope is closed when the block ends. The parent stays open. A scope made from a `scopeInputs` template is released the same way, and so is the template itself.
- The language decides what happens to the errors. When the body throws and the disposal fails too, you get a `SuppressedError`: `error` is the disposal failure (an `AggregateError` from `destroy()`) and `suppressed` is the error of the body.
- There is no synchronous `using`: the cleanup may be asynchronous, so a container has no `[Symbol.dispose]()` and `using scope = container.createScope()` is a compile error.
- The type is added only when the lib has the symbol. A consumer without `ESNext.Disposable` sees no new member and no missing global type, and the minimum TypeScript version does not change. `destroy()` ends a container everywhere.
- Where the runtime has no `Symbol.asyncDispose` the protocol does not exist: the container, the scope and the bound scope get no `[Symbol.asyncDispose]` and no property named `"undefined"` (the base class they extend is empty). `await container.destroy()` works on every runtime. No `Symbol.for` stand-in is installed, and NeoSyringe adds no polyfill.

### Constraints

::: warning Singletons Only
Only singleton services (the default lifecycle) are disposed. Transient services are not cached, so `destroy()` cannot track them. Manage transient resource cleanup in your own code.
:::

::: tip Factories, values, mocks, parents
A singleton factory is disposed when its result has a callable `dispose`. Opt out with `ownership: 'borrowed'` when someone else owns that object. `useValue` is never disposed. An `override()` mock is never disposed. A child never disposes a parent reference.
:::

## Observation events and the state snapshot <Badge type="tip" text="main only" />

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

Every field is a scalar: an event holds no service, token object, error message or stack. What each field means, when events are published and what the counters count are in [Observability](/guide/observability).

`observationChannel` takes anything with `publish(message)`, a Node `diagnostics_channel` channel included. The package imports nothing from Node, so the types need no `@types/node`. A sink that is not a function, a clock that is not a function, a channel with no `publish`, and an event field that does not exist (`event.value`, `event.message`) are compile errors. The minimal profile has `observe` and `stateSnapshot` and still has no `on` and no `override`.

## ContainerTemplate and BoundContainer <Badge type="tip" text="main only" />

A builder with a literal, non-empty `scopeInputs` is the model of its scopes, not a container that resolves (`ContainerFor`). An empty list is no input: the builder is a `Container` or a `CoreContainer` as before.

```typescript
type Profile = 'full' | 'minimal';

interface ContainerTemplate<I extends readonly InputToken[], P extends Profile> {
  createScope<const E extends readonly InputEntry[]>(...args: ScopeArguments<I, E>): BoundContainer<I, P>;
  destroy(): Promise<void>;
}

// What createScope answers: the API of the profile, except that createScope asks for values again.
type BoundContainer<I extends readonly InputToken[] = readonly [], P extends Profile = 'full'> =
  BoundCore<I, P> & (P extends 'full' ? FullMembers : unknown);
```

`Profile`, `ContainerTemplate` and `BoundContainer` are exported. `BoundCore` and `FullMembers` are not exported: they only name what the two profiles share.

```typescript
const requests = defineBuilderConfig({
  scopeInputs: [requestToken, retries],
  injections: [{ token: Handler }],
});
const scope = requests.createScope({
  values: [
    { token: retries, useValue: 3 },                       // any order
    { token: requestToken, useValue: { id: 'r1' } },
  ],
});
scope.resolve(requestToken);    // the object you gave, not a copy
requests.resolve(requestToken); // does not compile: the template has no resolve
```

- **Every input, once.** With a list written inline, a missing, an extra or a wrong-type value does not compile, and neither does a union of pairs one of which is incoherent (`InputGuard` checks each pair as a unit). A widened `readonly` array is checked pair by pair only: a pair that names a token with the wrong value type does not compile, but the checker does not count the entries, so a missing or a repeated entry compiles and is refused at run time with `NEO_SCOPE_INPUT_MISSING` or `NEO_SCOPE_INPUT_DUPLICATE`.
- **The checker cannot see identity.** Two interfaces with the same members have the same token type for the checker. Giving one for the other compiles; `createScope` refuses it at run time with `NEO_SCOPE_INPUT_MISSING` or `NEO_SCOPE_INPUT_UNKNOWN`. A token given twice is `NEO_SCOPE_INPUT_DUPLICATE` at run time too. See [errors](./errors.md#thrown-at-run-time-by-the-generated-container).
- **The list is a literal.** A `scopeInputs` the checker cannot count (`readonly InputToken[]`, or an optional member) is rejected, like a profile that is not a literal. A class token is not an `InputToken`.
- **No partial.** `scopeInputs` is not a member of `PartialConfig`: `definePartialConfig({ scopeInputs })` is a type error (TS2353), and the build says `NEO_CONFIG_UNSUPPORTED` if it is reached from untyped code. A builder that extends a partial declares the inputs itself, and a partial that needs one lists it in `expects`.
- **Not a parent.** `useContainer` takes a `CoreContainer` or a plain record. A template or a bound scope is neither, so it is refused as a parent.
- **The model, untyped.** Called from JavaScript, the model's `resolve`, `resolveAll`, `resolveMany` and `initialize` throw `NEO_SCOPE_INPUTS_UNBOUND`. On the program the plugin rewrites, the exported container is typed by the generated class, which does have those members: the typed contract holds on the source program, and the run-time refusal holds everywhere.
- **Values are borrowed.** `destroy()` of a scope disposes the singletons the scope owns, never a value it was given: an input is a borrowed `value` and has no disposal slot. See [states and ownership](/guide/scopes#scope-inputs).
- **First construction sees them.** A lazy singleton, an `eager` root of a closed container and an async singleton read the values when they are first built. A closed container does not export an input: `scope.resolve(requestToken)` is `NEO_ROOT_NOT_EXPORTED` there, at build time when the call is visible.
- **A destroyed scope releases its values.** The map it was built with, and the borrowed mark it set on each value it resolved, so the scope does not keep the objects you gave it alive. A `destroy()` refused with `NEO_CONTAINER_BUSY` (during an `override`) closes nothing and releases nothing: the scope still answers its values. A destroyed container throws `NEO_CONTAINER_DESTROYED`.

### resolve\<T\>(token: Token\<T\>): T

Resolve a service by its token. The return type is inferred from the token:

```typescript
const userService = container.resolve(UserService);                            // UserService
const logger = container.resolve(useInterface<ILogger>());                     // ILogger
const apiUrl = container.resolve(useProperty<string>(ApiService, 'apiUrl'));   // string
```
