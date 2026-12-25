# Monorepos

The build, the CLI and the editor read a token the same way when its producer is installed as a package. A producer publishes a tokens manifest and names a contract version:

```bash
neosyringe-check --allow-empty --tokens-manifest tokens.json --contract-version 1
```

A token producer has no container, so the check exits 1 without `--allow-empty`. For a short table of layouts, see [Going to production](/recipes/production).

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

The first link row is the usual layout of an application and its private packages: the build, the CLI and the editor follow the link and read one source, with one key. The bundler must compile that source, so do not mark the package as external.

For the declarations of a producer with a manifest, a relative import or a tsconfig `paths` entry is refused with the same code. Install the producer from its archive, which covers a link, a relative import and a `paths` entry. `preserveSymlinks` covers a link only. The plugin session is not concerned: linked declarations keep their `node_modules` path there.

A linked package that ships built declarations, depends on `@djodjonx/neosyringe` and has no manifest is refused by the build, the CLI and the editor: `NEO_TOKEN_BOUNDARY_UNSUPPORTED: manifest-absent <package> <name>`. Point its `exports` to the TypeScript source, publish a manifest for its interface tokens, or declare the token in the application. A manifest lists no class, so for a class the application declares its own:

```ts
class AppDatabase extends Database {}
interface AppLogger extends Logger {}
```

Use `AppDatabase` and `useInterface<AppLogger>()` as the tokens, and the same names as the parameter types.

## Contract versions

Two copies of a package share a key when they carry the same contract version. Another version for the same token is `NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version`. A package with no manifest is still one origin, and a second copy of another `version` is refused when the type is described. The remedy is one installed version, or an interface declared in the project.

## Editing a workspace package

One plugin session rereads the files the container reaches before it reuses its Program. Editing a source file of another package changes the output of the same session, with no watcher event.

## TypeScript project references

The plugin analyses the root project only. A root `tsconfig.json` that lists no files and references other projects fails the build, and the message names the `project` option to set. A root that lists its own files and also references is analysed, with one `NEO_PROJECT_REFERENCES_UNSUPPORTED` warning per plugin instance. Put the container files in the project you give to `project`, or give each project its own plugin. See [Error reference](/api/errors).

## Editors

The editor loads the plugin once for each TypeScript project it opens. Each project keeps its own root and its own diagnostics.
