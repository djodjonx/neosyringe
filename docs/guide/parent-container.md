# Parent containers

`useContainer` lets a container ask another one for the tokens it does not register.

<<< @/../examples/new-api/parent.ts#container

`userModule` and `orderModule` resolve the same logger object: the child asks its parent, and the parent's singleton answers. The parent may live in the same file or in another one. In the same file, give each `defineBuilderConfig` call its own variable.

::: tip `useContainer` shares instances, `extends` shares recipes
With `useContainer` the child gets the parent's own singleton. With `extends` (a partial) each container builds its own instances from the same registrations, and nothing is shared at run time. Two modules that must see the same event bus use `useContainer`. Two modules that only want the same boilerplate use `extends`: see [Multiple containers](./multi-containers.md#when-to-use-several-containers).
:::

## Resolution order

```mermaid
sequenceDiagram
    participant Caller
    participant Child as Container
    participant Parent as Parent Container

    Caller->>Child: resolve(token)
    alt Found locally
        Child-->>Caller: instance
    else Not found locally
        Child->>Parent: resolve(token)
        alt Found in parent
            Parent-->>Child: instance
            Child-->>Caller: instance
        else Not found anywhere
            Parent--xChild: NeoServiceNotFoundError
            Child--xCaller: NeoServiceNotFoundError
        end
    end
```

A service the child registers must find every dependency in the child or in a parent. A dependency found nowhere fails the build with `NEO_MISSING_PROVIDER`.

## Override a parent token

Registering a token the parent already holds is a build error. In the blocks below, `ILogger` is a logger interface, as in [Splitting the config](./partials.md):

```ts
const parent = defineBuilderConfig({
  injections: [
    { token: useInterface<ILogger>(), provider: ConsoleLogger }
  ]
});

// ❌ This throws an error!
const child = defineBuilderConfig({
  useContainer: parent,
  injections: [
    { token: useInterface<ILogger>(), provider: FileLogger }  // Duplicate!
  ]
});
// Error: Duplicate registration: 'useInterface<ILogger>()' is already registered in parent container 'parent'.
```

`scoped: true` says the replacement is intended. The token is then resolved in this container, with its own instance:

```ts
const child = defineBuilderConfig({
  useContainer: parent,
  injections: [
    { 
      token: useInterface<ILogger>(), 
      provider: FileLogger,
      scoped: true  // ✅ Resolved in THIS container
    }
  ]
});
```

A scoped token replaces the parent's only inside the child. The other children keep the parent's. This keeps a module's cache, logger or test double local without touching its siblings.

## Scoped Lifecycle with Parent Containers

A scoped registration may use another lifecycle than the parent's:

<<< @/../examples/new-api/parent.ts#lifecycle

A service the parent already owns keeps the parent's dependencies. Replacing `Logger` in a child does not rewire a `Service` that the parent built. Register `Service` in the child too, with `scoped: true`, when it must see the child's logger. [Testing](./testing.md#a-scoped-mock-through-a-child-container) shows the test of this rule.

## Hierarchy

Containers chain. A child sees its parent and the parent's parents, and `scoped: true` works at any level:

<<< @/../examples/new-api/parent.ts#hierarchy

Keep the shared parent small: cross-cutting services such as a logger, an event bus or a clock, not the services of one domain. Name each container: the name appears in error messages.

If a parent has async factories, the child must be initialized too: see [Container lifecycle](./container-states.md#async-parents).

## Error Messages

When you forget `scoped: true`, the build reports `NEO_DUPLICATE_PROVIDER` with this message:

```text
Duplicate registration: 'useInterface<ILogger>()' is already registered in parent container 'parent'.
```

Add `scoped: true` if replacing the parent's registration is intended.
