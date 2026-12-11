# Core concepts

NeoSyringe reads your container at build time and writes the code that creates your services.

```mermaid
flowchart LR
  config["defineBuilderConfig(...)"] --> build["Build: reads and checks the config"]
  build --> container["Generated container"]
  container -->|"resolve(token)"| service["Your service"]
```

## The container

`defineBuilderConfig` takes one object and returns the container:

| Field | Role |
|---|---|
| `injections` | The registrations. Required. |
| `name` | A name for the container, used in messages. |
| `extends` | Partials whose registrations join this container. See [Splitting the config](./partials.md). |
| `useContainer` | A parent container that provides the tokens this one lacks. See [Parent Container](./parent-container.md). |

Write the call as a literal in your code. The build reads it as written, so a registration it cannot read fails the build.

## Tokens and providers

A registration pairs a token with a provider.

- The token is what you ask for: a class, `useInterface<T>()` for an interface, or `useProperty` for a primitive.
- The provider says how to build it: the class itself, another class, a factory or a value.

[Registering services](./registering.md) shows each form. [Factories](./factories.md) covers the function form.

## Dependencies come from the constructor

A class declares what it needs as constructor parameters. The build matches each parameter to a registration and writes the wiring. There are no decorators and no strings to keep in step.

If a parameter has no registration, the build fails with `NEO_MISSING_PROVIDER`. You see the error in your editor and in the CLI, before the code runs.

## Resolving

`container.resolve(token)` returns the service. Its type comes from the token, so no cast is needed. The build also checks every `resolve` call against the container it is called on. See [Resolving](./resolving.md).

## Lifecycle

A service is a singleton by default: the container builds it once and reuses it. A transient service is built again on each `resolve`. See [Lifecycle](./lifecycle.md).
