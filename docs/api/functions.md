# Functions

The six functions the package exports. Each entry has a type, details, an example and links.

## defineBuilderConfig

**Type**

```ts
function defineBuilderConfig<const C extends BuilderConfig>(config: C): ContainerFor<C>
```

**Details**

Declares a container. The build plugin replaces the call with the generated container. Without the plugin the call throws at run time.

| Name | Type | Description |
|------|------|-------------|
| `config` | `BuilderConfig` | The container configuration. See [BuilderConfig](/api/types#builderconfig) |

It returns a `Container` by default, and a `CoreContainer` with `runtime: { profile: 'minimal' }`. See [Container API](/api/container#corecontainer-and-container).

**Example**

```ts
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export const container = defineBuilderConfig({
  name: 'AppContainer',
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger },
    { token: UserService }
  ]
});
```

**See also**

[Registering services](/guide/registering), [Resolving](/guide/resolving), [BuilderConfig](/api/types#builderconfig).

## definePartialConfig

**Type**

```ts
function definePartialConfig(config: PartialConfig): PartialConfig
```

**Details**

Declares a reusable part of a configuration. A `defineBuilderConfig` extends it with `extends`.

| Name | Type | Description |
|------|------|-------------|
| `config.injections` | `Injection[]` | Services provided by this partial |
| `config.extends` | `PartialConfig[]` | Other partials this one is built from |
| `config.expects` | `any[]` | Tokens this partial expects from its host container |

Use `expects` when the services of a partial depend on tokens that the host container registers. It is common in feature-first architectures, where a shared kernel registers the cross-cutting services.

::: tip
If the host builder does not provide a token declared in `expects`, the analyzer raises an error pointing to the builder, not the partial.
:::

**Example**

`ILogger`, `ICacheClient` and `ITokenService` are interfaces of your application, and `Login` and `Register` services of the user module.

```ts
import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';

export const loggingPartial = definePartialConfig({
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger }
  ]
});

// user/config.ts
export const userPartial = definePartialConfig({
  expects: [
    useInterface<ICacheClient>(),
    useInterface<ITokenService>(),
  ],
  injections: [
    { token: Login },
    { token: Register },
  ]
});

// app/container.ts
export const appContainer = defineBuilderConfig({
  useContainer: sharedKernel,      // provides ICacheClient and ITokenService
  extends: [loggingPartial, userPartial],
});
```

**See also**

[Splitting the config](/guide/partials), [PartialConfig](/api/types#partialconfig).

## useInterface

**Type**

```ts
function useInterface<T>(): InterfaceToken<T>
```

**Details**

Creates a token for an interface. At compile time the call becomes a unique string id.

| Name | Description |
|------|-------------|
| `T` | The interface type |

The id comes from where the type `T` is declared, not from where the call is. Calling `useInterface<ILogger>()` in three files gives the same token in all three.

**Example**

```ts
import { useInterface } from '@djodjonx/neosyringe';

interface ILogger {
  log(msg: string): void;
}

// In configuration
{ token: useInterface<ILogger>(), provider: ConsoleLogger }

// Resolution
const logger = container.resolve(useInterface<ILogger>());
```

**See also**

[Registering services](/guide/registering#interface), [InterfaceToken](/api/types#interfacetoken).

## useProperty

**Type**

```ts
function useProperty<T, C extends Constructor<unknown> = Constructor<unknown>>(
  targetClass: C,
  paramName: string
): PropertyToken<T, InstanceType<C>>
```

**Details**

Creates a token for a primitive constructor parameter.

`paramName` is a parameter of the constructor the container calls, the one of the class or the inherited one, and `T` is assignable to its type. Else the check and the build fail with [`type-mismatch`](/api/errors#property-token-that-does-not-fit-its-parameter).

| Name | Description |
|------|-------------|
| `T` | **Required.** The primitive type (`string`, `number`, `boolean`) |
| `C` | **Inferred** from `targetClass`. Rarely needs to be explicit. |

| Name | Type | Description |
|------|------|-------------|
| `targetClass` | `C` | The class that has this parameter |
| `paramName` | `string` | The parameter name |

**Example**

Only `T` needs to be explicit: the class type is inferred from the first argument. The example is the region of `examples/new-api/factories.ts`.

<<< @/../examples/new-api/factories.ts#imports

<<< @/../examples/new-api/factories.ts#properties

**See also**

[Registering services](/guide/registering#property-token), [PropertyToken](/api/types#propertytoken).

## declareContainerTokens

**Type**

```ts
function declareContainerTokens<T extends object>(container: unknown): T
```

**Details**

Declares the tokens that a legacy container provides, so the build can check a dependency on them. The legacy container receives a declared class itself; a consumer of another entry, such as an interface, is refused with [`NEO_TOKEN_UNSUPPORTED`](/api/errors#neo-token-unsupported). It returns the container as it is. `T` is not checked against the run-time value: a wrong claim compiles, and you own it.

| Name | Description |
|------|-------------|
| `T` | An object type that maps token names to types |

| Name | Type | Description |
|------|------|-------------|
| `container` | `unknown` | The legacy container instance |

**Example**

`NewService` is a class you add, which needs the services tsyringe still builds.

```ts
import { declareContainerTokens, defineBuilderConfig } from '@djodjonx/neosyringe';
import { container as tsyringeContainer } from 'tsyringe';

// Declare what tsyringe provides
const legacy = declareContainerTokens<{
  AuthService: AuthService;
  UserRepository: UserRepository;
}>(tsyringeContainer);

// Use in configuration
export const container = defineBuilderConfig({
  useContainer: legacy,
  injections: [
    { token: NewService }  // Can depend on AuthService, UserRepository
  ]
});
```

**See also**

[Migrate from another DI library](/guide/migrate-from-other-di), [BuilderConfig](/api/types#builderconfig).

## observationChannel

**Type**

```ts
function observationChannel(channel: ObservationChannel): ObservationSink

interface ObservationChannel {
  publish(message: unknown): void;
  readonly hasSubscribers?: boolean;
}
```

**Details**

Returns a sink that forwards each event of a container to `channel`, as it is: the same frozen object, nothing copied or added. While the channel says it has no subscriber (`hasSubscribers` is `false`), the event is skipped. The question is asked again at each event.

A Node `diagnostics_channel` channel fits as it is. So does any object with `publish`. The package imports nothing from Node and has no tracing SDK.

A failure of the channel is not caught here. The container isolates every sink, so it never reaches the service.

**Example**

<<< @/../examples/new-api/observability.ts#trace

**See also**

[Observability](/guide/observability), [Observation events and the state snapshot](/api/types#observation-events-and-the-state-snapshot).
