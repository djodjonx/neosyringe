# Error Reference

All errors reported by NeoSyringe — in the IDE, the CLI, and at build time.

## Stable codes (`NEO_*`)

The `NEO_*` codes are the machine-readable contract. The message text may change; the code does not. The CLI prints the code in the `code` field of each error with `--json` (`packages/cli/src/report.ts:135`). The plugin prints each build error as the CLI does: `<file>:<line>:<col> error <CODE>`, the message, the dependency chain and the fix, with the file relative to the bundler root (`packages/unplugin/src/buildErrors.ts`). esbuild reports one error per block, Rollup and Vite point at the first one, webpack and Rspack print the blocks with no stack. An error that carries no code prints its type in place of the code.

Each code below exists in `packages/*/src`. `tests/e2e/t20-docs-examples.test.ts` checks that every code listed on this page does, and runs the ones marked "run" to see them raised.

### Reported at build time <Badge type="tip" text="main only" />

| Code | Raised when | Run |
|------|-------------|-----|
| `NEO_CONFIG_UNSUPPORTED` | A configuration shape the build cannot read: a non-literal `runtime.profile`, `useValue` declared `owned`, `mode: 'open'` with `roots`. For `initialization`: a `concurrency` that is not a positive integer literal (`0`, a negative number, `1.5`, a variable, a string), a spread or computed member, an `initialization` that is not an object literal (`packages/core/src/analyzer/parsers/ConfigParser.ts:215`), and a partial that declares `initialization` (`packages/core/src/analyzer/collectors/ConfigCollector.ts:1059`). For `scopeInputs`: a list that is not a literal array, a spread, an element that is not a `useInterface<T>()` or `useProperty(...)` token (a class token, `{ token, multi: true }`), an alias (`useExisting`) that carries a `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `dependencies` or `multi`, an alias whose token is a property token, and an alias listed in `optimization.eager` (list its target; `packages/core/src/analyzer/parsers/InjectionParser.ts:410` to `:405`, `packages/core/src/analyzer/parsers/ConfigParser.ts:397`), and a partial that declares `scopeInputs` (not supported in a partial in this version, `packages/core/src/analyzer/parsers/ConfigParser.ts:266`). Each is reported at its own element, or at the list (`packages/core/src/analyzer/parsers/ConfigParser.ts:258` to `:276`). Also a configuration argument, an `injections` list, an `extends` list, or an element of those lists that is not written inline (`packages/core/src/analyzer/collectors/ConfigCollector.ts:321`, `:418`, `:445`, `:808` and `:813`); a shorthand, a spread assignment, a string key or a computed key inside a registration (`packages/core/src/analyzer/parsers/InjectionParser.ts:148`); and `lifecycle`, `multi`, `scoped` or `useFactory` when the value is not a static literal (`packages/core/src/analyzer/parsers/InjectionParser.ts:159`, `:167`, `:175` and `:184`). The literal is the flow type at the use (`packages/core/src/analyzer/parsers/InjectionParser.ts:514`). A spread, a string key or a computed key of the configuration object is the same code (`packages/core/src/analyzer/collectors/ConfigCollector.ts:852`). An `extends` element that is not a partial is too (`packages/core/src/analyzer/collectors/ConfigCollector.ts:834`), and so is a `definePartialConfig(...)` call inside `extends`, reported at the call (`packages/core/src/analyzer/collectors/ConfigCollector.ts:822`): declare the partial in a const and list that const. A `defineBuilderConfig` call that is neither assigned to a variable nor `export default` is the same code, reported at the call (`packages/core/src/analyzer/snapshot.ts:187`). | yes |
| `NEO_FACTORY_DEPENDENCIES_REQUIRED` | A factory has no `dependencies` list in strict validation. In `compatible` it is a warning (the factory is opaque). | yes |
| `NEO_ASYNC_TRANSIENT` | An async factory with `lifecycle: 'transient'`. | yes |
| `NEO_DISPOSABLE_TRANSIENT_CAPTURED` | A singleton captures a disposable transient, including through a chain of non-disposable transients. A singleton with `scoped: true` is still refused. A transient consumer, including one with `scoped: true`, is not. Strict is an error. `validation: 'compatible'` is a warning only on the core analyzer (`packages/core/src/analyzer/validators/DisposableTransientCaptureValidator.ts:304`). The plugin and the CLI stay strict (`packages/unplugin/src/session.ts:947`, `packages/cli/src/index.ts:186`). | yes |
| `NEO_DUPLICATE_PROVIDER` | A simple token is registered twice, in the same container, a parent or a partial. A scope input listed twice in `scopeInputs` (reported at the second), or a token that `scopeInputs` and a registration of the container or of a folded partial both provide (reported at that registration, `packages/core/src/analyzer/parsers/ConfigParser.ts:315` and `:326`). | |
| `NEO_MISSING_PROVIDER` | A dependency is not in the view of the container. The target of an alias is a dependency: an alias of a token nothing provides, or of a private root of a closed parent, is reported at the token of the alias. | |
| `NEO_CYCLE` | A dependency cycle. Aliases that point at each other, and a service that reads an alias of itself, are cycles: the alias is a registration whose one dependency is its target. | |
| `NEO_UNKNOWN_CONTAINER` | A `resolve` whose receiver the build cannot attribute. An undecidable receiver, such as `get().createScope()`, stays this error (`packages/core/src/analyzer/collectors/resolutionUsages.ts:157`, `packages/core/src/analyzer/validators/MissingDependencyValidator.ts:136`). | yes |
| `NEO_MULTI_REQUIRES_RESOLVE_ALL` | `resolve` of a `multi` token (build time when visible, run time otherwise). An alias whose target is a `multi` token too, at the token of the alias (`packages/core/src/analyzer/validators/MissingDependencyValidator.ts:169`). | yes |
| `NEO_ROOT_NOT_EXPORTED` | `resolve` of a token outside the roots of a closed container (build time when visible, run time otherwise). | yes |
| `NEO_CLOSED_REQUIRES_STRICT` | Closed mode with `validation: 'compatible'`. | yes |
| `NEO_UNDECLARED_FACTORY_DEP` | At build time, in strict validation: a factory calls `resolve` or `resolveAll` directly on a captured container instead of its context (`packages/core/src/analyzer/parsers/InjectionParser.ts:946`); or a literal `resolve(T)`, `resolveAll(T)` or an element of a literal `resolveMany([...])` made on the parameter of an inline factory names a token its `dependencies` does not allow, reported at the call (`packages/core/src/analyzer/parsers/InjectionParser.ts:986`). `resolveAll(T)` needs `{ all: T }`. Fix: add the token to `dependencies`, or `{ all: T }` for `resolveAll`. The build does not see a helper, a destructured parameter, an alias of the context, a provider that is not written inline, a token it cannot read or a list that is not a literal, and `validation: 'compatible'` does not check: the run time guard below catches those. Its message ends with `: <token>`. | yes |
| `NEO_TOKEN_UNSUPPORTED`, `NEO_TOKEN_COLLISION`, `NEO_TOKEN_BOUNDARY_UNSUPPORTED` | A token the build cannot identify safely, two descriptors with one key, or an external token not described by the token manifest. The reason follows the code: `manifest-absent`, `schema-version`, `runtime-key`, `token-not-listed`, `contract-version`, `workspace-link` (a producer read through a `workspace:*` link as local source: set `preserveSymlinks` or install it from its archive, [monorepos](/guide/monorepos), `packages/core/src/analyzer/shared/tokensManifest.ts:42-49`), and `package-version` (the same type from two installed versions of one package, `packages/core/src/analyzer/shared/tokensManifest.ts:264`). `NEO_TOKEN_UNSUPPORTED` and `NEO_TOKEN_COLLISION` on an injection token, and `NEO_TOKEN_UNSUPPORTED` on a required constructor parameter, are reported as diagnostics at the registration (`packages/core/src/analyzer/collectors/ConfigCollector.ts:576`, `packages/core/src/analyzer/shared/registrationGraph.ts:282`). `NEO_TOKEN_COLLISION` on a constructor parameter still stops the whole analysis (`packages/core/src/analyzer/shared/registrationGraph.ts:290`). | |
| `NEO_PROJECT_REFERENCES_UNSUPPORTED` | A tsconfig that lists no files and references other projects fails the plugin build (`packages/unplugin/src/session.ts:1160`). The message names each referenced project and either the `project` option or `None of them lists` (`packages/core/src/resolveProjectConfig.ts:71`). A tsconfig that lists its own files and also references stays a warning, once per plugin instance, and the root is still analysed (`packages/unplugin/src/session.ts:1171`). The CLI exits 1 on a references-only root and names `-p` (`packages/cli/src/index.ts:158`). It has no member in `DiagnosticCode` (`packages/core/src/analyzer/types.ts:694`) and no fix hint in the CLI report. | |
| `NEO_TYPESCRIPT_UNSUPPORTED` | The TypeScript that runs the plugin, the ts-patch transformer or `neosyringe-check` is outside `~5.9.3 \|\| ~6.0.3` (`packages/core/src/typescriptSupport.ts:6`). Those three stop with this code (`packages/unplugin/src/index.ts:211`, `packages/unplugin/src/transformer.ts:63`, `packages/cli/src/index.ts:100`). The editor adds one diagnostic with this message and keeps working (`packages/lsp/src/index.ts:32`). `neosyringe-check doctor` reports a `typescript` error and does not print this code (`packages/cli/src/doctor.ts:205`). The message names the range and the version found (`packages/core/src/typescriptSupport.ts:108`). A pre-release is a warning: the build warns once and continues (`packages/unplugin/src/index.ts:215`), and `neosyringe-check` prints one warning on stderr and continues (`packages/cli/src/index.ts:110`). | |
| `NEO_BUNDLER_UNSUPPORTED` | A Rollup build whose `plugins` hold `@rollup/plugin-typescript`: it compiles TypeScript before NeoSyringe can read it. The build stops in `buildStart`, before any file is read, in either order of the two plugins (`packages/unplugin/src/bundlerSupport.ts`). It names the fix: replace it with `rollup-plugin-esbuild`, as `plugins: [neoSyringePlugin.rollup(), esbuild()]`. Only Rollup is checked; a plugin named `typescript-paths` is not refused. It has no member in `DiagnosticCode`. | |

### Thrown at run time by the generated container <Badge type="tip" text="main only" />

| Code | Thrown when | Run |
|------|-------------|-----|
| `NEO_NOT_INITIALIZED` | `resolve` before `initialize()` finished, and while a cancelled initialization has not ended (`packages/core/src/generator/LifecycleEmitter.ts:708`). | yes |
| `NEO_INIT_OPTIONS_CONFLICT` | `initialize({ signal })` while an initialization is running with another signal, or with none: only no options or the same signal join it. The call is refused and the running initialization is not touched. The message is `NEO_INIT_OPTIONS_CONFLICT: [<name>] initialize() is running with another signal` (`packages/core/src/generator/LifecycleEmitter.ts:609`). | yes |
| `NEO_CONTAINER_BUSY` | `resolve`, `initialize`, `destroy`, `createScope`, `override` and `clearOverrides` during a reconfiguration. `override`, `clearOverrides` and `createScope` also while `initialize()` is running or cancelling. `override` and `clearOverrides` also while the container is destroying (source only: `packages/core/src/generator/LifecycleEmitter.ts:1171` to `:1172`). `overrideMany` is refused in the same states as `override`. A synchronous graph whose only disposal slots are `dispose()` classes is busy for the same two methods until the promise of `destroy()` settles, then they answer `NEO_CONTAINER_DESTROYED` (`packages/core/src/generator/LifecycleEmitter.ts:1173` and `:1178-1179`; before the disposal protocols that window did not exist and the code was `NEO_CONTAINER_DESTROYED`). | yes |
| `NEO_CONTAINER_FAILED` | `resolve` and `createScope()` after `initialize()` rejected, an `initialize({ signal })` that was aborted included. When a step of `initialize()` failed, the message is `NEO_CONTAINER_FAILED: [<name>] container initialization failed at <registration>`. With no step to name, it stays `NEO_CONTAINER_FAILED: [<name>] container initialization failed`. The error of `resolve` has a `cause`: `signal.reason`, or the factory error that came first. The error of `createScope()` of an async container has none (`packages/core/src/generator/LifecycleEmitter.ts:804`). `override`, `overrideMany` and `clearOverrides` too (source only: `packages/core/src/generator/LifecycleEmitter.ts:1183`). | yes |
| `NEO_FACTORY_RETURNED_PROMISE` | A factory the build does not flag async answered a native `Promise`: `resolve`, `resolveAll` or an eager `initialize()` throws it, after the context of the factory is expired, and nothing is stored. The message names the token. A factory is flagged async when it is an `async` function, or when its return type is named `Promise` or `PromiseLike`; a call that returns `any` is not. Fix: write the provider `async`, or declare its return type `Promise<T>`. Only a `Promise` of the same realm is refused (`instanceof Promise`): a promise of another realm, or a thenable that is not a `Promise`, is a [thenable service](../guide/async-factories.md#thenable-services) and is injected as it is (`packages/core/src/generator/FactoryEmitter.ts`). | yes |
| `NEO_CONTAINER_DESTROYED` | Use of a destroyed container (`resolve`, `initialize`, `createScope`). | yes |
| `NEO_SCOPE_PARENT_DESTROYED` | A child needs a parent that was destroyed. `createScope({ values })` of a container with `scopeInputs` checks its parents too, before it reads the values (`packages/core/src/generator/inputEmitter.ts:132`); the `createScope()` of a container without inputs does not. | yes |
| `NEO_SCOPE_INPUT_UNKNOWN` | `createScope({ values })` was given a token the container does not declare in `scopeInputs`. The message names it: `scope input 'X' is not declared`. | |
| `NEO_SCOPE_INPUT_DUPLICATE` | `createScope({ values })` was given a declared token twice: `scope input 'X' is given twice`. | |
| `NEO_SCOPE_INPUT_MISSING` | `createScope()` without values, or without one of the declared inputs. The message lists every missing input, in declared order: `scope inputs missing: A, B`. A scope never inherits the values of the scope it comes from, so `scope.createScope()` asks for all of them again. | |
| `NEO_SCOPE_INPUTS_INVALID` | `createScope(options)` where `options` is not an object, `options.values` is not a list, or an entry is not an object: `createScope() needs { values: [{ token, useValue }] }`. | |
| `NEO_SCOPE_INPUTS_UNBOUND` | `resolve`, `resolveAll`, `resolveMany` or `initialize` on the model of a container with `scopeInputs`, called from untyped code. The type has none of them. The message names the operation and the inputs: `resolve() needs scope inputs: A, B; call createScope({ values })`. `initialize()` rejects, the others throw. The model stays usable: it still makes scopes and can be destroyed. | |

The five `NEO_SCOPE_INPUT*` codes are raised before any value is stored and before any factory runs: a refused `createScope` builds nothing (`packages/core/src/generator/inputEmitter.ts:81` to `:89`). The values are checked in this order: the shape of the options, then each entry in list order (unknown, then repeated), then the missing inputs. A token is compared by the id the build gave it, so two interfaces of the same shape are two tokens at run time (`packages/core/src/generator/inputEmitter.ts:65`). The checker cannot tell them apart: see [types](./types.md#containertemplate-and-boundcontainer).
| `NEO_TEST_API_DISABLED` | `override`, `overrideMany` or `clearOverrides` in a build without `testOverrides: true`. `overrideMany([])` too. | yes |
| `NEO_OVERRIDE_MULTI_UNSUPPORTED` | `override` of a `multi` token, or a `multi` token in an `overrideMany` batch. | yes |
| `NEO_OVERRIDE_ALIAS_UNSUPPORTED` | `override` of an alias (`useExisting`), or an alias in an `overrideMany` batch. Nothing is invoked, disposed or changed. The message names the target to override instead: `cannot override an alias: override its target 'X'`, where `X` is the end of the chain (`packages/core/src/generator/ResolveEmitter.ts:108`). | |
| `NEO_OVERRIDE_DUPLICATE` | The same token twice in one `overrideMany` batch. Nothing is invoked, disposed or changed. | yes |
| `NEO_OVERRIDE_INVALID` | An `overrideMany` entry whose factory is not a function. Nothing is invoked, disposed or changed. | yes |
| `NEO_FACTORY_CONTEXT_EXPIRED` | A factory context used after the factory returned, its `signal` included. | yes |
| `NEO_UNDECLARED_FACTORY_DEP` | See above. At run time the message is `NEO_UNDECLARED_FACTORY_DEP: factory <label> cannot resolve an undeclared dependency: <token>`, or `cannot resolveAll an undeclared dependency: <token>`. | yes |
| `NEO_ROOT_NOT_EXPORTED` | See above (guard for dynamic access). | |
| `NEO_MULTI_REQUIRES_RESOLVE_ALL` | See above (guard). | |

A runtime error is an `Error` with a `code` property and a message that starts with the code.

One failure has no code of its own. When `initialization.concurrency` is above 1 and two or more factories fail during `initialize()`, the promise rejects with an `AggregateError`, message `initialization failed`: `errors` lists the failures in the order they happened and `cause` is the first (`packages/core/src/generator/LifecycleEmitter.ts:523` to `:526`). A single failure rejects with the factory's own error, as at `concurrency: 1`. The rollback then runs as for a sequential initialization, see [Async Factories](/guide/async-factories#when-a-concurrent-initialization-fails).

A cancelled initialization has no code of its own either. `initialize({ signal })` rejects with `signal.reason`, the very object that was passed to `abort()`, as soon as the signal aborts, even when the work is still running (`packages/core/src/generator/LifecycleEmitter.ts:640` to `:646`). The work keeps the first failure it meets: a factory error that is thrown before the next check wins over the abort reason, and a `dispose` that throws during the rollback makes the wrapper described under [Async Factories](/guide/async-factories#the-errors) (`packages/core/src/generator/LifecycleEmitter.ts:691` to `:696`). The container is failed with that failure, so the next `initialize()` rejects with it and `resolve()` throws `NEO_CONTAINER_FAILED`. A `signal` option that is not a signal is a type error. Untyped code that passes one (a string, an object without `addEventListener` and `removeEventListener`) gets a rejected `TypeError` and nothing starts (`packages/core/src/generator/LifecycleEmitter.ts:618`). There is no default timeout: a deadline is a signal you build, see [Async Factories](/guide/async-factories#a-deadline-is-yours).

Observation adds no code. An event of a failed operation carries `errorCode` only when the error the application threw has a string `code` that matches `NEO_[A-Z0-9_]+`, for example a factory that throws an error with `code: 'NEO_PAYMENT_REFUSED'`; any other error ends the operation with `outcome: 'error'` and no code (`packages/core/src/generator/observationEmitter.ts:165`). The event never carries the message or the stack. See [Observability](/guide/observability#what-an-event-holds).

NEO_IMPORT_UNRESOLVED appears in the correction plan but is not emitted by any package at this revision. Do not wait for it.

## Legacy numbered codes


| Code | Type | Where reported |
|------|------|----------------|
| 9995 | `missing` | Missing dependency not registered |
| 9996 | `cycle` | Circular dependency between services |
| 9997 | `type-mismatch` | Provider incompatible with token type |
| 9998 | `duplicate` | Token registered more than once |

---

## Missing Injection (9995)

A service requires a dependency that is not registered in the container.

```
Missing injection: 'IDatabase' required by 'UserService' is not registered in this builder nor its parents/extends
```

**Fix:** Register the missing token in the same container, a parent container, or a partial extended by this container.

```typescript
export const container = defineBuilderConfig({
  injections: [
    { token: useInterface<IDatabase>(), provider: PostgresDatabase }, // ← add this
    { token: UserService }
  ]
});
```

---

## Circular Dependency (9996)

Two or more services depend on each other, forming a cycle.

```
Circular dependency detected: ServiceA -> ServiceB -> ServiceA
```

**Fix:** Introduce an intermediate abstraction or restructure the dependency direction. Circular dependencies are always a design issue — there is no runtime workaround.

---

## Type Mismatch (9997)

Several situations produce this error:

### Provider does not implement the interface

```
Type mismatch: Provider 'LogService' is not assignable to token type 'IUserRepository'.
```

**Fix:** Use a provider that implements the token's interface.

---

### `useValue` with a primitive type

```
useValue cannot be used with primitive type 'string'.
Use useProperty<string>(TargetClass, 'paramName') instead.
```

**Fix:** Use [`useProperty`](../guide/injection-types#property-token) for string, number, and boolean values.

```typescript
// ❌
{ token: useInterface<string>(), useValue: 'http://localhost' }

// ✅
const apiUrl = useProperty<string>(ApiService, 'apiUrl');
{ token: apiUrl, useFactory: true, dependencies: [], provider: () => 'http://localhost' }
```

---

### `useValue` with a class token

```
useValue cannot be used with a class token. Use provider: MyClass to register a class, or useInterface<T>() with useValue for an interface token.
```

`useValue` only works for interface tokens (`useInterface<T>()`) and property tokens (`useProperty<T>()`) — both are resolved by string comparison. A class-constructor token is resolved by class identity, which a pre-built value has no way to satisfy.

**Fix:** For a plain registration, use `provider: MyClass`. For a pre-built instance under a class token, use a factory instead of `useValue`:

```typescript
// ❌ Throws TypeMismatchError
{ token: SomeConcreteClass, useValue: someInstance }

// ✅ Correct
{ token: SomeConcreteClass, provider: () => someInstance, useFactory: true, dependencies: [] }
```

---

### Async factory with `lifecycle: 'transient'`

```
Async factory for 'IDatabase' cannot use lifecycle: 'transient'.
Async factories are pre-initialized once in initialize() and must be singletons.
```

**Fix:** Remove `lifecycle: 'transient'` — async factories are always singleton.

```typescript
// ❌
{ token: useInterface<IDatabase>(), provider: async () => createPool(), useFactory: true, dependencies: [], lifecycle: 'transient' }

// ✅
{ token: useInterface<IDatabase>(), provider: async () => createPool(), useFactory: true, dependencies: [] }
```

---

## Duplicate Registration (9998)

A token is registered more than once in the same scope.

### Internal duplicate

```
Duplicate registration: 'UserService' is already registered.
```

**Fix:** Remove the duplicate, or use `scoped: true` if you intentionally want to override a parent token.

---

### Duplicate with parent container

```
Duplicate registration: 'AuthService' is already registered in parent container 'legacy'.
```

**Fix:** Use `scoped: true` to mark the override as intentional.

```typescript
{ token: AuthService, provider: NewAuthService, scoped: true }
```

---

### Duplicate with partial (extends)

```
Duplicate registration: 'LoggerService' is already registered in partial 'sharedPartial'.
```

**Fix:** Remove the registration from the local container — it is already provided by the extended partial.

---

### Mixed `multi` and non-`multi` for the same token

```
Token 'IPlugin' is registered both with and without 'multi: true'.
All registrations for a token must consistently use multi: true or not at all.
```

**Fix:** Decide whether the token is multi or single, and apply `multi: true` (or not) consistently to all registrations.

---

## Unsupported Container Shape

`NEO_CONFIG_UNSUPPORTED` at a `defineBuilderConfig(...)` call that is neither assigned to a variable nor `export default` (`packages/core/src/analyzer/snapshot.ts:187`). The CLI and the editor report it at that call. The build still fails with the same message (`packages/core/src/analyzer/errors/registrationErrors.ts:87`, `packages/core/src/analyzer/graphAdapter.ts:169`).

**Fix:** Assign the container to a const, then return the const.

```typescript
// ❌ Fails the build, the CLI and the editor
export function buildContainer() {
  return defineBuilderConfig({ injections: [ /* ... */ ] });
}

// ✅ Works
export function buildContainer() {
  const container = defineBuilderConfig({ injections: [ /* ... */ ] });
  return container;
}
```

---

## Service Not Found (runtime, not a build-time diagnostic)

Unlike every error above, this one is thrown by the **generated container itself**, at `resolve()` time — not by the build plugin.

```
NeoServiceNotFoundError: [ContainerName] Service not found or token not registered: <token>
```

A function or class used as a token with no name is printed as `(anonymous)`. The message does not contain the function's source.

**Cause:** You called `container.resolve(token)` (or an auto-wired class depends on `token`) for a token that isn't registered in that specific container, its `useContainer` parent chain, or its `legacy` containers.

**Fix:**
- Double-check you're resolving from the right container — a token registered in a sibling module's container is not visible unless shared through `useContainer` (see [Composing Containers Across Modules](../guide/parent-container.md)).
- If this is meant to come from a parent/legacy container, confirm the token was actually registered there — a build-time "Missing injection" error would normally catch this first, but a token resolved manually at runtime (not via a typed constructor parameter) isn't checked at build time.
