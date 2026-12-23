# Set up with Bun

Build a container with Bun, run it from its sources and test it.

This page needs Bun 1.5.0 or newer and TypeScript `~5.9.3 || ~6.0.3`.

## Install

Start in an empty folder.

```bash
bun add @djodjonx/neosyringe
bun add -d @djodjonx/neosyringe-plugin "typescript@~6.0.3"
```

## Container

The plugin reads your compiler options from `tsconfig.json`:

<<< @/../examples/setup/bun/tsconfig.json

The interface and its class go in `src/services/logger.ts`:

<<< @/../examples/setup/bun/src/services/logger.ts

The service that needs a logger goes in `src/services/user.service.ts`:

<<< @/../examples/setup/bun/src/services/user.service.ts

`src/container.ts` declares both:

<<< @/../examples/setup/bun/src/container.ts

`src/main.ts` resolves the service:

<<< @/../examples/setup/bun/src/main.ts

## Build

Replace the `package.json` that `bun add` wrote:

<<< @/../examples/setup/bun/package.json

`bun build` takes no plugin, so `build.ts` calls `Bun.build`:

<<< @/../examples/setup/bun/build.ts

```bash
bun run build
bun run start
```

The last command prints `[LOG] Creating user: John Doe`.

From Bun 1.2.22 to before 1.5.0, only the build works, without `bunfig.toml`.

## Run directly

`bun run dev` runs the sources, for development. In production, use the build.

The plugin is preloaded by `bunfig.toml`, in the folder you start Bun from:

<<< @/../examples/setup/bun/bunfig.toml

```bash
bun run dev
```

## Test

Write a test in tests/user.service.test.ts:

<<< @/../examples/setup/bun/tests/user.service.test.ts

```bash
bun run test
```

## Limits

Under `--watch` and `--hot`, a change in a file that holds a container does not reload: restart by hand. A change in another file does.

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
