# Error codes

All errors reported by NeoSyringe — in the IDE, the CLI, and at build time.

The `NEO_*` codes are the machine-readable contract. The message text may change; the code does not. The CLI prints the code in the `code` field of each error with `--json`. The plugin prints each build error as the CLI does: `<file>:<line>:<col> error <CODE>`, the message, the dependency chain and the fix, with the file relative to the bundler root. esbuild reports one error per block, Rollup and Vite point at the first one, webpack and Rspack print the blocks with no stack. An error that carries no code prints its type in place of the code.

Each code has one entry below: the **Message** (an example of the real text), the **Cause**, the **Fix** and an **Example**. The Fix is the hint the CLI, the plugin and the editor print. A cause that changes the hint has its own Fix line. A runtime error is an `Error` with a `code` property and a message that starts with the code.

Most examples are fragments of an application. Several of them use these names:

- `container` is a container built from `defineBuilderConfig`, and `requests` one that declares `scopeInputs`. `requestToken` is one of its input tokens.
- `IDatabase` is an interface of the application. `Service`, `Report`, `Logger` and `Clock` are its classes. A `Report` takes a `Logger`.
- `Plugin` is a token registered with `multi: true`.
- `fake` and `fakeClock` are replacement objects that a test gives to `override`.

NEO_IMPORT_UNRESOLVED is a reserved code: no release raises it. Do not wait for it.

**Reported at build time:** [`NEO_CONFIG_UNSUPPORTED`](#neo-config-unsupported), [`NEO_FACTORY_DEPENDENCIES_REQUIRED`](#neo-factory-dependencies-required), [`NEO_ASYNC_TRANSIENT`](#neo-async-transient), [`NEO_DISPOSABLE_TRANSIENT_CAPTURED`](#neo-disposable-transient-captured), [`NEO_DUPLICATE_PROVIDER`](#neo-duplicate-provider), [`NEO_MISSING_PROVIDER`](#neo-missing-provider), [`NEO_CYCLE`](#neo-cycle), [`NEO_UNKNOWN_CONTAINER`](#neo-unknown-container), [`NEO_MULTI_REQUIRES_RESOLVE_ALL`](#neo-multi-requires-resolve-all), [`NEO_ROOT_NOT_EXPORTED`](#neo-root-not-exported), [`NEO_CLOSED_REQUIRES_STRICT`](#neo-closed-requires-strict), [`NEO_UNDECLARED_FACTORY_DEP`](#neo-undeclared-factory-dep), [`NEO_TOKEN_UNSUPPORTED`](#neo-token-unsupported), [`NEO_TOKEN_COLLISION`](#neo-token-collision), [`NEO_TOKEN_BOUNDARY_UNSUPPORTED`](#neo-token-boundary-unsupported), [`NEO_PROJECT_REFERENCES_UNSUPPORTED`](#neo-project-references-unsupported), [`NEO_TYPESCRIPT_UNSUPPORTED`](#neo-typescript-unsupported), [`NEO_BUNDLER_UNSUPPORTED`](#neo-bundler-unsupported).

**Thrown at run time by the generated container:** [`NEO_NOT_INITIALIZED`](#neo-not-initialized), [`NEO_INIT_OPTIONS_CONFLICT`](#neo-init-options-conflict), [`NEO_CONTAINER_BUSY`](#neo-container-busy), [`NEO_CONTAINER_FAILED`](#neo-container-failed), [`NEO_FACTORY_RETURNED_PROMISE`](#neo-factory-returned-promise), [`NEO_CONTAINER_DESTROYED`](#neo-container-destroyed), [`NEO_SCOPE_PARENT_DESTROYED`](#neo-scope-parent-destroyed), [`NEO_SCOPE_INPUT_UNKNOWN`](#neo-scope-input-unknown), [`NEO_SCOPE_INPUT_DUPLICATE`](#neo-scope-input-duplicate), [`NEO_SCOPE_INPUT_MISSING`](#neo-scope-input-missing), [`NEO_SCOPE_INPUTS_INVALID`](#neo-scope-inputs-invalid), [`NEO_SCOPE_INPUTS_UNBOUND`](#neo-scope-inputs-unbound), [`NEO_TEST_API_DISABLED`](#neo-test-api-disabled), [`NEO_OVERRIDE_MULTI_UNSUPPORTED`](#neo-override-multi-unsupported), [`NEO_OVERRIDE_ALIAS_UNSUPPORTED`](#neo-override-alias-unsupported), [`NEO_OVERRIDE_DUPLICATE`](#neo-override-duplicate), [`NEO_OVERRIDE_INVALID`](#neo-override-invalid), [`NEO_FACTORY_CONTEXT_EXPIRED`](#neo-factory-context-expired).

The [rules and the errors with no code](#rules-and-errors-with-no-code) and the [legacy numbered codes](#legacy-numbered-codes) follow the entries.

## NEO_CONFIG_UNSUPPORTED

**Message**

```text
NEO_CONFIG_UNSUPPORTED: initialization.concurrency must be a positive integer literal
```

**Cause**: A configuration shape the build cannot read: a non-literal `runtime.profile`, `useValue` declared `owned`, `mode: 'open'` with `roots`. The build reads only forms it can resolve without running your code. The causes below are the ones with their own Fix.

- `initialization`: a `concurrency` that is not a positive integer literal (`0`, a negative number, `1.5`, a variable, a string), a spread or computed member, an `initialization` that is not an object literal, and a partial that declares `initialization`.
- `scopeInputs`: a list that is not a literal array, a spread, an element that is not a `useInterface<T>()` or `useProperty(...)` token (a class token, `{ token, multi: true }`), an alias (`useExisting`) that carries a `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `dependencies` or `multi`, an alias whose token is a property token, and an alias listed in `optimization.eager` (list its target), and a partial that declares `scopeInputs` (not supported in a partial in this version). Each is reported at its own element, or at the list.
- Also a configuration argument, an `injections` list, an `extends` list, or an element of those lists that is not written inline; a shorthand, a spread assignment, a string key or a computed key inside a registration; and `lifecycle`, `multi`, `scoped` or `useFactory` when the value is not a static literal. The literal is the flow type at the use. A spread, a string key or a computed key of the configuration object is the same code.
- Also an unknown registration key: a registration written with an identifier key that is not one of `token`, `useExisting`, `scoped`, `provider`, `useFactory`, `useValue`, `lifecycle`, `ownership`, `multi` or `dependencies` (`{ token: A, lifecyle: 'transient' }`). One error per unknown key, reported at the key. The message names the key and, when a known key is close, says `Did you mean 'lifecycle'?`. The key used to be ignored: the registration built without it.
- Also a `provider` that is not a class name or a namespace member, and not a factory: a conditional (`prod ? A : B`), a parenthesised name, an `as` cast, a non-null assertion, a call. It is reported at the provider. Use a factory (`useFactory: true`) to choose a class from a flag.
- Also a `provider` that names a value whose constructor the build cannot read: the result of a call (`const Mixed = WithLog(Base)`), an alias of a class (`const Alias = FooDecl`), a constructor type declared with parameters (`declare const Ext: new (bar: Bar) => Foo`). The build reads the constructor of a class declaration and of a class expression held by a const (`const FooImpl = class { constructor(bar: Bar) {} }`); it cannot read any other form. It is reported at the provider, and the message says its constructor cannot be read. Write a class declaration, or use a factory (`useFactory: true`) that builds the value. A declared constructor type with no parameter (`declare const Ext: new () => Foo`) has nothing to inject and is accepted.
- An `extends` element declared in a `.d.ts` of another package, installed or linked: built packages share no partial. Register its classes in the application, or export TypeScript source in a workspace.
- An `extends` element that is not a partial is too, and so is a `definePartialConfig(...)` call inside `extends`, reported at the call: declare the partial in a const and list that const.
- A `defineBuilderConfig` call that is neither assigned to a variable nor `export default`, reported at the call. The CLI and the editor report it at that call. The build still fails with the same message.

**Fix**: Rewrite this option in the form the message above accepts: the build reads only forms it can resolve without running your code.
**Fix** (reason `value-owned`): Register a factory with ownership: 'owned' instead of useValue, or remove ownership from the useValue registration.
**Fix** (reason `open-mode-roots`): Remove roots and eager, or set optimization.mode to 'closed'.
**Fix** (reason `unsupported-mode`): Set optimization.mode to 'open' or 'closed'.
**Fix** (reason `eager-alias`): List the target of the alias in eager: an alias builds nothing.
**Fix** (reason `partial-scope-inputs`): Declare scopeInputs on the builder (defineBuilderConfig): a partial cannot declare it.
**Fix** (reason `partial-initialization`): Declare initialization on the builder (defineBuilderConfig): a partial cannot declare it.
**Fix** (reason `container-shape`): Assign the container to a const, then return the const.
**Fix** (reason `undeclared-name`): Declare the name here, or import it from a module that exports it.
**Fix** (reason `type-only-name`): Name a class, or write useInterface\<T>() as the token of an interface or a type.

**Example**

```ts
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

## NEO_FACTORY_DEPENDENCIES_REQUIRED

**Message**

```text
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'IConfig' requires a dependencies list.
```

**Cause**: A factory has no `dependencies` list. The plugin option `validation: 'compatible'` changes nothing here: it is an error in every tool.

**Fix**: Add a dependencies list to the factory: dependencies: [] when it needs nothing, else the tokens it reads from its context.

**Example**

<<< @/../examples/new-api/errors/factory-dependencies.ts

```ts
// ✅ Add the list: [] when the factory needs nothing
{ token: useInterface<IConfig>(), useFactory: true, dependencies: [], provider: () => ({ apiUrl: 'http://localhost' }) },
```

## NEO_ASYNC_TRANSIENT

**Message**

```text
Async factory for 'IDatabase' cannot use lifecycle: 'transient'. Async factories are pre-initialized once in initialize() and must be singletons. Remove lifecycle: 'transient' or make the factory synchronous.
```

**Cause**: An async factory with `lifecycle: 'transient'`. Async factories are pre-initialized once in `initialize()`, so they are singletons.

**Fix**: Remove lifecycle: 'transient': an async factory is always a singleton.

**Example**

`createPool` stands for the function that opens your database.

```ts
// ❌
{ token: useInterface<IDatabase>(), provider: async () => createPool(), useFactory: true, dependencies: [], lifecycle: 'transient' }

// ✅
{ token: useInterface<IDatabase>(), provider: async () => createPool(), useFactory: true, dependencies: [] }
```

## NEO_DISPOSABLE_TRANSIENT_CAPTURED

**Message**

```text
NEO_DISPOSABLE_TRANSIENT_CAPTURED: container 'App' singleton 'Mailer' captures disposable transient 'Connection'. A transient is owned by the caller and is never closed by the container. Register it as a singleton, or construct it inside the singleton and close it from that service's own dispose.
```

**Cause**: A singleton captures a disposable transient, including through a chain of non-disposable transients. A singleton with `scoped: true` is still refused. A transient consumer, including one with `scoped: true`, is not. Strict is an error. `validation: 'compatible'` is a warning only on the core analyzer. The plugin and the CLI stay strict.

**Fix**: Do not let a singleton hold a disposable transient: make the dependency a singleton, or make its consumer transient.

**Example**

```ts
// ❌ The singleton Mailer keeps a Connection nobody closes
{ token: Connection, lifecycle: 'transient' },
{ token: Mailer },

// ✅ Make the dependency a singleton: the container closes it
{ token: Connection },
{ token: Mailer },
```

## NEO_DUPLICATE_PROVIDER

**Message**

```text
Duplicate registration: 'UserService' is already registered.
Duplicate registration: 'AuthService' is already registered in parent container 'legacy'.
Duplicate registration: 'LoggerService' is already registered in partial 'sharedPartial'.
Token 'IPlugin' is registered both with and without 'multi: true'.
All registrations for a token must consistently use multi: true or not at all.
```

**Cause**: A simple token is registered twice, in the same container, a parent or a partial. A scope input listed twice in `scopeInputs` (reported at the second), or a token that `scopeInputs` and a registration of the container or of a folded partial both provide (reported at that registration).

- Internal duplicate: remove the duplicate.
- A token registered with and without `multi: true`, in one container or across a partial: add `multi: true` to the registration that lacks it (reason `mixed-multi`). An alias takes no `multi`: replace it, or remove it (reason `mixed-multi-alias`). A `useValue` registration takes no `multi`: the fix says to replace it by a factory with `multi: true` and `ownership: 'borrowed'`.
- Duplicate with the parent container: `scoped: true` marks the override as intentional. It fixes no other duplicate.
- Duplicate with a partial (`extends`): remove the registration from the local container, the extended partial already provides it.
- Mixed `multi` and non-`multi` for the same token: decide whether the token is multi or single, and apply `multi: true` (or not) consistently to all registrations.
- A class with type parameters registered as `Box` and as `useInterface<Box>()`, with `multi` or `scoped`, in a container, its partials or its parents: write every registration one way.

**Fix**: Keep one declaration of 'UserService': remove the duplicate.
**Fix** (reason `parent-override`): Remove the duplicate registration of 'UserService', or add scoped: true to override the token of the parent.
**Fix** (reason `other-spelling`): Write every registration of this token the same way: the class, or useInterface\<T>().
**Fix** (reason `mixed-multi`): Add multi: true to every registration of 'UserService' that lacks it.
**Fix** (reason `mixed-multi-alias`): Replace the alias of 'UserService' (useExisting) by a provider with multi: true, or remove the alias.
**Fix** (reason `container-name`): Rename the name of one of the two containers: each container of a file has its own.

**Example**

`AuthService` is a class that the parent container registers, and `NewAuthService` the class that replaces it here.

```ts
// A token already registered in the parent container
{ token: AuthService, provider: NewAuthService, scoped: true } // ✅ the override is intentional
```

## NEO_MISSING_PROVIDER

**Message**

```text
Missing injection: 'IDatabase' required by 'UserService' is not registered.
NEO_MISSING_PROVIDER: root 'IReport' is not registered.
```

**Cause**: A dependency is not in the view of the container: not registered in this builder, its parents or its partials. The target of an alias is a dependency: an alias of a token nothing provides, or of a private root of a closed parent, is reported at the token of the alias.

A class with type parameters used as a token (`{ token: Repo }`) stands for the class written with no type argument: `Repo`, or `Repo<X>` when `X` is the default of the parameter. A constructor parameter `repo: Repo<User>` asks for another token, and the message says so. Register that token on its own: `{ token: useInterface<Repo<User>>(), provider: Repo }`.

`Box` and `useInterface<Box>()` are one token. A container registered by the class answers both. A container registered by `useInterface<Box>()` answers the class `Box` only when it reads it (a `provider`, an entry of a factory's `dependencies`, or a parent that holds or answers it) and its file can import or declare it. A `resolve` call and a `roots` entry do not count. Otherwise `resolve`, a `resolveMany` item, `resolveAll`, `override`, a literal `overrideMany` entry and the factory context refuse the class (reason `other-spelling`). `useInterface<T>()` of a class of a `declareContainerTokens` parent that generated code cannot import is refused the same way: export the class as a value, or register it in the container.

**Fix**: Register 'IDatabase' in this container, in a parent container (useContainer) or in an extended partial.
**Fix** (reason `primitive`): Register a property token for the parameter with its value: { token: useProperty(Class, 'parameter'), useValue: value }.
**Fix** (reason `array`): Register each element with multi: true, then register the class under the same token with a factory (useFactory: true) whose dependencies hold { all: ... }.
**Fix** (reason `object-literal`): Declare an interface for the type of the parameter, type the parameter with it and register it with useInterface\<T>(). For an array, do so for the element: register it with multi: true and give the class a factory whose dependencies hold { all: ... }.
**Fix** (reason `type-arguments`): Register useInterface\<T>() with its own provider in this container, in a parent container (useContainer) or in an extended partial.
**Fix** (reason `other-spelling`): Write useInterface\<T>() here, as the registration does: the container does not read the class or cannot name it. A class it can name is also read from the dependencies of a factory.
**Fix** (reason `other-spelling`, a class of a `declareContainerTokens` parent): Write the class here, export it as a value from its module, or register it in this container.

**Example**

`UserService` takes an `IDatabase`, and `PostgresDatabase` is a class that implements it.

```ts
export const container = defineBuilderConfig({
  injections: [
    { token: useInterface<IDatabase>(), provider: PostgresDatabase }, // ← add this
    { token: UserService }
  ]
});
```

## NEO_CYCLE

**Message**

```text
Circular dependency detected: ServiceA -> ServiceB -> ServiceA
```

**Cause**: A dependency cycle. Aliases that point at each other, and a service that reads an alias of itself, are cycles: the alias is a registration whose one dependency is its target. A cycle is a design issue, there is no run time workaround.

**Fix**: Break the cycle: introduce an intermediate abstraction, or invert one dependency of the chain.

**Example**

```ts
// ❌ ServiceA needs ServiceB, ServiceB needs ServiceA
class ServiceA { constructor(private b: ServiceB) {} }
class ServiceB { constructor(private a: ServiceA) {} }

// ✅ Both read a third service
class Shared {}
class ServiceA { constructor(private shared: Shared) {} }
class ServiceB { constructor(private shared: Shared) {} }
```

## NEO_UNKNOWN_CONTAINER

**Message**

```text
NEO_UNKNOWN_CONTAINER: resolve receiver is not a known container
NEO_UNKNOWN_CONTAINER: resolveMany tokens are not a literal list
```

**Cause**: A `resolve` whose receiver the build cannot attribute. An undecidable receiver, such as `get().createScope()`, stays this error. `resolveMany` with a list that is not a literal is reported too. `validation: 'compatible'` makes it a warning.

**Fix**: The build cannot tell which container this receiver is. Call resolve on the const from defineBuilderConfig or on its createScope() result, annotate the receiver as typeof that const (for example c: typeof container), or pass the resolved service instead of the container.
**Fix** (reason `dynamic-list`): Give resolveMany a literal list of tokens, without spread, so the build can read every token.

**Example**

<<< @/../examples/new-api/errors/receiver-parameter.ts

```ts
// ✅ Annotate the receiver as the container
export function load(box: typeof app) {
  return box.resolve(Repo);
}
```

## NEO_MULTI_REQUIRES_RESOLVE_ALL

**Message**

```text
NEO_MULTI_REQUIRES_RESOLVE_ALL: 'Plugin' is multi; use resolveAll
NEO_MULTI_REQUIRES_RESOLVE_ALL: 'Plugin' is registered without multi: true; the list is empty
```

**Cause**: `resolve` of a `multi` token (build time when visible, run time otherwise). An alias whose target is a `multi` token too, at the token of the alias: `NEO_MULTI_REQUIRES_RESOLVE_ALL: alias 'X' targets the multi token 'Y'; an alias answers one object, use resolveAll on the target.` A required constructor parameter whose token only has `multi: true` registrations, at the `token` property of the consumer (reason `multi-only-parameter`): `Constructor parameter 'p' of 'One' takes 'IPlugin', which only has multi: true registrations, so it would receive undefined. Register 'IPlugin' once without multi: true (a single provider), or read every contribution with resolveAll('IPlugin').` One error per parameter, for zero or more contributions, with the token declared here or in an extended partial, or declared by the builder for a class registered in one of its partials (the `expects` of the partial lists it; the class is refused at its `token` property in the partial). An optional parameter (`p?: T`), a factory `dependencies` entry, `{ all: token }`, the `expects` declaration itself and a multi token the parent container (`useContainer`) provides are not refused. A token registered with and without `multi: true` keeps its own mixed-registration error alone.

The other direction is refused too: a list read of a token that is registered, and never with `multi: true`, in the container, its partials or its parents. At the `resolveAll` call, and at the `token` property of a factory whose `dependencies` hold `{ all: token }` (a factory of a partial is judged with the container that extends it). The message says `the list is empty` when the program would answer `[]`. A closed container that does not export the list throws instead. A list of a token registered nowhere, of a token a `declareContainerTokens` parent holds, and of a token a parent registers with `multi: true` is not refused. A `useValue` registration takes no `multi`: there, each fix below that adds `multi: true` says instead to replace `useValue` by a factory (`useFactory: true`, `dependencies: []`, `multi: true`, `ownership: 'borrowed'`).

**Fix**: Use resolveAll('Plugin') for a multi token: resolve() answers one object.
**Fix** (reason `multi-only-parameter`): Register 'Plugin' once without multi: true (a single provider), or read every contribution with resolveAll('Plugin').
**Fix** (reason `single-registration`): Add multi: true to the registration of 'Plugin'.
**Fix** (reason `single-dependency`): Add multi: true to the registration of 'Plugin'.
**Fix** (reason `single-root`): Add multi: true to the registration of 'Plugin', and list { all: 'Plugin' } in optimization.roots of the closed container, not 'Plugin'.
**Fix** (reason `single-root-dependency`): Add multi: true to the registration of 'Plugin'. Where optimization.roots lists 'Plugin', write { all: 'Plugin' } instead.
**Fix** (reason `single-parent-list`): Add multi: true to the registration of 'Plugin', and call resolveAll on the parent container, which lists { all: 'Plugin' } in optimization.roots when it is closed: a closed container reads no list of its parent.
**Fix** (reason `single-only`): Read 'Plugin' with resolve('Plugin'): an alias and a scope input give one object, not a list.
**Fix** (reason `single-only-dependency`): List 'Plugin' in dependencies without all, and read it with resolve('Plugin').

**Example**

```ts
// ❌
container.resolve(Plugin);

// ✅
container.resolveAll(Plugin);
```

## NEO_ROOT_NOT_EXPORTED

**Message**

```text
NEO_ROOT_NOT_EXPORTED: 'IPublic' is not an exported root of this closed container.
NEO_ROOT_NOT_EXPORTED: [<name>] token is not an exported root
```

**Cause**: `resolve` of a token outside the roots of a closed container (build time when visible, run time otherwise). The run time message is the guard for dynamic access.

**Fix**: Add 'IPublic' to optimization.roots of the closed container, or resolve one of its roots.

**Example**

`IPublic` is a token of the application, and `PublicService` the class registered under it.

```ts
export const container = defineBuilderConfig({
  optimization: { mode: 'closed', roots: [IPublic] }, // ← add the token to roots
  injections: [{ token: IPublic, provider: PublicService }],
});
```

## NEO_CLOSED_REQUIRES_STRICT

**Message**

```text
NEO_CLOSED_REQUIRES_STRICT: closed mode requires validation: 'strict'.
```

**Cause**: Closed mode analysed with `validation: 'compatible'`. The plugin, the CLI and the editor never give it: they read every container in strict mode, and the [`validation`](/api/plugin-options#validation) option of the plugin acts on the resolve calls only. A `validation` key in `defineBuilderConfig` is not read. Only a program that calls the analyzer itself can meet this code.

**Fix**: Use validation: 'strict' with a closed container, or set optimization.mode to 'open'.

**Example**

`program` is your `ts.Program`, and `root` the root folder of your project.

```ts
// ❌ with a closed container in the program
new Analyzer(program, { root, validation: 'compatible' }).extract();

// ✅
new Analyzer(program, { root, validation: 'strict' }).extract();
```

## NEO_UNDECLARED_FACTORY_DEP

**Message**

```text
NEO_UNDECLARED_FACTORY_DEP: factory <label> cannot resolve an undeclared dependency: <token>
```

**Cause**: At build time: a factory calls `resolve`, `resolveAll` or `resolveMany` directly on a captured container, declared in its file or imported, instead of its context (`NEO_UNDECLARED_FACTORY_DEP: factory 'Report' resolves a captured container instead of its context.`); or a literal `resolve(T)`, `resolveAll(T)` or an element of a literal `resolveMany([...])` made on the parameter of an inline factory names a token its `dependencies` does not allow, or writes by its class a `useInterface<T>()` registration whose class the container does not read or cannot name (reason `other-spelling`), reported at the call (`factory 'Report' resolves 'Logger', which is not in its dependencies.`). `resolveAll(T)` needs `{ all: T }`. The build does not see a helper, a destructured parameter, an alias of the context, a provider that is not written inline, a token it cannot read or a list that is not a literal: the run time guard catches those. The plugin option `validation: 'compatible'` changes nothing here. At run time the message is the one above, or `cannot resolveAll an undeclared dependency: <token>`. Its message ends with `: <token>`.

**Fix**: Resolve through the factory context and list the token in dependencies. If another container registers it, make that container the parent (useContainer) on the builder, or on the builder that extends a partial. Do not call resolve on a captured container.
**Fix** (reason `undeclared-token`): Add the token to dependencies, or { all: the token } for resolveAll.
**Fix** (reason `other-spelling`): Write useInterface\<T>() here, as the registration does: the container does not read the class or cannot name it. A class it can name is also read from the dependencies of a factory.

**Example**

```ts
// ❌ Logger is not in dependencies
{ token: Report, useFactory: true, dependencies: [], provider: (ctx) => new Report(ctx.resolve(Logger)) }

// ✅
{ token: Report, useFactory: true, dependencies: [Logger], provider: (ctx) => new Report(ctx.resolve(Logger)) }
```

## NEO_TOKEN_UNSUPPORTED

**Message**

```text
NEO_TOKEN_UNSUPPORTED: <reason>
```

**Cause**: A token the build cannot identify safely. It is reported as a diagnostic at the registration on an injection token, and on a required constructor parameter. The reason follows the code: `manifest-absent`, `schema-version`, `runtime-key`, `token-not-listed`, `contract-version`, `workspace-link` (a producer read through a `workspace:*` link as local source: set `preserveSymlinks` or install it from its archive, [monorepos](/guide/monorepos)), and `package-version` (the same type from two installed versions of one package). The reason `interface-token-unfollowed` is reported at the token, on a registration, `dependencies`, `{ all }`, `expects`, `useExisting`, `optimization.roots` and on a `resolve`, `resolveAll` or `resolveMany` call: an interface token the build cannot follow to its `useInterface<T>()` call, such as a destructured member of a token object, a static class member, or a member a later spread may overwrite ([token objects](/guide/registering#token-object)).

The reason `anonymous-object` or `intersection` names a type that no interface or class declares: a type inferred from a schema (`z.infer<typeof schema>`), a mapped type (`Pick<User, 'id'>`), a function type or `A & B`. A token takes its name from a declaration, and a `type` alias gives one only to an object literal type. The message shows the type as it is written:

```text
NEO_TOKEN_UNSUPPORTED: anonymous-object 'z.infer<typeof schema>': it is or holds a type that no interface or class declares, so the token has no name
```

Declare the interface once, and use it in the token and in the constructor. Here `schema` is a schema of the application, and `z` the schema library it comes from, such as Zod.

```ts
interface Config extends z.infer<typeof schema> {}

class Server { constructor(private readonly config: Config) {} }
const injections = [{ token: useInterface<Config>(), useFactory: true, dependencies: [], provider: () => schema.parse(process.env) }];
```

An interface cannot extend a union: put it in a member (`interface Config { value: z.infer<typeof schema> }`).

The reason `declared-entry` is reported on a consumer of a `declareContainerTokens` entry that the old container cannot be asked for: a constructor parameter (optional too), a factory `dependencies` entry (also `{ all: T }`) or a `useExisting` target. The entry is an interface or a type, an instance of a generic class (`Repo<User>`), or a class that generated code cannot import: no module exports it as a value. A declared class is handed to the old container as itself, and a class of the container's own file needs no export. An entry that is only resolved is accepted.

The reason `unresolved-import` is reported at an import that a registration needs and that names no module: its token (a `useInterface<T>()` type argument too), its provider class, a `dependencies` entry, a `useExisting` target, or what the constructor and the base class of the built class take. A tsconfig.json project gives the reason of the compiler, and a project of a `deno.json` the reason Deno gives:

```text
NEO_TOKEN_UNSUPPORTED: unresolved-import "<specifier>" at <file>:<line>:<column>. <reason of the compiler>
NEO_TOKEN_UNSUPPORTED: unresolved-import "<specifier>" at <file>:<line>:<column>. <reason of Deno>
```

On a tsconfig.json project it is also reported for a `useInterface<T>()` or `useProperty(...)` call of any file, in a registration or not, over such an import or over a name its module does not export:

```text
NEO_TOKEN_UNSUPPORTED: unresolved-import "<name>" at <file>:<line>:<column>. <reason of the compiler>
```

The reason `undeclared-name` says the same of a registration whose `token` (or the `T` of its `useInterface<T>()`) is a name that nothing declares here, or one its module does not export. A `provider` that nothing declares, or imported under such a name, says it as `NEO_CONFIG_UNSUPPORTED`. The error sits on the registration, the place in the message is the name. On a tsconfig.json project the argument of `resolve`, `resolveAll`, an element of `resolveMany` and the token of `override` or `overrideMany` are refused the same way, on the call or the element:

```text
NEO_TOKEN_UNSUPPORTED: unresolved-import "<name>" at <file>:<line>:<column>. The name is not declared or imported here.
```

When the compiler reports nothing at the import (`@ts-ignore`), the reason is one sentence that names `module` and `moduleResolution` of the tsconfig.

A constructor parameter, a factory dependency or a `useExisting` alias that takes a class of the parent container is refused when generated code cannot import that class: its module does not export it as a value.

```text
NEO_TOKEN_UNSUPPORTED: constructor parameter '<name>' of '<class>' takes '<token>', a class of the parent container that generated code cannot import: its module does not export it as a value. Export '<token>' from its module, or register it in the parent under useInterface<T>().
```

The reason `type-only-class` is reported at a registration whose token, `provider` or `dependencies` entry (also `{ all: T }`) names a class by a name imported as a type only: `import type`, `import { type A }`, `import type * as ns`, or an import from a module that gives the class by `export type`. A `const` or an object member that holds such a name is read to it. The type argument of `useInterface<T>()` and of `useProperty<T>()` is accepted, and so is the target of `useExisting`, which the build imports itself. On a tsconfig.json project the argument of `resolve`, `resolveAll`, `resolveMany`, `override` or `overrideMany` is refused the same way, on the call or the element.

```text
NEO_TOKEN_UNSUPPORTED: type-only-class '<name>' is imported as a type only, so this name holds no class at run time.
```

On a tsconfig.json project the reason `type-only-name` is reported at a `resolve`, `resolveAll`, `resolveMany`, `override` or `overrideMany` argument that names an interface or a type written as a value: it holds nothing at run time. A `provider` that holds such a name through a `const` says it as `NEO_CONFIG_UNSUPPORTED`.

```text
NEO_TOKEN_UNSUPPORTED: type-only-name '<name>' is declared as a type only, so this name holds no value at run time.
```

An import that no registration needs is accepted. On a tsconfig.json project, so is one used only in a factory body or in a `useValue` expression. An `https:` module is not read, and is never reported as unresolved.

**Fix**: Use a token the build can identify (an exported class, useInterface\<T>() or useProperty()), and check that its import resolves.
**Fix** (reason `undeclared-name`): Declare the name here, or import it from a module that exports it.
**Fix** (reason `type-only-class`): Import the class as a value, without type on the import. When a module exports it as a type only (export type), export it as a value there.
**Fix** (reason `type-only-name`): Name a class, or write useInterface\<T>() as the token of an interface or a type.
**Fix** (reason `unnamed-type`): Declare an interface over the type, then use it in useInterface\<T>() and as the parameter type: interface Config extends z.infer\<typeof schema> {}. For a function: interface Handler { (event: string): void }.
**Fix** (reason `declared-entry`): Take the entry out of declareContainerTokens and register it with a factory (useFactory: true) that reads the old container. A class that is only not exported can be exported instead.
**Fix** (reason `primitive`): Register a property token for the parameter with its value: { token: useProperty(Class, 'parameter'), useValue: value }.
**Fix** (reason `object-literal`): Declare an interface for the type of the parameter, type the parameter with it and register it with useInterface\<T>(). For an array, do so for the element: register it with multi: true and give the class a factory whose dependencies hold { all: ... }.

**Example**

```ts
// ❌ A literal is not a token
{ token: 'config', provider: Config }

// ✅ An exported class, useInterface<T>() or useProperty()
{ token: useInterface<IConfig>(), provider: Config }
```

## NEO_TOKEN_COLLISION

**Message**

```text
NEO_TOKEN_COLLISION: <descriptor> <> <descriptor>
```

**Cause**: Two descriptors with one key. It is reported as a diagnostic at the registration on an injection token. `NEO_TOKEN_COLLISION` on a constructor parameter still stops the whole analysis.

**Fix**: Give the two tokens distinct declarations: they have the same identity.

**Example**

```ts
// ❌ Two token declarations the build cannot tell apart: they have the same identity
// ✅ Give each token its own declaration
```

## NEO_TOKEN_BOUNDARY_UNSUPPORTED

**Message**

```text
NEO_TOKEN_BOUNDARY_UNSUPPORTED: <reason>
```

**Cause**: An external token not described by the token manifest. The reason follows the code, as for `NEO_TOKEN_UNSUPPORTED`. A manifest lists `useInterface` consts, never classes. In a workspace, a linked package whose `exports` point to TypeScript source is read as source of the project and needs no manifest ([monorepos](/guide/monorepos)).

**Fix**: Publish an interface token in the token manifest of the package that owns it. For a class, or without a manifest, declare a class or an interface of this project over the type and use it as the token.
**Fix** (reason `workspace-link`): Install the package from its archive, or, when it is a link, set "preserveSymlinks": true in the compilerOptions of the consumer tsconfig.
**Fix** (reason `contract-version`): Keep one installed version of the package: deduplicate it, or pin it with an "overrides" or "resolutions" entry.

**Example**

`ExternalLogger` is an interface of another package and `ExternalDatabase` a class of another package. `ConsoleLogger` is a class of this project.

```ts
// ❌ A token of another package the manifest does not list
{ token: ExternalLogger, provider: ConsoleLogger }

// ✅ An interface: list its useInterface const in the token manifest of the package that owns it
// ✅ A class, or a package with no manifest: a declaration of this project, used as the token and as the parameter type
interface AppLogger extends ExternalLogger {}
class AppDatabase extends ExternalDatabase {}
{ token: useInterface<AppLogger>(), provider: ConsoleLogger }
```

## NEO_PROJECT_REFERENCES_UNSUPPORTED

**Message**

```text
NEO_PROJECT_REFERENCES_UNSUPPORTED: <tsconfig> lists no files and references <projects>. The plugin analyses one project.
NEO_PROJECT_REFERENCES_UNSUPPORTED: <tsconfig> includes no file and its "references" are not followed: <projects>. Run neosyringe-check -p <path> for each project, or list their files in "include".
```

**Cause**: A tsconfig that lists no files and references other projects fails the plugin build. The message names each referenced project and either the `project` option or `None of them lists`. A tsconfig that lists its own files and also references stays a warning, once per plugin instance, and the root is still analysed. The CLI exits 1 on a references-only root and names `-p`. It has no member in `DiagnosticCode` and no fix hint in the CLI report.

**Fix**: Set the `project` option of the plugin to one of the referenced projects, or run `neosyringe-check -p <path>` for each project.

**Example**

```jsonc
// tsconfig.json: ❌ no files, only references
{ "files": [], "references": [{ "path": "./app" }] }
```

Point the plugin at one project with the `project` option, or run `neosyringe-check -p <path>` for each project.

## NEO_TYPESCRIPT_UNSUPPORTED

**Message**

```text
NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found 5.4.5. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2".
NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 on Bun; found 7.1.2 on Bun 1.5.0. Install a supported version: bun add -d "typescript@~6.0.3".
NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 on Deno; found 7.1.2 on Deno 2.9.9. Install a supported version: deno add -D "npm:typescript@~6.0.3".
```

**Cause**: The TypeScript that runs the plugin, the ts-patch transformer or `neosyringe-check` is outside `~5.9.3 || ~6.0.3 || ~7.1.2`. Those three stop with this code. The editor adds one diagnostic with this message and keeps working. `neosyringe-check doctor` reports a `typescript` error and does not print this code. The message names the range and the version found. A pre-release is a warning: the build warns once and continues, and `neosyringe-check` prints one warning on stderr and continues. One exception: a pre-release of TypeScript 7 or later whose `x.y.z` is outside the range is not supported and gets this code (`7.2.0-dev.20261217.1`, `7.1.0-beta`, `8.0.0-beta`). The `typescript` check of `neosyringe-check doctor` still reports any pre-release as `unknown`. It has no member in `DiagnosticCode` and no fix hint in the CLI report.

On Bun and Deno, the range is `~5.9.3 || ~6.0.3`: TypeScript 7 is refused there, a pre-release of it included, and the message names the runtime. A pre-release of 5.9 or 6.0 warns, as on Node. With a version such as 7.1.2, `neosyringe-check doctor` reports a `binding` error that prints this message, with the install command as its fix. On Bun and Deno, a pre-release of 7 inside the range of Node, such as `7.1.2-beta`, also gets a `binding` error from `doctor`, which then exits 1. `bunx neosyringe-check` runs on Node when Node is installed, and then takes the range of Node.

Inside the range, this code also stops a TypeScript 7.1 whose compiler client lacks a part NeoSyringe reads. That message names the part, the version and the range; use another version of the range.

TypeScript 7.0 is not supported: it is outside the range and gets this code. On TypeScript 7.1, which is inside the range, the tsc guard and the ts-patch transformer stop with ``typescript <version> runs through the NeoSyringe bundler plugin or `neosyringe-check build` only: use @djodjonx/neosyringe-plugin with Vite, Rollup, webpack or esbuild, or run `neosyringe-check build` in a project that builds with tsc only.``, and the editor adds one diagnostic with `typescript <version> runs through the NeoSyringe VS Code extension only: install "NeoSyringe" (djodjonx.neosyringe-vscode): https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension`

**Fix**: Install a TypeScript inside the supported range, as the message says.

**Example**

```sh
npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2"
# Bun
bun add -d "typescript@~6.0.3"
# Deno
deno add -D "npm:typescript@~6.0.3"
```

## NEO_BUNDLER_UNSUPPORTED

**Message**

```text
NEO_BUNDLER_UNSUPPORTED: @rollup/plugin-typescript compiles TypeScript before NeoSyringe can read it. Replace it with rollup-plugin-esbuild: plugins: [neoSyringePlugin.rollup(), esbuild()].
```

**Cause**: A Rollup build whose `plugins` hold `@rollup/plugin-typescript`: it compiles TypeScript before NeoSyringe can read it. The build stops in `buildStart`, before any file is read, in either order of the two plugins. Only Rollup is checked; a plugin named `typescript-paths` is not refused. It has no member in `DiagnosticCode` and no fix hint in the CLI report.

**Fix**: Replace `@rollup/plugin-typescript` with `rollup-plugin-esbuild`, as `plugins: [neoSyringePlugin.rollup(), esbuild()]`.

**Example**

`typescript` and `esbuild` are the plugins that `@rollup/plugin-typescript` and `rollup-plugin-esbuild` export.

```ts
// ❌
plugins: [typescript(), neoSyringePlugin.rollup()]

// ✅ Replace it with rollup-plugin-esbuild
plugins: [neoSyringePlugin.rollup(), esbuild()]
```

## NEO_NOT_INITIALIZED

**Message**

```text
NEO_NOT_INITIALIZED: [<name>] call await container.initialize() before resolve
```

**Cause**: `resolve` before `initialize()` finished, and while a cancelled initialization has not ended.

**Fix**: Await `container.initialize()` before the first `resolve`.

**Example**

```ts
// ❌
const service = container.resolve(Service);

// ✅
await container.initialize();
const service = container.resolve(Service);
```

## NEO_INIT_OPTIONS_CONFLICT

**Message**

```text
NEO_INIT_OPTIONS_CONFLICT: [<name>] initialize() is running with another signal
```

**Cause**: `initialize({ signal })` while an initialization is running with another signal, or with none: only no options or the same signal join it. The call is refused and the running initialization is not touched.

**Fix**: Pass the same signal, or no options, to join the initialization that is running.

**Example**

`one` and `two` are two `AbortController`s.

```ts
const first = container.initialize({ signal: one.signal });
await container.initialize({ signal: one.signal }); // ✅ the same signal joins
await container.initialize({ signal: two.signal }); // ❌ NEO_INIT_OPTIONS_CONFLICT
```

## NEO_CONTAINER_BUSY

**Message**

```text
NEO_CONTAINER_BUSY: [<name>] container is transitioning
```

**Cause**: `resolve`, `initialize`, `destroy`, `createScope`, `override` and `clearOverrides` during a reconfiguration. `override`, `clearOverrides` and `createScope` also while `initialize()` is running or cancelling. `override` and `clearOverrides` also while the container is destroying. `overrideMany` is refused in the same states as `override`. A synchronous graph whose only disposal slots are `dispose()` classes is busy for the same two methods until the promise of `destroy()` settles, then they answer `NEO_CONTAINER_DESTROYED` (before the disposal protocols that window did not exist and the code was `NEO_CONTAINER_DESTROYED`).

**Fix**: Wait for the running `initialize()` or `destroy()` to settle, then call again.

**Example**

```ts
const ready = container.initialize();
await container.override(Clock, () => fakeClock); // ❌ NEO_CONTAINER_BUSY while initialize() runs
await ready;
await container.override(Clock, () => fakeClock); // ✅
```

## NEO_CONTAINER_FAILED

**Message**

```text
NEO_CONTAINER_FAILED: [<name>] container initialization failed at <registration>
NEO_CONTAINER_FAILED: [<name>] container initialization failed
```

**Cause**: `resolve` and `createScope()` after `initialize()` rejected, an `initialize({ signal })` that was aborted included. When a step of `initialize()` failed, the message names the registration. With no step to name, it stays `NEO_CONTAINER_FAILED: [<name>] container initialization failed`. The error of `resolve` has a `cause`: `signal.reason`, or the factory error that came first. The error of `createScope()` of an async container has none. `override`, `overrideMany` and `clearOverrides` too.

**Fix**: Read `error.cause` for the first failure, fix it, and build a new container.

**Example**

```ts
await container.initialize().catch(() => undefined); // a factory threw
container.resolve(Service); // ❌ NEO_CONTAINER_FAILED, the cause is the factory error
```

## NEO_FACTORY_RETURNED_PROMISE

**Message**

```text
NEO_FACTORY_RETURNED_PROMISE: factory <label> returned a promise, but the build does not flag it async: write the provider async or declare its return type Promise<T>
```

**Cause**: A factory the build does not flag async answered a native `Promise`: `resolve`, `resolveAll` or an eager `initialize()` throws it, after the context of the factory is expired, and nothing is stored. The message names the token. A factory is flagged async when it is an `async` function, or when its return type is named `Promise` or `PromiseLike`; a call that returns `any` is not. Only a `Promise` of the same realm is refused (`instanceof Promise`): a promise of another realm, or a thenable that is not a `Promise`, is a [thenable service](#thenable-services) and is injected as it is. [How the build decides](#how-the-build-decides-a-factory-is-async) is below.

**Fix**: Write the provider async, or declare its return type Promise\<T>: the build awaits only a factory it can see is async.

**Example**

`IClient` is the token of a client, and `lib` a library with no types.

```ts
// ❌ lib is any: the build does not see a promise
{ token: IClient, useFactory: true, dependencies: [], provider: () => lib.connect() }

// ✅
{ token: IClient, useFactory: true, dependencies: [], provider: async () => lib.connect() }
```

## NEO_CONTAINER_DESTROYED

**Message**

```text
NEO_CONTAINER_DESTROYED: [<name>] container is destroyed
```

**Cause**: Use of a destroyed container (`resolve`, `initialize`, `createScope`).

**Fix**: Do not use a container after `destroy()`: build a new one, or keep it alive.

**Example**

```ts
await container.destroy();
container.resolve(Service); // ❌ NEO_CONTAINER_DESTROYED
```

## NEO_SCOPE_PARENT_DESTROYED

**Message**

```text
NEO_SCOPE_PARENT_DESTROYED: [<name>] parent is destroyed: <parent>
```

**Cause**: A child needs a parent that was destroyed. `createScope({ values })` of a container with `scopeInputs` checks its parents too, before it reads the values; the `createScope()` of a container without inputs does not.

**Fix**: Destroy the child before its parent, or keep the parent alive while its children are used.

**Example**

`parent` registers `Logger`, and `child` declares `useContainer: parent` without `scopeInputs`.

```ts
await parent.destroy();
child.resolve(Logger); // ❌ NEO_SCOPE_PARENT_DESTROYED
```

## NEO_SCOPE_INPUT_UNKNOWN

**Message**

```text
NEO_SCOPE_INPUT_UNKNOWN: [<name>] scope input 'X' is not declared
```

**Cause**: `createScope({ values })` was given a token the container does not declare in `scopeInputs`. The message names it: `scope input 'X' is not declared`.

**Fix**: Give only tokens listed in `scopeInputs`.

**Example**

`other` is a token that `scopeInputs` does not list.

```ts
requests.createScope({ values: [{ token: other, useValue: 1 }] }); // ❌ not in scopeInputs
```

## NEO_SCOPE_INPUT_DUPLICATE

**Message**

```text
NEO_SCOPE_INPUT_DUPLICATE: [<name>] scope input 'X' is given twice
```

**Cause**: `createScope({ values })` was given a declared token twice: `scope input 'X' is given twice`.

**Fix**: Give each declared token once.

**Example**

`a` and `b` are two values for the same input.

```ts
requests.createScope({ values: [{ token: requestToken, useValue: a }, { token: requestToken, useValue: b }] }); // ❌
```

## NEO_SCOPE_INPUT_MISSING

**Message**

```text
NEO_SCOPE_INPUT_MISSING: [<name>] scope inputs missing: A, B
```

**Cause**: `createScope()` without values, or without one of the declared inputs. The message lists every missing input, in declared order: `scope inputs missing: A, B`. A scope never inherits the values of the scope it comes from, so `scope.createScope()` asks for all of them again.

**Fix**: Give every token of `scopeInputs`, in `values`.

**Example**

`a` is the value given to `requestToken`, and `retries` is the token of a second input.

```ts
requests.createScope(); // ❌ the inputs are required
requests.createScope({ values: [{ token: requestToken, useValue: a }, { token: retries, useValue: 3 }] }); // ✅
```

## NEO_SCOPE_INPUTS_INVALID

**Message**

```text
NEO_SCOPE_INPUTS_INVALID: [<name>] createScope() needs { values: [{ token, useValue }] }
```

**Cause**: `createScope(options)` where `options` is not an object, `options.values` is not a list, or an entry is not an object: `createScope() needs { values: [{ token, useValue }] }`.

The five `NEO_SCOPE_INPUT*` codes are raised before any value is stored and before any factory runs: a refused `createScope` builds nothing. The values are checked in this order: the shape of the options, then each entry in list order (unknown, then repeated), then the missing inputs. A token is compared by the id the build gave it, so two interfaces of the same shape are two tokens at run time. The checker cannot tell them apart: see [types](./container.md#containertemplate-and-boundcontainer).

**Fix**: Pass `{ values: [{ token, useValue }] }` to `createScope`.

**Example**

`a` is the value given to `requestToken`.

```ts
requests.createScope([requestToken]); // ❌ options is a list
requests.createScope({ values: [{ token: requestToken, useValue: a }] }); // ✅
```

## NEO_SCOPE_INPUTS_UNBOUND

**Message**

```text
NEO_SCOPE_INPUTS_UNBOUND: [<name>] resolve() needs scope inputs: A, B; call createScope({ values })
```

**Cause**: `resolve`, `resolveAll`, `resolveMany` or `initialize` on the model of a container with `scopeInputs`, called from untyped code. The type has none of them. The message names the operation and the inputs. `initialize()` rejects, the others throw. The model stays usable: it still makes scopes and can be destroyed.

**Fix**: Create a scope with `createScope({ values })`, and resolve from the scope.

**Example**

```ts
requests.resolve(Service); // ❌ the model of the scopes does not resolve
requests.createScope({ values: [/* ... */] }).resolve(Service); // ✅
```

## NEO_TEST_API_DISABLED

**Message**

```text
NEO_TEST_API_DISABLED: [<name>] test overrides are disabled
```

**Cause**: `override`, `overrideMany` or `clearOverrides` in a build without `testOverrides: true`. `overrideMany([])` too. A build that enables `testOverrides` with `NODE_ENV` set to `production` fails with `NEO_TEST_API_DISABLED: testOverrides cannot be enabled when NODE_ENV is production`.

**Fix**: Build with `testOverrides: true`, outside production.

**Example**

```ts
neoSyringePlugin.vite({ testOverrides: true }) // ✅ in the build of your tests
```

## NEO_OVERRIDE_MULTI_UNSUPPORTED

**Message**

```text
NEO_OVERRIDE_MULTI_UNSUPPORTED: [<name>] cannot override a multi token
```

**Cause**: `override` of a `multi` token, or a `multi` token in an `overrideMany` batch. A class and `useInterface<T>()` of that class are one token: both spellings are refused.

**Fix**: Override a token that is not `multi`.

**Example**

```ts
await container.override(Plugin, () => fake); // ❌ Plugin is multi
```

## NEO_OVERRIDE_ALIAS_UNSUPPORTED

**Message**

```text
NEO_OVERRIDE_ALIAS_UNSUPPORTED: [<name>] cannot override an alias: override its target 'X'
```

**Cause**: `override` of an alias (`useExisting`), or an alias in an `overrideMany` batch. Nothing is invoked, disposed or changed. A class and `useInterface<T>()` of that class are one token: both spellings of the alias are refused. The message names the target to override instead: `cannot override an alias: override its target 'X'`, where `X` is the end of the chain.

**Fix**: Override the target the message names.

**Example**

`Alias` is an alias (`useExisting`) of the class `Target`.

```ts
await container.override(Alias, () => fake); // ❌
await container.override(Target, () => fake); // ✅ the end of the chain
```

## NEO_OVERRIDE_DUPLICATE

**Message**

```text
NEO_OVERRIDE_DUPLICATE: [<name>] duplicate override in batch
```

**Cause**: The same token twice in one `overrideMany` batch. A class and `useInterface<T>()` of that class are one token: a batch with both is refused. Nothing is invoked, disposed or changed.

**Fix**: Give each token once in the batch.

**Example**

`a` and `b` are two replacement clocks.

```ts
await container.overrideMany([[Clock, () => a], [Clock, () => b]]); // ❌ the same token twice
```

## NEO_OVERRIDE_INVALID

**Message**

```text
NEO_OVERRIDE_INVALID: [<name>] override must be a factory
```

**Cause**: An `overrideMany` entry whose factory is not a function. Nothing is invoked, disposed or changed.

**Fix**: Give a factory function for each entry.

**Example**

```ts
await container.overrideMany([[Clock, fakeClock]]); // ❌ not a function
await container.overrideMany([[Clock, () => fakeClock]]); // ✅
```

## NEO_FACTORY_CONTEXT_EXPIRED

**Message**

```text
NEO_FACTORY_CONTEXT_EXPIRED: [<name>] context used after the factory returned
```

**Cause**: A factory context used after the factory returned, its `signal` included.

**Fix**: Use the factory context only while the factory runs: resolve what you need before it returns.

**Example**

```ts
// ❌ The context is read after the factory returned
{ token: Report, useFactory: true, dependencies: [Logger], provider: (ctx) => () => ctx.resolve(Logger) }

// ✅ Resolve what you need before it returns
{ token: Report, useFactory: true, dependencies: [Logger], provider: (ctx) => { const logger = ctx.resolve(Logger); return () => logger; } }
```

## Rules and errors with no code

### How the build decides a factory is async

`initialize()` awaits a factory only when the build flags it async. The build flags a factory when it is an `async` arrow or function expression, or when its return type is named `Promise` or `PromiseLike`. It reads the text and the declared type, not the value the factory returns at run time.

- A factory that is not flagged and answers a native `Promise` throws `NEO_FACTORY_RETURNED_PROMISE` at `resolve()`, or at `initialize()` for an eager singleton. This is the case of a call typed `any`: `() => lib.connect()` with `lib: any` is not flagged. Write it `async () => lib.connect()`.
- A factory that is not flagged and answers anything else is the service as it is.
- A factory that is flagged keeps its behaviour: its promise is awaited.
- The test is `instanceof Promise`. A promise built in another realm, or a `PromiseLike` that is not a `Promise`, is not recognized: it is a thenable service.

### Thenable services

A **thenable service** is a value with a callable `then` that is not a native `Promise`, for example a query builder. NeoSyringe injects it as it is, whether it comes from a class token or from a factory the build does not flag async, and never calls its `then`. `resolve()` returns that exact instance.

A thenable service cannot come from an `async` factory: JavaScript adopts a thenable that an `async` function returns, so the container receives what the thenable settles with. A consumer that `await`s a thenable service gets that settled value too.

### Other limits

- Resolving a `multi` token with `resolve` fails with `NEO_MULTI_REQUIRES_RESOLVE_ALL`, at build time when the call is visible.
- `override` of a `multi` token rejects with `NEO_OVERRIDE_MULTI_UNSUPPORTED`. So does a `multi` token in an `overrideMany` batch.
- `on('resolve', listener)` fires on every successful single `resolve`, cache hits included, and returns the function that unsubscribes.

### Limits

- A ring of factories is rejected with `NEO_CYCLE` and no `RangeError`, up to depth 50000.
- A transient factory that returns `undefined` resolves `undefined`.

### Migration

A singleton whose value is `undefined` resolves `undefined`: `resolve` does not throw `NeoServiceNotFoundError` for it. A local `undefined` does not fall through to a parent that registers the same token.

In a container with async work (its own async factory, or a parent that needs `initialize()`), a synchronous factory that calls `initialize()` while the container is initializing or cancelling gets `NEO_CONTAINER_BUSY`. It does not join the running call, which could deadlock: call `initialize()` from the application, not from a factory. In a container with none, the inner call resolves.

Once the container has settled, the call keeps its own result: `ready` resolves, `failed` rejects with the first failure, and `destroyed` rejects with `NEO_CONTAINER_DESTROYED`. A factory that awaits, then calls `initialize()`, does not get `NEO_CONTAINER_BUSY`. A factory resolved after the container is ready, including one resolved from a scope, gets the resolved promise.

### Failures with no code of their own

One failure has no code of its own. When `initialization.concurrency` is above 1 and two or more factories fail during `initialize()`, the promise rejects with an `AggregateError`, message `initialization failed`: `errors` lists the failures in the order they happened and `cause` is the first. A single failure rejects with the factory's own error, as at `concurrency: 1`. The rollback then runs as for a sequential initialization, see [Async Factories](/api/configuration#when-a-concurrent-initialization-fails).

A cancelled initialization has no code of its own either. `initialize({ signal })` rejects with `signal.reason`, the very object that was passed to `abort()`, as soon as the signal aborts, even when the work is still running. The work keeps the first failure it meets: a factory error that is thrown before the next check wins over the abort reason, and a `dispose` that throws during the rollback makes the wrapper described under [Async Factories](/api/container#the-errors). The container is failed with that failure, so the next `initialize()` rejects with it and `resolve()` throws `NEO_CONTAINER_FAILED`. A `signal` option that is not a signal is a type error. Untyped code that passes one (a string, an object without `addEventListener` and `removeEventListener`) gets a rejected `TypeError` and nothing starts. There is no default timeout: a deadline is a signal you build, see [Async Factories](/api/container#a-deadline-is-yours).

Observation adds no code. An event of a failed operation carries `errorCode` only when the error the application threw has a string `code` that matches `NEO_[A-Z0-9_]+`, for example a factory that throws an error with `code: 'NEO_PAYMENT_REFUSED'`; any other error ends the operation with `outcome: 'error'` and no code. The event never carries the message or the stack. See [Observability](/api/types#what-an-event-holds).

### The build plugin is missing

```text
NeoSyringe: useInterface<T>() called at runtime. The build plugin is missing.
```

**Cause:** The code runs without the build plugin. The plugin is missing from the build config, or from the config of the test runner.

**Fix:** Add the plugin to the config that runs the code: the build config, and `vitest.config.ts` for the tests. See [Testing](/guide/testing).

tsx, ts-node and Next.js with Turbopack run no plugin. See [Development tools](/guide/setup/development) for what to use.

### Provider does not implement the interface

```
Type mismatch: Provider 'LogService' is not assignable to token type 'IUserRepository'.
```

An abstract class token gets the same error when its class provider does not have its shape. The provider does not have to extend the class. `tsc` accepts any two classes here, so only the build reports it.

```
Type mismatch: Provider 'MemoryCache' is not assignable to token type 'Cache'.
```

- A token class with a `private`, `protected` or `#` member, own or inherited, cannot be matched by a class that does not extend it. Such a provider is refused only when it lacks the name of a required public member. Types are not compared.
- Not checked: a token class or a provider class with type parameters, its own or those of the function around it, a concrete class token, and a factory, whose return the types check.

The error sits at the registration. The token may be the `useInterface<T>()` call itself, a const, an imported const or a member of an object of tokens: the provider, and the return of a factory, are checked the same way.

**Fix** (reason `provider-type`): Give the token a provider that has every member of its type, or register the provider under a token of its own type.

### `useValue` with a primitive type

```
useValue cannot be used with primitive type 'string'.
Use useProperty<string>(TargetClass, 'paramName') instead.
```

**Fix:** Use [`useProperty`](../guide/registering#property-token) for string, number, and boolean values.

```typescript
// ❌
{ token: useInterface<string>(), useValue: 'http://localhost' }

// ✅
const apiUrl = useProperty<string>(ApiService, 'apiUrl');
{ token: apiUrl, useValue: 'http://localhost' }
```

### Property token that does not fit its parameter

```
Type mismatch: useProperty<string>(Pricing, 'rate') does not fit parameter 'rate' of 'Pricing', which is 'number'. Write useProperty<number>(Pricing, 'rate'), or give the parameter a type that accepts 'string'.
Type mismatch: 'Pricing' has no constructor parameter 'maxx'. Did you mean 'max'?
```

The check, the editor and every build report it as `type-mismatch`, at the registration or at the element of `scopeInputs`. The name is a parameter of the constructor the container calls: the one of the class, else the inherited one. A name no parameter is close to gives the list of the parameters.

`T` must be assignable to the type of the parameter. A wider parameter accepts it (`string | number`, `unknown`, a base interface, a union of literals for one of them). An optional or defaulted parameter accepts `T | undefined`. A type that holds a type parameter nothing resolves is not compared, its name is. A class whose constructor the build cannot read (`Date`, a class that extends `Error`) is not compared.

**Fix:** Give the token the type of the parameter, or correct the name.

```typescript
class Pricing { constructor(public rate: number, public max?: number) {} }

// ❌
{ token: useProperty<string>(Pricing, 'rate'), useValue: '0.2' }

// ✅
{ token: useProperty<number>(Pricing, 'rate'), useValue: 0.2 }
```

### `useValue` with a class token

```
useValue cannot be used with a class token. Use provider: MyClass to register a class, or useInterface<T>() with useValue for an interface token.
```

`useValue` only works for interface tokens (`useInterface<T>()`) and property tokens (`useProperty<T>()`), which are resolved by string comparison. A class-constructor token is resolved by class identity, which a pre-built value has no way to satisfy.

**Fix:** For a plain registration, use `provider: MyClass`. For a pre-built instance under a class token, use a factory instead of `useValue`:

`SomeConcreteClass` is a class of the application, and `someInstance` an instance that your code built.

```typescript
// ❌ Throws TypeMismatchError
{ token: SomeConcreteClass, useValue: someInstance }

// ✅ Correct
{ token: SomeConcreteClass, provider: () => someInstance, useFactory: true, dependencies: [] }
```

### Service not found

Unlike every error above, this one is thrown by the **generated container itself**, at `resolve()` time. It has no `NEO_*` code. The build reports most of these calls first, as [`NEO_MISSING_PROVIDER`](#neo-missing-provider).

```
NeoServiceNotFoundError: [ContainerName] Service not found or token not registered: <token>
```

A function or class used as a token with no name is printed as `(anonymous)`. The message does not contain the function's source.

**Cause:** You called `container.resolve(token)` (or an auto-wired class depends on `token`) for a token that isn't registered in that specific container, its `useContainer` parent chain, or its `legacy` containers.

**Fix:**
- Double-check you're resolving from the right container — a token registered in a sibling module's container is not visible unless shared through `useContainer` (see [Composing Containers Across Modules](../guide/parent-container.md)).
- If this is meant to come from a parent/legacy container, confirm the token was actually registered there. The build checks the constructor parameters, and each `resolve` call whose container it can follow: see [Where the build checks `resolve`](/guide/resolving#where-the-build-checks-resolve). The calls it cannot follow reach this error: a container passed through untyped code, or a receiver accepted with `validation: 'compatible'`.

## Legacy numbered codes

| Code | Type | Entry |
|------|------|-------|
| 9995 | `missing` | [`NEO_MISSING_PROVIDER`](#neo-missing-provider) |
| 9996 | `cycle` | [`NEO_CYCLE`](#neo-cycle) |
| 9997 | `type-mismatch` | [Provider does not implement the interface](#provider-does-not-implement-the-interface), [`useValue` with a primitive type](#usevalue-with-a-primitive-type), [`useValue` with a class token](#usevalue-with-a-class-token), [`NEO_ASYNC_TRANSIENT`](#neo-async-transient) |
| 9998 | `duplicate` | [`NEO_DUPLICATE_PROVIDER`](#neo-duplicate-provider) |
