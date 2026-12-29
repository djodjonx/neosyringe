# Monorepos

The build, the CLI and the editor read an installed producer's token the same way. See also [Going to production](/recipes/production).

## Publish a token package

Compile the package with the transformer, not with plain `tsc`. Then write its tokens manifest and name it in `neosyringe.tokensManifest`:

<<< @/../examples/setup/shared-tokens/package.json

<<< @/../examples/setup/shared-tokens/tsconfig.json

<<< @/../examples/setup/shared-tokens/src/index.ts

Install it as in [TypeScript setup](/guide/setup/tsc), with its `prepare.mjs`. On TypeScript 7.1, `build:ts7` runs `neosyringe-check build`, then writes the manifest. In the package folder, `tokens`:

```bash
npm run prepare
npm run build      # TypeScript 5.9 and 6
npm run build:ts7  # TypeScript 7.1
npm pack
```

In the application folder, beside `tokens`:

```bash
npm install ../tokens/acme-tokens-1.0.0.tgz
```

Set the application up with [TypeScript](/guide/setup/tsc), [esbuild](/guide/setup/esbuild) or [Vite](/guide/setup/vite). Register with `useInterface<Logger>()` and resolve with the imported const. The imported const also works as the `token` of a registration.

`src/main.ts`:

<<< @/../examples/setup/shared-tokens/app/main.ts

Build it as that page says. `npm start` prints `[LOG] shared token`.

## What a built package cannot share

| The package exports | The application gets |
|---|---|
| a partial, listed in `extends` | `NEO_CONFIG_UNSUPPORTED` |
| a container, used as `useContainer` | `NEO_MISSING_PROVIDER` for a class that needs its token |
| an object of tokens, such as `TOKENS` | no manifest: the build fails and names `TOKENS` |

Instead, export the interfaces, one `useInterface` const per token and the classes, and register them in the application. Inside a workspace, you can point `exports` to the TypeScript source.

## What a token is in a workspace

The identity of an interface token comes from the file that declares it. A file under `node_modules/<package>` is read as that package, with the origin `pkg/<package>/<path in the package>`. Any other file is source of the project.

| The consumer reads the token through | Same key as the producer |
|---|---|
| the installed package, by its name or its declaration path | yes |
| a barrel package that re-exports the type | yes |
| the producer's own project | yes |
| a `workspace:*` link to a package whose `exports` point to its TypeScript source | yes, no manifest needed |
| a `workspace:*` link to the declarations of a producer with a manifest | no: `NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link <package> <name>` |
| the same link, with `preserveSymlinks: true` in `compilerOptions` | yes |

In the first link row, the bundler must compile the source: do not mark the package as external.

For the declarations of a producer with a manifest, a relative import or a tsconfig `paths` entry is refused too. Install the producer from its archive. `preserveSymlinks` covers a link only. The plugin session keeps linked declarations on their `node_modules` path.

Linked declarations of a package that depends on `@djodjonx/neosyringe` and has no manifest are refused: [`manifest-absent`](/api/errors#neo-token-boundary-unsupported).

## Contract versions

Two copies of a package share a key when they carry the same contract version. Another version for the same token is `NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version`. Without a manifest, a second copy of another package `version` is refused: install one version, or declare the interface in the project.

## Editing a workspace package

One plugin session rereads the files the container reaches before it reuses its Program. Editing a source file of another package changes the session's output, with no watcher event.

## TypeScript project references

The plugin analyses one project. A root `tsconfig.json` that only references others fails the build: set the `project` option, or give each project its own plugin. A root that also lists files gets a warning: [error reference](/api/errors#neo-project-references-unsupported).
