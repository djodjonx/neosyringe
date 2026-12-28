# How it works

At build time the plugin replaces each `defineBuilderConfig()` call with a generated container class, in the same file. You never write or edit that class.

<<< @/../examples/new-api/how-it-works.ts#services

<<< @/../examples/new-api/how-it-works.ts#use

## Token resolution

| Token type | How it is stored | How it is compared |
|---|---|---|
| Interface (`useInterface<T>()`) | String id derived from the type name | `token === "ILogger_abc123"` |
| Class | Reference to the class constructor | `token === ConsoleLogger` |
| Property (`useProperty<T>()`) | String id bound to class and parameter name | `token === "PropertyToken:ApiService.apiUrl"` |

`useInterface<T>()` is replaced at compile time because the id must match at the registration and at the resolve.

All services are singletons by default: the container caches each instance the first time it builds it. A transient service skips the cache.

## What ends up in your build

The size of the generated class depends on your graph and on the [profile](./profiles.md).
On the left is the call you write, on the right the class the build writes for it with `debug` off, the default and the only choice in production, where each member of a service has a short name (`debug: true` keeps the token name, as in `_get_Logger_2403694d`).
Press a number to see the two sides of a pair.

<FacingPanel :pairs="[{ label: 'ConsoleLogger', code: [5, 5], output: [1, 9] }, { label: 'ApiService', code: [6, 6], output: [11, 19] }]">
<template #code>

<<< @/../examples/new-api/how-it-works.ts#container

</template>
<template #output>

```mts
  private $a(): InstanceType<typeof ConsoleLogger> {
    let __neoValue: InstanceType<typeof ConsoleLogger> = this.instances.get("Logger_2403694d") as InstanceType<typeof ConsoleLogger>;
    if (__neoValue === undefined) {
      __neoValue = new ConsoleLogger();
      this.instances.set("Logger_2403694d", __neoValue);
    }
    this.notifyResolve("Logger_2403694d", __neoValue);
    return __neoValue;
  }

  private $b(): InstanceType<typeof ApiService> {
    let __neoValue: InstanceType<typeof ApiService> = this.instances.get(ApiService) as InstanceType<typeof ApiService>;
    if (__neoValue === undefined) {
      __neoValue = new ApiService(this.$a());
      this.instances.set(ApiService, __neoValue);
    }
    this.notifyResolve(ApiService, __neoValue);
    return __neoValue;
  }
```

</template>
</FacingPanel>

## Scope inputs

A container that declares `scopeInputs` gets more members in its class. A container without them gets none.

- A plan of the declared inputs, built once with the class.
- A third constructor parameter for the values of the scope. Without it, the model is the unbound one: its `resolve()` and `initialize()` refuse with `NEO_SCOPE_INPUTS_UNBOUND`.
- `createScope(options)`, which checks the parents, reads and validates the values, and builds the scope.
- An input is a borrowed singleton with no provider and no disposal slot: the container never disposes it.

Both emitters write the same members. The types of a rewritten program are in [Types](/api/container#containertemplate-and-boundcontainer).

## Inspect the output

Open the file after your build runs. With Vite, the output lands in `dist/`.

`debug` is a build option, off by default, and forced off in production:

```js
neoSyringePlugin.vite({ debug: true }) // or .rollup(), .webpack(), .esbuild()
```

```json
{ "transform": "@djodjonx/neosyringe-plugin/transformer", "transformProgram": true, "debug": true }
```

The second entry is the ts-patch transformer in `tsconfig.json`. With `debug`, that entry needs `@types/node` installed and `node` in `compilerOptions.types`. The choice is made at build time: when it is off, the token data is never written. The editor plugin never generates a container, so `debug` does nothing there. See [Editor plugin](/tools/editor).

With the option on, the container lists its tokens:

```js
console.log(container._graph); // ["ILogger_a1b2c3d4", "UserService_e5f6a7b8", ...]
console.log(container._dependencyGraph); // [{ token: "UserService_e5f6a7b8", dependencies: ["ILogger_a1b2c3d4"] }]
```

`_graph` is `[]` when the option is off, so reading it never breaks. Error messages name the container and a readable token: `[AppContainer] Service not found or token not registered: UnknownToken`.
