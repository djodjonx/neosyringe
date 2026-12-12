# Use NeoSyringe in a NestJS app <Badge type="tip" text="main only" />

Build a NestJS API whose services are wired by NeoSyringe, and compile it with `nest build`.

Requirements:

- NestJS ^10 and TypeScript ^5.9.3, the versions the example runs.
- [ts-patch](/guide/setup/tsc), which lets `tsc` run the NeoSyringe transformer.
- A NestJS app built with the Nest CLI.

## 1. Install the transformer

```bash
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin ts-patch
npm pkg set scripts.prepare="ts-patch install -s" scripts.build="nest build"
```

The `prepare` script is `ts-patch install -s` and the `build` script is `nest build`. See [TypeScript alone (tsc)](/guide/setup/tsc) for how the transformer works.

## 2. Register the transformer in tsconfig

<<< @/../examples/nestjs/tsconfig.json

## 3. Declare the container

<<< @/../examples/nestjs/src/di/container.ts

## 4. Hand the services to a Nest module

Resolve the service from the container and give it to Nest as a value provider.

<<< @/../examples/nestjs/src/di/neosyringe.module.ts

Any module that imports `NeoSyringeModule` can inject `CatsService` in its controllers.

## 5. Build and start

```bash
npm run build
node dist/main
```

## Full example

The whole API is [examples/nestjs](https://github.com/djodjonx/neosyringe/tree/main/examples/nestjs).
