# Use NeoSyringe in a NestJS app

Build a NestJS API whose services are wired by NeoSyringe, and compile it with `nest build`.

Requirements:

- NestJS 12 and TypeScript 6.0, the versions the example runs.
- [ts-patch](/guide/setup/tsc) 4, which lets `tsc` run the NeoSyringe transformer.
- A project made by `nest new`: an ES module project, so relative imports end in `.js`.

## 1. Install the transformer

```bash
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin @djodjonx/neosyringe-lsp typescript@~6.0.3 ts-patch@4
```

On TypeScript 5.9, run this second line instead:

```bash
npm install -D @djodjonx/neosyringe-plugin @djodjonx/neosyringe-lsp typescript@~5.9.3 ts-patch@3
```

Set the scripts, then patch the compiler. `npm install <package>` does not run `prepare`, so run it once:

```bash
npm pkg set scripts.prepare="ts-patch install -s" scripts.build="neosyringe-tsc-guard && nest build"
npm run prepare
```

`neosyringe-tsc-guard` stops the build while the compiler is not patched.

## 2. Register the transformer in tsconfig

`tsconfig.json`:

<<< @/../examples/nestjs/tsconfig.json

## 3. Declare the services and the container

These are plain TypeScript classes, with no NestJS import.

`src/domain/cat.entity.ts`:

<<< @/../examples/nestjs/src/domain/cat.entity.ts

`src/domain/i-cat-repository.ts`:

<<< @/../examples/nestjs/src/domain/i-cat-repository.ts

`src/domain/cats.service.ts`:

<<< @/../examples/nestjs/src/domain/cats.service.ts

`src/infrastructure/in-memory-cat.repository.ts`:

<<< @/../examples/nestjs/src/infrastructure/in-memory-cat.repository.ts

`src/di/container.ts`:

<<< @/../examples/nestjs/src/di/container.ts

## 4. Hand the services to a Nest module

Resolve the service from the container and give it to Nest as a value provider.

`src/di/neosyringe.module.ts`:

<<< @/../examples/nestjs/src/di/neosyringe.module.ts

`src/http/dto/create-cat.dto.ts`:

<<< @/../examples/nestjs/src/http/dto/create-cat.dto.ts

`src/http/cats.controller.ts`:

<<< @/../examples/nestjs/src/http/cats.controller.ts

`src/http/cats.module.ts`:

<<< @/../examples/nestjs/src/http/cats.module.ts

Any module that imports `NeoSyringeModule` can inject `CatsService` in its controllers. Replace the root module and the entry point of the new project:

`src/app.module.ts`:

<<< @/../examples/nestjs/src/app.module.ts

`src/main.ts`:

<<< @/../examples/nestjs/src/main.ts

The root module also serves a home page:

::: details src/http/app.controller.ts

<<< @/../examples/nestjs/src/http/app.controller.ts

:::

## 5. Build and start

```bash
npm run build
node dist/main
```

The app listens on port 3000, or on `PORT`.

## Full example

The whole API is [examples/nestjs](https://github.com/djodjonx/neosyringe/tree/main/examples/nestjs).
