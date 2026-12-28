# Development tools

Which tools run a container while you work, and what to use in place of the others. The sources are those of the [Quick start](/guide/quick-start).

| Tool | Supported | What to use |
|------|-----------|-------------|
| Node without a build | yes | [`node --import`](#node-without-a-build) |
| tsup | yes | [`tsup`](#tsup) |
| Next.js with webpack | yes | [`next dev --webpack`](#next-js-with-webpack) |
| Next.js with Turbopack | no | [Next.js with webpack](#next-js-with-webpack) |
| tsx | no | [Node without a build](#node-without-a-build) |
| ts-node | no | [Node without a build](#node-without-a-build) |

## The build plugin is missing

tsx, ts-node and Turbopack run no NeoSyringe plugin. They stop with this error:

```text
NeoSyringe: useInterface<T>() called at runtime. The build plugin is missing.
```

In place of tsx or ts-node, use Node without a build. In place of Turbopack, use webpack.

## Node without a build

Node 22.18.0 or newer runs your TypeScript sources. Give each import its `.ts` extension.

The interface and its class go in `src/services/logger.ts`:

<<< @/../examples/setup/deno/src/services/logger.ts

The service goes in `src/services/user.service.ts`:

<<< @/../examples/setup/deno/src/services/user.service.ts

`src/container.ts` declares both:

<<< @/../examples/setup/deno/src/container.ts

`src/main.ts` resolves the service:

<<< @/../examples/setup/deno/src/main.ts

Run it:

```bash
node --import @djodjonx/neosyringe-plugin/register src/main.ts
```

Run it again after each edit:

```bash
node --watch --import @djodjonx/neosyringe-plugin/register src/main.ts
```

Three limits:

- An import without its extension fails with `Cannot find module`.
- A `tsconfig.json` path alias is not followed: the run fails with `Cannot find package`.
- Node removes the types and compiles nothing. An `enum` or a parameter property (`constructor(private x: X)`, as in the first sample of [Registering services](/guide/registering#class)) fails with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Declare the field and assign it, as `UserService` does above.

For `tsc` to accept the `.ts` imports, turn on `allowImportingTsExtensions`.

## tsup

Install `tsup`, then add `tsup.config.ts`:

<<< @/../examples/setup/tsup/tsup.config.ts

Build and run. `dist/main.js` needs `"type": "module"` in `package.json`.

```bash
npx tsup
node dist/main.js
```

## Next.js with webpack

Add the plugin to webpack in `next.config.ts`:

<<< @/../examples/setup/next/next.config.ts

A starter with Tailwind styles its CSS through Turbopack only: built with webpack, it gets no utility class. For such a starter, add the PostCSS plugin of Tailwind:

```bash
npm install -D @tailwindcss/postcss
```

`postcss.config.mjs`:

<<< @/../examples/setup/next/postcss.config.mjs

Have a `tsconfig.json` before the first build, or it stops with `Could not find tsconfig.json`.

Turbopack is the default of Next.js, so give both commands the `--webpack` flag:

```bash
npx next build --webpack
npx next dev --webpack
```

## Next

- [Installation](/guide/installation): requirements and the TypeScript range.
- [Plugin options](/api/plugin-options): every option of the plugin.
