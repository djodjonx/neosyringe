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
  sub-paths: `@djodjonx/neosyringe-core/analyzer`, `/context`, `/generator`. Anything else is a `host -> core internals`
  violation.
- No package enters another by path. A relative specifier that leaves its package for another folder of `packages/` is a
  `package -> package by path` violation, for every package, core included: a package is imported by its name. It is read
  on the path, so a target that is not scanned (`dist`, `.js`) counts too. An import that is already
  `host -> core internals` keeps that rule only.
- A production file of `packages/core/src` that is in no layer fails the check (`unlayeredFiles`). A layer is a folder
  or a single file, the longest prefix decides. An import from or into an unlayered core file is a violation too, on top
  of `unlayeredFiles`: `<layer> -> unlayered`, `unlayered -> <layer>`, `unlayered -> unlayered`.
- Test files (`*.test.ts`), declaration files and files outside `packages/*/src` are not scanned.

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

`architecture/map.json`: `record` (path of this record), `layers[]` (`name`, `paths`, `imports`, lowest first),
`typescript.allowed` (files or folders), `hosts` (`packages`, `corePackage`, `corePublic`: sub-path -> core file).

Report (`measure(root)`, printed by `--json`, stored sorted in `architecture/baseline.json`):

- `layerViolations`: `{from, to, rule}`, `rule` is `<layer> -> <layer>` (a side in no layer reads `unlayered`),
  `host -> core internals` or `package -> package by path`.
- `typescriptImports`, `unlayeredFiles`: files.
- `globalCompilerReads`: `TSContext.ts` property reads (the class imported from `TSContext.ts` or from
  `@djodjonx/neosyringe-core/context`, local alias followed), and each destructuring that takes `ts` out of it
  (`const { ts } = TSContext`, `({ ts: compiler } = TSContext)`), one read each. `ambientRootReads`: `projectRoot`,
  `knownProjectRoot`, `runWithProjectRoot` read as a property (a destructuring of them is not counted). Code reads only:
  comments do not count.
- `casts.analyzer`: the type assertions of the files of the `analyzer` layer, `x as T` and `<T>x` whose `T` is not
  `const`. A nested assertion counts once per level. `as const`, `<const>`, `satisfies` and `!` do not count. The other
  layers are not counted: `analyzer/index.ts` is in `bindings`.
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

## The ratchet

`check(report, baseline)` returns one message per new entry, one per stale entry and one per counter that differs, in
both directions. An entry is identified by all its fields: a function or a long file that shrinks or grows is one
stale and one new entry. A file that shrinks to 900 lines or fewer is one stale entry only. `compilerSurface` is stored
for review and printed by `--surface`; `check` does not compare it, a test compares the printed report with the stored
file byte for byte. To record a fix, run `node scripts/ci/architecture.mjs --json > architecture/baseline.json` in the
same pull request: the diff shows only entries that left.
