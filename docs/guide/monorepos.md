# Monorepos and Workspace Packages

This page says which workspace layouts the build, the CLI and the editor plugin read the same way, and which ones they refuse or warn about. Each claim names the file that holds it. The proof is `tests/ci/workspace-consumer.test.ts`: a workspace built outside the repository from the packed archives, with a producer, a barrel package and two consumers.

## What a token is in a workspace

The identity of an interface token comes from the file that declares it. A declaration under `node_modules/<package>` is read as that package: its origin is `pkg/<package>/<path in the package>` (`packages/core/src/analyzer/shared/tokenDescriptor.ts:101`). Any other file is read as source of the project, with an origin relative to the project root (`packages/core/src/analyzer/shared/tokenDescriptor.ts:122`).

| Where the consumer reads the token | Same key as the producer's manifest | Why |
|---|---|---|
| A copy of the package installed from its archive, by its package name | yes | the file is under `node_modules`, and the key comes from the tokens manifest |
| The same copy, reached by its declaration path or the token constant of its entry | yes | same file, same manifest |
| A barrel package that re-exports the type, read through its workspace link | yes | the type still resolves to the installed copy |
| The producer's own project | yes | the manifest is written from this project |
| The producer package read through a `workspace:*` link | no: an error | TypeScript resolves the link to the producer's folder, which is not under `node_modules`. A host that follows the link (the CLI, the editor, a plain `ts.Program`) used to read that file as source of the consumer's project, with a key that depends on that file and that root and no message. It now refuses it: `NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link <package> <name>` |
| The same link, with `"preserveSymlinks": true` in the consumer's `compilerOptions` | yes | the compiler keeps the path under `node_modules`, so the file is read as the installed package |

The error is raised for a declaration file (`.d.ts`, `.d.mts`, `.d.cts`) that is outside `node_modules`, whose nearest `package.json` is not the one of the project being analysed, and carries `neosyringe.tokensManifest` (`packages/core/src/analyzer/shared/tokensManifest.ts:202-215`, called at `packages/core/src/analyzer/shared/tokensManifest.ts:410` and `:442`). Its message names the package and the two fixes, `preserveSymlinks` and the archive install (`packages/core/src/analyzer/shared/tokensManifest.ts:63-64`). A linked package that publishes no manifest is still read as local source with no error, and so are the project's own declarations. `packages/core/tests/shared/workspaceLink.test.ts` pins the four cases (`T10-W1`: the error, `T10-W2`: the same link with `preserveSymlinks` keeps the manifest key, `T10-W3`: no manifest, `T10-W4`: the project's own declarations), and `tests/ci/workspace-consumer.test.ts::the pnpm link of a producer without preserveSymlinks gives the workspace-link diagnostic, with it the manifest key` runs it on a real pnpm workspace built from the archives. The plugin session is not concerned: it deletes `host.realpath`, so a linked package keeps its `node_modules` path there (`packages/unplugin/src/projectSession.ts:306`). This is an error where there was silence: a build run by the CLI or the editor on a workspace that links its producers now fails until one of the two fixes is applied.

## Contract versions

A producer publishes a tokens manifest and names a contract version: `neosyringe-check --tokens-manifest <file> --contract-version <v>` (`packages/core/src/analyzer/shared/tokensManifest.ts:55`). Two copies of the package in one program share a key when they carry the same contract version. Another contract version for the same token is refused with `NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version` (`packages/core/src/analyzer/shared/TokenResolverService.ts:445`). A token that the manifest does not list, an unknown `schemaVersion` and a package with no manifest each give their own reason (`packages/core/src/analyzer/shared/tokensManifest.ts:42-46`). `tests/ci/workspace-consumer.test.ts::compatible contract versions share a key, an incompatible one gives NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version` and `tests/ci/workspace-consumer.test.ts::an unlisted token and an unknown schemaVersion give the explicit boundary reason` run them.

## Editing a workspace package

One plugin session keeps its Program between two transforms. Before it hands the Program out, it reads again the disk text of the files the container reaches, and an edited file invalidates the analysis (`packages/unplugin/src/projectSession.ts:245`, called at `packages/unplugin/src/session.ts:907`). So editing a source file of another workspace package that the container imports changes the output of the same session without a watcher event, and the output equals the output of a new plugin instance. The test warms one plugin instance, edits the file, sends no watcher event and transforms again with that instance (`tests/ci/workspace-consumer.test.ts::editing a linked workspace source invalidates the consumer in one warmed session, through the freshness probe (no watcher event)`). It proves this probe. It does not prove the watcher path alone, because the probe also catches what a watcher event announces.

## TypeScript project references

The incremental session analyses the root project only. A root `tsconfig.json` that lists `references` gets one warning per plugin instance, and the root is still analysed (`packages/unplugin/src/session.ts:504-506`, `packages/unplugin/src/session.ts:1091-1094`). The warning starts with a stable code, `NEO_PROJECT_REFERENCES_UNSUPPORTED`. It is not a member of the analyzer's `DiagnosticCode` (`packages/core/src/analyzer/types.ts:685`): it is a notice of the plugin, so it has no fix hint in the CLI report. The text is:

```text
NEO_PROJECT_REFERENCES_UNSUPPORTED: tsconfig "references" are not followed by the NeoSyringe plugin; only the root project is analysed. List the files of the referenced projects in the "include" of this tsconfig, or give each project its own plugin with the "project" option.
```

Put the container files in the project that the plugin is given with `project`, or give each project its own plugin. `packages/unplugin/tests/t04-references.test.ts::T04-F1 the references warning carries NEO_PROJECT_REFERENCES_UNSUPPORTED once per instance` pins the code and the once. `tests/ci/workspace-consumer.test.ts::a root tsconfig with references yields the references warning once and still analyses the root` runs it on a real workspace. Windows is not qualified: no job of the CI runs on it (`docs/release/compatibility.md`).

## Editors

tsserver loads the plugin once and calls it once for each TypeScript project it opens. Each call keeps the root of its own project (`packages/lsp/src/index.ts:24`) and the analysis of a file runs under that root (`packages/lsp/src/index.ts:52`). Two projects open in one editor report their own diagnostics, and an edit in one does not change the other (`packages/lsp/tests/t07-multi-project.test.ts::T07-6 editing project A does not stale project B`).
