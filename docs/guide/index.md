# Introduction

NeoSyringe is dependency injection for TypeScript, resolved at build time. A plugin reads your `defineBuilderConfig(...)` call and replaces it with a generated container.

<<< @/../examples/getting-started/container.ts#container

## What the build does

- Your classes stay plain: no decorators and no `reflect-metadata`.
- `useInterface<T>()` gives an interface a token. The build derives its id.
- A missing provider, a cycle or a duplicate stops the build, and the IDE plugin and the [CLI](./cli.md) report it too.
- `container.resolve(UserService)` returns `UserService`: the type follows the token.

A missing provider is reported like this:

```text
NEO_MISSING_PROVIDER: Missing injection: 'ILogger' required by 'UserService' is not registered.
```

See the [error reference](/api/errors) for every code.

## How it works

```mermaid
sequenceDiagram
    participant Dev as Your code
    participant Plugin as Build plugin
    participant Container as Generated container

    Dev->>Plugin: defineBuilderConfig({...})
    Plugin->>Plugin: Analyze the configuration
    Plugin->>Container: Generate the container class
    Plugin-->>Dev: Replace the call with generated code
    Dev->>Container: resolve(UserService)
    Container-->>Dev: instance
```

[How It Works](./generated-code.md) shows what ends up in your build.

## What it asks of you

- You need a build step. `defineBuilderConfig(...)` throws if the plugin did not replace it.
- Factories declare their `dependencies`, and `destroy()` is final.
- No size or speed figure is promised. See [Profiles](./profiles.md) for the one published measurement.

[Alternatives](./alternatives.md) lists what other libraries say about themselves, with the date it was read.

## Next

- [Quick start](/guide/quick-start): your first container in 5 minutes.
- [Installation](/guide/installation): packages, TypeScript range and `tsconfig.json`.
