# Use NeoSyringe in a Nuxt app <Badge type="tip" text="main only" />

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

## 3. Resolve in a composable

`useProducts` resolves a singleton service once, and a transient service (a new instance on each call) through `getRequestContext`.

<<< @/../examples/nuxt/app/composables/useProducts.ts#resolve

<<< @/../examples/nuxt/app/composables/useProducts.ts#transient

## Full example

The whole app is [examples/nuxt](https://github.com/djodjonx/neosyringe/tree/main/examples/nuxt).
