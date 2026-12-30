# Monorepos

The build, the CLI and the editor read an installed token alike. See [Going to production](/recipes/production).

## Publish a token package

Compile the package with the transformer, not plain `tsc`. Write its tokens manifest and name it in `neosyringe.tokensManifest`:

<<< @/../examples/setup/shared-tokens/package.json

<<< @/../examples/setup/shared-tokens/tsconfig.json

<<< @/../examples/setup/shared-tokens/src/index.ts

Install it as in [TypeScript setup](/guide/setup/tsc), with its `prepare.mjs`. On TypeScript 7.1, `build:ts7` runs `neosyringe-check build`, then writes the manifest. In `tokens`:

```bash
npm run prepare
npm run build      # TypeScript 5.9 and 6
npm run build:ts7  # TypeScript 7.1
npm pack
```

In the application, beside `tokens`:

```bash
npm install ../tokens/acme-tokens-1.0.0.tgz
```

Set the application up with [TypeScript](/guide/setup/tsc), [esbuild](/guide/setup/esbuild) or [Vite](/guide/setup/vite). Register with `useInterface<Logger>()` and resolve with the imported const, which also works as a `token`.

`src/main.ts`:

<<< @/../examples/setup/shared-tokens/app/main.ts

Build it as that page says. `npm start` prints `[LOG] shared token`, then `[LOG] shared mail`.

The package's `LogMailer` works as a `provider`: each constructor parameter needs a published interface type. Otherwise, use a factory, or extend it with your own constructor.

## What a built package cannot share

| The package exports | The application gets |
|---|---|
| a partial, listed in `extends` | `NEO_CONFIG_UNSUPPORTED` |
| a container, used as `useContainer` | `NEO_MISSING_PROVIDER` for a class that needs its token |
| an object of tokens, such as `TOKENS` | no manifest: the build fails and names `TOKENS` |

An exported partial or container with an inline `useInterface<T>()` stops the package build: `tokens held inside an exported object are not supported: <name>`. With a token const, the package builds and the application gets the refusal above.

Instead, export the interfaces, their `useInterface` consts and the classes, and register them in the application. In a workspace, `exports` can point to the TypeScript source.

## What a token is in a workspace

A token is identified by its declaring file. Under `node_modules/<package>`, its origin is `pkg/<package>/<path in the package>`. Elsewhere, it is project source.

| The consumer reads the token through | Same key as the producer |
|---|---|
| the installed package, by its name or its declaration path | yes |
| a barrel package that re-exports the type | yes |
| the producer's own project | yes |
| a `workspace:*` link to a package whose `exports` point to its TypeScript source | yes, no manifest needed |
| a `workspace:*` link to the declarations of a producer with a manifest | no: `NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link <package> <name>` |
| the same link, with `preserveSymlinks: true` in `compilerOptions` | yes |

For the first link row, do not mark the package as external.

A relative import or a tsconfig `paths` entry to such declarations is refused too: install from the archive. The plugin session keeps linked declarations on their `node_modules` path.

Linked declarations of a package that depends on `@djodjonx/neosyringe` and has no manifest are refused: [`manifest-absent`](/api/errors#neo-token-boundary-unsupported).

## Contract versions

Two copies of a package share a key with the same contract version; another is `NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version`. Without a manifest, two package versions are refused: install one, or declare a project interface.

## Editing a workspace package

A plugin session rereads the files the container reaches before reusing its Program: editing another package's source changes its output, with no watcher event.

## TypeScript project references

The plugin analyses one project. A root `tsconfig.json` that only references others fails the build: set the `project` option, or one plugin per project. A root that also lists files gets a warning: [error reference](/api/errors#neo-project-references-unsupported).
