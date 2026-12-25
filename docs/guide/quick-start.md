# Quick start

Install NeoSyringe, write a container and run it. Start in an empty folder.

```bash
npm init -y
npm pkg set type=module
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin vite typescript
```

You need Node.js 22.12 or later. A `tsconfig.json` is required: step 1 shows one. The other requirements are on [Installation](/guide/installation).

## 1. Add the plugin

This is Vite. [Installation](/guide/installation) links the page of each other toolchain.

`vite.config.ts`:

<<< @/../examples/setup/vite/vite.config.ts

`tsconfig.json`:

<<< @/../examples/setup/vite/tsconfig.json

## 2. Write the services

Plain classes and interfaces. No decorators.

`src/services/logger.ts`:

<<< @/../examples/getting-started/services/logger.ts#logger

`src/services/user.service.ts`:

<<< @/../examples/getting-started/services/user.service.ts#user-service

## 3. Build the container and use it

Put the container in its own file. `ILogger` is an interface, so it is imported with `type`.

`src/container.ts`:

<<< @/../examples/getting-started/container.ts#container

`src/main.ts`:

<<< @/../examples/getting-started/main.ts#main

`resolve` infers its return type from the token. Call it on the const from `defineBuilderConfig` or on its `createScope()` result: [Where the build checks `resolve`](/guide/resolving#where-the-build-checks-resolve) lists the receivers the build follows.

## 4. Run it

```bash
npx vite build --ssr src/main.ts
node dist/main.js
```

It prints `[LOG] Creating user: John Doe`, then the user. `--ssr` builds for Node. For an app in a browser, follow [Set up with Vite](/guide/setup/vite).

## Next

- [Registering services](/guide/registering): every injection type.
- [Lifecycle](/guide/lifecycle): singleton or transient.
- [Editor plugin](/tools/editor): the build analysis in your editor.
