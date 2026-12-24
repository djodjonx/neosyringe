# Quick start

Install NeoSyringe, write a container and run it.

```bash
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin
```

You need Node.js 22.12 or later. A `tsconfig.json` is required: [the Vite setup page shows one](/guide/setup/vite#configure). The other requirements are on [Installation](/guide/installation).

## 1. Add the plugin

<<< @/../examples/setup/vite/vite.config.ts

This is Vite. [Installation](/guide/installation) links the page of each other toolchain.

## 2. Write the services

Plain classes and interfaces. No decorators.

<<< @/../examples/getting-started/services/logger.ts#logger

<<< @/../examples/getting-started/services/user.service.ts#user-service

## 3. Build the container and use it

Put the container in its own file. `ILogger` is an interface, so it is imported with `type`.

<<< @/../examples/getting-started/container.ts#container

<<< @/../examples/getting-started/main.ts#main

`resolve` infers its return type from the token. Call it on the const from `defineBuilderConfig` or on its `createScope()` result: [Where the build checks `resolve`](/guide/resolving#where-the-build-checks-resolve) lists the receivers the build follows.

## Next

- [Registering services](/guide/registering): every injection type.
- [Lifecycle](/guide/lifecycle): singleton or transient.
- [Editor plugin](/tools/editor): the build analysis in your editor.
