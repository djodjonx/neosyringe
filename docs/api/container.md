# Container API

The types of a container: what `defineBuilderConfig` returns, the scopes it creates, and the options of `initialize()`.

## CoreContainer and Container

**Type**

```ts
interface CoreContainer {
  resolve<T>(token: Token<T>): T;
  resolveAll<T>(token: Token<T>): T[];
  initialize(options?: InitializeOptions): Promise<void>;
  destroy(): Promise<void>;
  createScope(): this;
  // More members are listed under "The complete types, with `resolveMany` and `initialize({ signal })`".
}

interface Container extends CoreContainer {
  override<T>(token: Token<T>, factory: () => T): Promise<void>;
  clearOverrides(): Promise<void>;
  on(event: 'resolve', listener: (token: Token<unknown>, instance: unknown) => void): () => void;
}
```

**Details**

A container resolves services, starts the async ones and is destroyed. `defineBuilderConfig` returns a `Container` by default and a `CoreContainer` with `runtime: { profile: 'minimal' }`. `Container` adds the test API and `on`.

**Example**

`UserService` stands for any class of your application.

```ts
const container = defineBuilderConfig({ injections: [{ token: UserService }] });

await container.initialize();
const users = container.resolve(UserService);
await container.destroy();
```

**See also**

[Container lifecycle](/guide/container-states), [Scopes](/guide/scopes), [Profiles](/guide/profiles), [defineBuilderConfig](/api/functions#definebuilderconfig).

### The complete types, with `resolveMany` and `initialize({ signal })`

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
| `observe`, `stateSnapshot` | Both profiles, `observation: true` builds only: `undefined` in any other build, so both are optional on the type. See [Observation events and the state snapshot](/api/types#observation-events-and-the-state-snapshot). |

See [Container lifecycle](/guide/container-states), [Scopes](/guide/scopes) and [Profiles](/guide/profiles).

### The test API

`override`, `overrideMany` and `clearOverrides` exist in the type of the full profile, and work only in a build with the plugin option `testOverrides: true`. They return promises: await them. Without the option they reject with `NEO_TEST_API_DISABLED`. A build with `testOverrides: true` and `NODE_ENV=production` fails: the choice is made at build time, and the generated code does not read `process`.

An override replaces a **singleton**. Every override and every `clearOverrides()` resets all caches of that container, and every child of the container is reset too. Objects you resolved before keep pointing at the old dependencies: drop them. The mock is borrowed and is never disposed by the container. `override` of a `multi` token rejects with `NEO_OVERRIDE_MULTI_UNSUPPORTED`.

A child is a container, or a scope of one, that reads this container through `useContainer`, directly or through another child. A scope of this container is not a child. A child drops its instances as after its own `override`, consumers first, and keeps its own mocks: an async child needs `initialize()` again. The call first waits for a child that is initializing, being destroyed or running its own `override`. Meanwhile this container still resolves, and another test API call or `destroy()` on it rejects with `NEO_CONTAINER_BUSY`. While the children are reset, their reads and calls are `NEO_CONTAINER_BUSY` too: await the call on the parent before the next one. A child that fails to dispose stays failed, the call rejects with an `AggregateError`, and later calls skip that child.

A class and `useInterface<T>()` of that class are one token for `override` and `overrideMany`, as for `resolve`: the mock reaches every service that takes the token, whichever spelling you write, and `clearOverrides()` puts the real service back. The refusals of a `multi` token, of an alias and of a token twice in a batch hold for both spellings. When the built container cannot map a class to its `useInterface<T>()` registration, the check and the build refuse that class in `override` and in a literal `overrideMany` entry: `NEO_MISSING_PROVIDER`, reason `other-spelling`.

`overrideMany([[tokenA, factoryA], [tokenB, factoryB]])` replaces several tokens in one transition. The whole batch is checked first: a token twice (`NEO_OVERRIDE_DUPLICATE`), a factory that is not a function (`NEO_OVERRIDE_INVALID`) or a `multi` token refuses it, and then no factory is invoked, nothing is disposed and nothing changes. A valid batch runs one cleanup pass, so each owned singleton is disposed once, then installs every mock together. An async container needs `initialize()` again, as after `override`. An empty batch is checked against the state of the container and changes nothing. While one transition runs, a second `override`, `overrideMany` or `clearOverrides` rejects with `NEO_CONTAINER_BUSY`, and so do `destroy()` and `resolve()`.

An override targets the target of an alias: `override` of the alias itself is refused with `NEO_OVERRIDE_ALIAS_UNSUPPORTED`, with no change, and the message names the target (`cannot override an alias: override its target 'ConsoleLogger'`). In `overrideMany` the whole batch is refused. The override also reaches an alias whose target is a token the `useContainer` parent provides: the child override of that token is read first, in the reference emitter and in the optimized one, and the parent keeps its own object.

A factory that returns another type than its token is a compile error, with the public `Container` type and with the Program the ts-patch transformer builds. One limit: with `testOverrides` off, the generated member is `overrideMany(_entries: unknown)`, as `override(_token: unknown, _factory)` is. On the transformed Program of such a build, a wrong factory return compiles, and the call still rejects with `NEO_TEST_API_DISABLED` at run time.

### `on('resolve')`

The full profile has `on(event, listener)` for cross-cutting concerns such as logging, tracing or timing a factory, without wrapping each factory by hand. Unlike the test API it needs no build option and is meant for production too. It returns a function that unsubscribes.

- It fires on every successful `resolve()`, whether the instance came from a fresh factory call, a cached singleton, an override, or a `useContainer` parent or legacy container.
- Several listeners can be registered, each with its own unsubscribe function.
- A listener that throws is caught and ignored: it never breaks the resolution it observes and never stops the other listeners.
- `'resolve'` is the only event.

### resolve\<T\>(token: Token\<T\>): T

Resolve a service by its token. The return type is inferred from the token:

```typescript
const userService = container.resolve(UserService);                            // UserService
const logger = container.resolve(useInterface<ILogger>());                     // ILogger
const apiUrl = container.resolve(useProperty<string>(ApiService, 'apiUrl'));   // string
```

## AsyncContainer

**Type**

```ts
interface AsyncContainer extends CoreContainer {}
```

**Details**

Deprecated. `AsyncContainer` adds no method: it aliases `CoreContainer`, so a container of the minimal profile stays assignable. `initialize` lives on `CoreContainer`. The alias stays exported so existing imports keep compiling.

**Example**

`Database` stands for a class with an async factory.

```ts
const container: AsyncContainer = defineBuilderConfig({ injections: [{ token: Database }] });

await container.initialize();
const db = container.resolve(Database);
```

**See also**

[CoreContainer and Container](#corecontainer-and-container), [Async services](/guide/async).

## ContainerTemplate and BoundContainer

**Type**

```ts
type Profile = 'full' | 'minimal';

interface ContainerTemplate<I extends readonly InputToken[], P extends Profile> {
  createScope<const E extends readonly InputEntry[]>(...args: ScopeArguments<I, E>): BoundContainer<I, P>;
  destroy(): Promise<void>;
}

// What createScope answers: the API of the profile, except that createScope asks for values again.
type BoundContainer<I extends readonly InputToken[] = readonly [], P extends Profile = 'full'> =
  BoundCore<I, P> & (P extends 'full' ? FullMembers : unknown);
```

**Details**

A builder with a literal, non-empty `scopeInputs` is the model of its scopes, not a container that resolves (`ContainerFor`). An empty list is no input: the builder is a `Container` or a `CoreContainer` as before.

`Profile`, `ContainerTemplate` and `BoundContainer` are exported. `BoundCore` and `FullMembers` are not exported: they only name what the two profiles share.

**Example**

`requestToken` is the interface token of the current request, and `retries` a property token for a number of attempts.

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

**See also**

[Scopes](/guide/scopes#scope-inputs), [Profiles](/guide/profiles), [BuilderConfig](/api/types#builderconfig).

### The rules of a scope with inputs

- **Every input, once.** With a list written inline, a missing, an extra or a wrong-type value does not compile, and neither does a union of pairs one of which is incoherent (`InputGuard` checks each pair as a unit). A widened `readonly` array is checked pair by pair only: a pair that names a token with the wrong value type does not compile, but the checker does not count the entries, so a missing or a repeated entry compiles and is refused at run time with `NEO_SCOPE_INPUT_MISSING` or `NEO_SCOPE_INPUT_DUPLICATE`.
- **The checker cannot see identity.** Two interfaces with the same members have the same token type for the checker. Giving one for the other compiles; `createScope` refuses it at run time with `NEO_SCOPE_INPUT_MISSING` or `NEO_SCOPE_INPUT_UNKNOWN`. A token given twice is `NEO_SCOPE_INPUT_DUPLICATE` at run time too. See [errors](./errors.md#neo-scope-input-unknown).
- **The list is a literal.** A `scopeInputs` the checker cannot count (`readonly InputToken[]`, or an optional member) is rejected, like a profile that is not a literal. A class token is not an `InputToken`.
- **No partial.** `scopeInputs` is not a member of `PartialConfig`: `definePartialConfig({ scopeInputs })` is a type error (TS2353), and the build says `NEO_CONFIG_UNSUPPORTED` if it is reached from untyped code. A builder that extends a partial declares the inputs itself, and a partial that needs one lists it in `expects`.
- **Not a parent.** `useContainer` takes a `CoreContainer` or a plain record. A template or a bound scope is neither, so it is refused as a parent.
- **The model, untyped.** Called from JavaScript, the model's `resolve`, `resolveAll`, `resolveMany` and `initialize` throw `NEO_SCOPE_INPUTS_UNBOUND`. On the program the plugin rewrites, the exported container is typed by the generated class, which does have those members: `tsc` and `neosyringe-check build` still refuse such a call written on the template, and the run-time refusal holds everywhere.
- **Values are borrowed.** `destroy()` of a scope disposes the singletons the scope owns, never a value it was given: an input is a borrowed `value` and has no disposal slot. See [states and ownership](/guide/scopes#scope-inputs).
- **First construction sees them.** A lazy singleton, an `eager` root of a closed container and an async singleton read the values when they are first built. A closed container does not export an input: `scope.resolve(requestToken)` is `NEO_ROOT_NOT_EXPORTED` there, at build time when the call is visible.
- **A destroyed scope releases its values.** The map it was built with, and the borrowed mark it set on each value it resolved, so the scope does not keep the objects you gave it alive. A `destroy()` refused with `NEO_CONTAINER_BUSY` (during an `override`) closes nothing and releases nothing: the scope still answers its values. A destroyed container throws `NEO_CONTAINER_DESTROYED`.

### On the program the plugin rewrites

Both emitters write the same members, in the four combinations of profile and mode. On the program the plugin rewrites, the exported container is typed by this class: `createScope` takes `{ values: readonly { token, useValue }[] }` there, with the tokens as string ids, and that class has `resolve`. See [Container API](#containertemplate-and-boundcontainer).

So `tsc` and `neosyringe-check build` also read the compiler's errors of your source inside each call of `createScope`, `resolve`, `resolveAll`, `resolveMany` and `initialize` on a template, and of `createScope` on a bound scope. Such an error stops the build at its source line, with the compiler's code and text, and no file is written. A wrong, missing or extra value of a list written inline is one, and so is a `resolve` on the template. A `// @ts-expect-error` used on such a call is honoured, and one that suppresses nothing is still an error.

- The call is read when it is written `template.createScope(...)` or `template['createScope'](...)`, the template passed as a parameter included. A destructured method (`const { createScope } = requests`) is not checked.
- A factory written inside a builder is copied into the generated class: a `// @ts-expect-error` on a scope call there is still reported as unused.
- A bundler checks no type: run `tsc --noEmit` beside it.

The same holds for `override`, `overrideMany` and `resolveMany` of a full container, with or without `testOverrides`, and for the context a factory receives: on the program the plugin rewrites, the factory is checked against its token for a class, an interface and a property token alike, and `override`, `overrideMany` and `resolveMany` take no bare `string`. `resolve` and `resolveAll` of the generated context still take `token: unknown`, and `createScope` still takes string ids. The transformer writes `useInterface<X>()` as `"id" as string & { __brand: 'InterfaceToken'; __type: X }` and `useProperty<T>(C, 'n')` as the same id typed `PropertyToken` with the `__class` of the source type (`unknown` when `C` is defaulted, `InstanceType<C>` otherwise), so the checker reads the interface type and the class. The emitted JavaScript is the same string `"id"`, and the bundler path, which does not type-check the generated text, keeps the plain string.

## InitializeOptions and AbortSignalLike

**Type**

```ts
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

**Details**

`AbortSignalLike` is the part of an `AbortSignal` that the container reads. It is declared here, not taken from the DOM lib, so the package types compile with `lib: ["ES2021"]` and no `@types/node`. A real `AbortSignal` is assignable to it, so `new AbortController().signal` and `AbortSignal.timeout(ms)` are passed as they are. A string, or an options object with another member, is a compile error.

`InitializeOptions` has one optional member. What `signal` does, how a join behaves and which error a cancelled initialization ends with are below, under [Cancelling an initialization](#cancelling-an-initialization).

**Example**

```ts
const controller = new AbortController();
const ready = container.initialize({ signal: controller.signal });

// Later, when the caller gives up:
controller.abort(new Error('startup cancelled'));
```

**See also**

[Cancelling an initialization](#cancelling-an-initialization), [Container lifecycle](/guide/container-states), [Async services](/guide/async).

### Cancelling an initialization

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

### What happens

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

In the first sample, `clientToken` is the token of an API client, `Client` its class and `work` an async function that loads its configuration and stops on the signal.

`FactoryContext.signal` is the signal of the initialization the factory runs for. It aborts with the same reason as your signal, and with a `NEO_CONTAINER_DESTROYED` error when `destroy()` is called while the factory runs. Pass it to whatever the factory waits on:

<<< @/../examples/new-api/concurrency.ts#signal

In the second sample, `ILoggedConfig` is a configuration that holds a logger, `ILogger` the logger interface and `ConsoleLogger` the class behind it.

A factory reads the other services it needs from the same context:

<<< @/../examples/new-api/factories.ts#typed-factory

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

### A deadline is yours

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

### Sync containers

A container with no async work has nothing to cancel while it runs. `initialize({ signal })` with a signal that is already aborted rejects with `signal.reason` before the eager roots run, and leaves the container as it was. A signal that is not aborted changes nothing, and its factories get a signal that never aborts.


## Disposal

The rules behind [Cleaning up](/guide/disposable): when the build finds a disposer, in which order it calls them, what the container never closes.

### How disposal works

NeoSyringe detects the disposer at compile time by inspecting the class's declared type: a `dispose` method, or a method keyed by `Symbol.dispose` or `Symbol.asyncDispose`. The generated `destroy()` method:

1. Calls the disposer of each cached singleton **in reverse dependency order** (dependents before dependencies)
2. Checks `instances.has()` first — services never resolved are skipped
3. Clears the instance cache last

When a container has a disposal slot, `destroy()` calls the disposers in reverse dependency order. A disposer is awaited before the services it depends on when its class declares an asynchronous disposer, or when the value was built by a factory. Every other disposer is called without waiting. The services such a disposer depends on are disposed after the disposers that do not wait, one after the other. `destroy()` resolves when every promise has settled. A rejection is gathered, the dependency is still disposed, and `destroy()` rejects with one `AggregateError`.

### Standard protocols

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

### `Symbol.asyncDispose` and `await using`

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
