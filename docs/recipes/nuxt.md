# Use NeoSyringe in a Nuxt app

Wire the services of a Nuxt app with NeoSyringe and use them in a composable.

Requirements:

- Nuxt 4 and Vite, with the plugin set up as in [Vite](/guide/setup/vite).
- `@djodjonx/neosyringe` and `@djodjonx/neosyringe-plugin`.

## 1. Add the plugin to nuxt.config.ts

<<< @/../examples/nuxt/nuxt.config.ts#import

<<< @/../examples/nuxt/nuxt.config.ts#plugin

Pass the plugin to `vite.plugins`. Nuxt 4 builds from `app/`, and its root `tsconfig.json` only references the generated projects, so the `project` option names the tsconfig that lists `app/`.

## 2. Declare the container

<<< @/../examples/nuxt/app/di/container.ts#container

The services come from the app's own modules. `ILogger` and `IEventBus` are shared interfaces, built as `ConsoleLogger` and `InMemoryEventBus`. `IUserRepository` and `IProductRepository` are the two repositories, built as `InMemoryUserRepository` and `InMemoryProductRepository`, behind `UserService` and `ProductService`. `IRequestContext` and `IOperationTracker` are per-call services, built as `RequestContext` and `OperationTracker`.

## 3. Resolve in a composable

`useProducts` resolves a singleton service once, and a transient service (a new instance on each call) through `getRequestContext`.

<<< @/../examples/nuxt/app/composables/useProducts.ts#resolve

<<< @/../examples/nuxt/app/composables/useProducts.ts#transient

The production build checks a resolve call in a component; the dev server and the CLI do not. Put the call in a TypeScript module.

## 4. Use a container in server/

Nitro builds the `server/` folder, not Vite. Without the plugin in `nitro.rollupConfig`, the build succeeds and the route fails with a 500.

<<< @/../examples/nuxt/nuxt.config.ts#server

`server/di/container.ts`:

<<< @/../examples/nuxt/server/di/container.ts#container

`server/api/time.get.ts`:

<<< @/../examples/nuxt/server/api/time.get.ts#route

`nuxt build` and `nuxt dev` both check this container.

## Full example

The whole app is [examples/nuxt](https://github.com/djodjonx/neosyringe/tree/main/examples/nuxt).
