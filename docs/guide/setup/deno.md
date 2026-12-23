# Set up with Deno

Build a container with Deno, run it from its sources and test it.

This page needs Deno 2.8.3 or newer and TypeScript `~5.9.3 || ~6.0.3`.

## Install

Start in an empty folder.

```bash
deno add npm:@djodjonx/neosyringe
deno add -D npm:@djodjonx/neosyringe-plugin "npm:typescript@~6.0.3" npm:esbuild
```

## Container

The plugin reads your compiler options from `tsconfig.json`:

<<< @/../examples/setup/deno/tsconfig.json

The interface and its class go in `src/services/logger.ts`:

<<< @/../examples/setup/deno/src/services/logger.ts

The service that needs a logger goes in `src/services/user.service.ts`:

<<< @/../examples/setup/deno/src/services/user.service.ts

`src/container.ts` declares both:

<<< @/../examples/setup/deno/src/container.ts

`src/main.ts` resolves the service:

<<< @/../examples/setup/deno/src/main.ts

## Build

Replace the `deno.json` that `deno add` wrote:

<<< @/../examples/setup/deno/deno.json

`deno bundle` takes no plugin: build with esbuild. The script is `build.ts`:

<<< @/../examples/setup/deno/build.ts

```bash
deno task build
deno task start
```

The last command prints `[LOG] Creating user: John Doe`.

## Run directly

`deno task dev` runs the sources, for development. In production, use the build.

```bash
deno task dev
```

Set `"nodeModulesDir": "auto"` in `deno.json` when a token or a constructor dependency comes from an npm package.

## Test

Write a test in tests/user.service.test.ts:

<<< @/../examples/setup/deno/tests/user.service.test.ts

```bash
deno task test
```

## Limits

- `--watch` needs Deno 2.9.2 or newer.
- A container file with JSX or decorators does not run directly.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
