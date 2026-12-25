# 0001 — Layers of `packages/core/src`

Status: accepted. Rule file: `architecture/map.json`. Stored exceptions and counters: `architecture/baseline.json`.
Check: `node scripts/ci/architecture.mjs` (CI step "Test CI contracts", `tests/ci/architecture.test.ts`).

## Decision

Core is cut into layers, lowest first. A layer may import itself and the layers listed in its row, nothing else.

| Layer | Folder | May import |
|---|---|---|
| `model` | `packages/core/src/model`, `packages/core/src/typescriptSupport.ts` | nothing in core |
| `compiler` | `packages/core/src/compiler` | `model` |
| `generator` | `packages/core/src/generator` | `model` |
| `analyzer` | `packages/core/src/analyzer` | `model`, `compiler` |
| `app` | `packages/core/src/app` | `model`, `compiler`, `analyzer`, `generator` |
| `bindings` | `packages/core/src/bindings`, `packages/core/src/TSContext.ts`, `packages/core/src/resolveProjectConfig.ts`, `packages/core/src/analyzer/index.ts` | `model`, `compiler`, `app`, `analyzer` |

- `bindings` holds every step from a host program, checker or node to the port types. The analyzer takes those types
  from its caller: it never asks `TSContext.ts` for them, and nothing is registered for it to read.
  `analyzer/index.ts`, the public entry, is in `bindings`: it exports the classic step under the public name.
- The analyzer reads the compiler only through the port. What needs the program behind a view is an operation of the view
  (`resolutionOf`) or data the binding passes (`EmitFolders`): no analyzer file opens a view with `programOf`.
- `typescript` may be imported only under `packages/core/src/bindings`, in `packages/unplugin/src/transformer.ts`,
  in `packages/unplugin/src/bin/neosyringe-tsc-guard.ts` and in `packages/lsp/src` (TypeScript loads those hosts itself).
- Host packages (`cli`, `lsp`, `neosyringe`, `ui`, `unplugin`, `vscode-extension`) import core only through its public
  entries, listed below, by name. Anything else is a `host -> core internals` violation.
- No package enters another by path. A relative specifier that leaves its package for another folder of `packages/` is a
  `package -> package by path` violation, for every package, core included: a package is imported by its name. It is read
  on the path, so a target that is not scanned (`dist`, `.js`) counts too. An import that is already
  `host -> core internals` keeps that rule only.
- A production file of `packages/core/src` that is in no layer fails the check (`unlayeredFiles`). A layer is a folder
  or a single file, the longest prefix decides. An import from or into an unlayered core file is a violation too, on top
  of `unlayeredFiles`: `<layer> -> unlayered`, `unlayered -> <layer>`, `unlayered -> unlayered`.
- The layer rules and the other measures of the sources do not scan test files (`*.test.ts`), declaration files or files
  outside `packages/*/src`. The tests have their own rule and count, below.

The public entries of core, one per sub-path of `@djodjonx/neosyringe-core` (`hosts.corePublic` of the map):

| Entry | File |
|---|---|
| `analyzer` | `packages/core/src/analyzer/index.ts` |
| `app` | `packages/core/src/app/index.ts` |
| `context` | `packages/core/src/TSContext.ts` |
| `generator` | `packages/core/src/generator/index.ts` |

The check compares this table and the layer table with the map, row by row.

## Tests

A test imports from another package its public entries only, by name.

- The public names are the entries of the table above, the other names that the root `tsconfig.json` maps in `paths`,
  and `@djodjonx/neosyringe-core/testing`.
- `@djodjonx/neosyringe-core/testing` is an entry for tests only: the package exports it, the map does not list it, so
  the table does not either.
- A mock redirect of a public name to the source file of that same name is allowed:
  `vi.mock('<name>', () => import('<its source file>'))`, or `vi.doMock`.
- A path import of another package's `src` is not allowed. The ones that exist are counted (`testImports`) and only go
  down.

A test asserts on source text only when it is the only guard of the fact: no behaviour test and no measure of the ratchet
can hold it. The test says so in a comment. The structural tests of `tests/ci` that are the only guard stay: they are not
to be rewritten.

## How it is measured

Imports: `import`, `import type`, `export ... from`, `import x = require()`, dynamic `import('x')` and import types
`import('x').T` all count, type or value alike. A relative specifier resolves to a scanned file (the path, `.js` read
as `.ts`, `<path>.ts`, `<path>/index.ts`). One edge per imported module, however many statements import it. The path
rule alone needs no scanned target: its `to` is the scanned file, else the normalized path.

Run-time loads feed the typescript rule only, not the layer rules or the cycles: a literal `typescript` or
`typescript/<sub>` given to `require`, to `createRequire(..)` directly, or to a variable initialised with
`createRequire(..)` (the name is matched per file). `createRequire` is also followed under an import alias
(`createRequire as r`) and as a member of a namespace or default import of `module` or `node:module`.

Not seen: any other form of load or read (a later assignment of the loader, a loader passed around or wrapped), a
computed specifier, and reflective reads (`Reflect.get`, element access).

The `analyzer` layer has a second typescript rule. A file of this layer that names a compiler type through another module
is listed too: a re-export (plain, renamed, chained, `export *`, `import type`, a namespace, `import('./x').T`) or an
exported alias that is a compiler type or a union with one as a member. A file that takes only a port type or another
name from such a module is not listed. A bare `export *` names nothing. Outside `analyzer` only the direct rule counts.
A module is followed by a relative specifier only.

Not seen by this rule: an object, function, array or interface type that only holds a compiler type (even in a union), an
intersection or a generic alias of one, a module reached by a package name, and a dynamic `import()`.

`architecture/map.json`: `record` (path of this record), `layers[]` (`name`, `paths`, `imports`, lowest first),
`typescript.allowed` (files or folders), `hosts` (`packages`, `corePackage`, `corePublic`: sub-path -> core file).

Report (`measure(root)`, printed by `--json`, stored sorted in `architecture/baseline.json`):

- `layerViolations`: `{from, to, rule}`, `rule` is `<layer> -> <layer>` (a side in no layer reads `unlayered`),
  `host -> core internals` or `package -> package by path`.
- `typescriptImports`, `unlayeredFiles`: files. The guards on direct imports (`directTypescriptImports(root)`) read the
  direct rule alone.
- `globalCompilerReads`: `TSContext.ts` property reads (the class imported from `TSContext.ts` or from
  `@djodjonx/neosyringe-core/context`, local alias followed), and each destructuring that takes `ts` out of it
  (`const { ts } = TSContext`, `({ ts: compiler } = TSContext)`), one read each. `ambientRootReads`: `projectRoot`,
  `knownProjectRoot`, `runWithProjectRoot` read as a property (a destructuring of them is not counted). Code reads only:
  comments do not count.
- `casts.analyzer`: the type assertions of the files of the `analyzer` layer, `x as T` and `<T>x` whose `T` is not
  `const`. A nested assertion counts once per level. `as const`, `<const>`, `satisfies` and `!` do not count. The other
  layers are not counted: `analyzer/index.ts` is in `bindings`.
- `casts.analyzerHelpers`: one per call, in the `analyzer` layer, of a helper whose type argument names a compiler type.
  A helper is found by its shape, whatever its name: a top-level function that asserts to its own type parameter (`T`,
  `T | undefined`, `readonly T[]`). It is followed through imports, their aliases and re-exports. Not seen: a declared type
  that only holds a compiler type (written inline, the compiler type is named and counts), a type argument left to inference, a type argument that is itself a type parameter or a
  type declared inside a function, a method, and a helper passed around as a value.
- `longFiles`: more than 900 lines, counted as `wc -l` counts, plus a last line with no newline. `{file, lines}`, from the
  same scan as `longFunctions`: all packages, no test and no declaration file.
- `longFunctions`: more than 100 lines, from the first token (JSDoc and trivia out, decorators in) to the end.
  `wideFunctions`: more than 5 parameters (`this` out, rest, destructured and constructor parameter properties count
  as one each). Functions, arrows, methods, constructors and accessors with a body; overload signatures, interface
  methods, function types, abstract methods and `declare function` are not counted. Name: the declared name
  (`constructor`, `get x`, `set x`), else the variable or property it is assigned to, else `<anonymous>:<line>`.
- `importCycles`: strongly connected groups of two or more files, per package, files sorted.
- `compilerSurface`: `area -> owner -> member -> reads`, from the type checker. A read is a property access whose member
  is declared in `typescript.d.ts`. Area: folder under `core/src`, else the package name. Owner: the type or namespace
  that declares the member. The program uses `bundler` resolution, `strict`, no `@types`. Workspace packages resolve to
  their sources (the `paths` of the root `tsconfig.json` when there is one, and the public sub-paths of the map), so a
  built `dist` changes nothing. `--surface` prints one row `area owner member reads` per line.
- `testImports`: `{folder, files}`, sorted by folder: the test files that import another package's source by path. A
  folder is `packages/<name>/tests` or `tests/<name>`. Its `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.mjs` and `.cjs` files
  are read, helpers included; declaration files and the folders `node_modules`, `dist` and `fixtures` are out. A file
  counts once, when one import (the forms above, `import('x').T` included) has a relative specifier that leads into
  `packages/<other>/src`, read on the path; for a file of `tests/<name>`, every package is another one. Another package's
  `tests` or `dist`, `new URL` and `readFileSync` do not count. Not counted either: `vi.mock('<name>', () =>
  import('<path>'))`, or `vi.doMock`, when the factory returns the import directly and `<path>` is the source file of the
  public name `<name>` (the `paths` of the root `tsconfig.json` and the entries of the map). A redirect to another file,
  or a factory that wraps the import, counts. A folder with no counted file is not listed.

## The ratchet

`check(report, baseline)` returns one message per new entry, one per stale entry and one per counter that differs, in
both directions. The count of a test folder is a counter: the message names the folder, one that appears or leaves too. An entry is identified by all its fields: a function or a long file that shrinks or grows is one
stale and one new entry. A file that shrinks to 900 lines or fewer is one stale entry only. `compilerSurface` is stored
for review and printed by `--surface`; `check` does not compare it, a test compares the printed report with the stored
file byte for byte. To record a fix, run `node scripts/ci/architecture.mjs --json > architecture/baseline.json` in the
same pull request: the diff shows only entries that left.
