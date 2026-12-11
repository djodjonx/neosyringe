# Monorepos and Workspace Packages

For a short decision table, start with [Production support boundaries](./production-support).

This page says which workspace layouts the build, the CLI and the editor plugin read the same way, and which ones they refuse or warn about. Each claim was checked on a workspace built outside the repository from the packed archives, with a producer, a barrel package and two consumers.

## What a token is in a workspace

The identity of an interface token comes from the file that declares it. A declaration under `node_modules/<package>` is read as that package: its origin is `pkg/<package>/<path in the package>`. Any other file is read as source of the project, with an origin relative to the project root.

| Where the consumer reads the token | Same key as the producer's manifest | Why |
|---|---|---|
| A copy of the package installed from its archive, by its package name | yes | the file is under `node_modules`, and the key comes from the tokens manifest |
| The same copy, reached by its declaration path or the token constant of its entry | yes | same file, same manifest |
| A barrel package that re-exports the type, read through its workspace link | yes | the type still resolves to the installed copy |
| The producer's own project | yes | the manifest is written from this project |
| The producer package read through a `workspace:*` link | no: an error | TypeScript resolves the link to the producer's folder, which is not under `node_modules`. A host that follows the link (the CLI, the editor, a plain `ts.Program`) used to read that file as source of the consumer's project, with a key that depends on that file and that root and no message. It now refuses it: `NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link <package> <name>`. The same error is raised, by any host that runs the resolver (the plugin too), when the consumer reaches the producer's declarations by a relative import or a tsconfig `paths` entry: no link is involved there, the file is read as source outside `node_modules` all the same |
| The same link, with `"preserveSymlinks": true` in the consumer's `compilerOptions` | yes | the compiler keeps the path under `node_modules`, so the file is read as the installed package |

The error is raised for a declaration file (`.d.ts`, `.d.mts`, `.d.cts`) that is outside `node_modules`, whose nearest `package.json` that names a package (a `dist/esm/package.json` of `{"type":"module"}` is not one) is not the one of the project being analysed, and carries `neosyringe.tokensManifest`. The project being analysed is the folder of the tsconfig that is checked, also for `neosyringe-check -p packages/tokens/tsconfig.json` run from the monorepo root. Its message names the package and the fixes: the archive install, which covers a link, a relative import and a `paths` entry, and `preserveSymlinks`, which covers a link only. A linked package that publishes no manifest is still read as local source with no error, and so are the project's own declarations. The plugin session is not concerned: it deletes `host.realpath`, so a linked package keeps its `node_modules` path there. This is an error where there was silence: a build run by the CLI or the editor on a workspace that links its producers, or a build that reads a sibling producer's declarations by a relative import or a `paths` entry, now fails until the producer is installed from its archive (or, for a link, `preserveSymlinks` is set).

## Contract versions

A producer publishes a tokens manifest and names a contract version: `neosyringe-check --allow-empty --tokens-manifest <file> --contract-version <v>`. A token producer has no container, so the check exits 1 without `--allow-empty`. Two copies of the package in one program share a key when they carry the same contract version. Another contract version for the same token is refused with `NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version`. A token that the manifest does not list, an unknown `schemaVersion` and a package with no manifest each give their own reason.

A package with no tokens manifest is still one origin, `pkg/<name>/<path in the package>`. Two installed copies of the same version share that id. A copy whose `package.json` has no `version` is accepted. A second copy whose `package.json` `version` differs is refused when that type is described: `NEO_TOKEN_BOUNDARY_UNSUPPORTED: package-version <package> <type> <first> <> <second>`. The copy is remembered on the resolver instance. A second version that the program does not use is not reported. The remedy is one installed version, or an interface declared in the project.

## Editing a workspace package

One plugin session keeps its Program between two transforms. Before it hands the Program out, it reads again the disk text of the files the container reaches, and an edited file invalidates the analysis. So editing a source file of another workspace package that the container imports changes the output of the same session without a watcher event, and the output equals the output of a new plugin instance. The test warms one plugin instance, edits the file, sends no watcher event and transforms again with that instance. It proves this probe. It does not prove the watcher path alone, because the probe also catches what a watcher event announces.

## TypeScript project references

The incremental session analyses the root project only. The tsconfig search, and a relative `project`, start at the bundler root: Vite `root`, webpack `context`, Rspack `context`, esbuild `absWorkingDir`. Rollup keeps the working directory.

A root `tsconfig.json` that lists no files and references other projects fails the build. The message names those projects, relative to the bundler root. When one of them lists the file, it names the `project` option to set. When none does, it says `None of them lists`.

A root that lists its own files and also references gets one warning per plugin instance, and the root is still analysed. The warning starts with a stable code, `NEO_PROJECT_REFERENCES_UNSUPPORTED`. It is not a member of the analyzer's `DiagnosticCode`: it is a notice of the plugin, so it has no fix hint in the CLI report. The text is:

```text
NEO_PROJECT_REFERENCES_UNSUPPORTED: tsconfig "references" are not followed by the NeoSyringe plugin; only the root project is analysed. List the files of the referenced projects in the "include" of this tsconfig, or give each project its own plugin with the "project" option.
```

Put the container files in the project that the plugin is given with `project`, or give each project its own plugin. The warning carries `NEO_PROJECT_REFERENCES_UNSUPPORTED`, once per plugin instance. Windows is not covered: no job of the CI runs on it.

## Editors

tsserver loads the plugin once and calls it once for each TypeScript project it opens. Each call keeps the root of its own project and the analysis of a file runs under that root. Two projects open in one editor report their own diagnostics, and an edit in one does not change the other.
