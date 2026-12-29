# CLI reference

Every flag of `neosyringe-check`, its output, its exit codes and its JSON report. To run it, see [CLI](/tools/cli).

## Options

```text
neosyringe-check [options]

Options:
  -p, --project <path>          tsconfig.json or deno.json to analyze, or a folder (default: ./tsconfig.json)
  --json                        machine-readable output, schemaVersion 1
  --allow-empty                 exit 0 when the project holds no container
  --graph [path]                write the HTML dependency graph
  --mermaid                     print the Mermaid diagrams on stdout, as Markdown (validation still runs)
  --tokens-manifest <path>      write the tokens manifest (needs --contract-version)
  --contract-version <version>  explicit token contract version (needs --tokens-manifest)
  --explain <token>             tell why a token is kept (simple name or full token id)
  --container <name|key>        narrow --explain to one container (containerKey first, then name)
  --retention-report [path]     write the versioned retention report to path, or print it to stdout
  --help                        print this text
```

This is the `Options` section that `neosyringe-check --help` prints.

### Project

| Flag | Value | Default | Meaning |
|------|-------|---------|---------|
| `-p, --project <path>` | path | `./tsconfig.json` | The configuration to analyze: a tsconfig, a `deno.json`, a `deno.jsonc` or a folder. A folder is read, as `tsc -p` does, as its `tsconfig.json`, else its `deno.json`, else its `deno.jsonc`. Without the flag, a `deno.json` or `deno.jsonc` is read when no `tsconfig.json` is found. |
| `--allow-empty` | switch | off | Exit 0 when the project holds no container. A token producer has none. |
| `--help` | switch | off | Print the usage text. |

### Reports

| Flag | Value | Default | Meaning |
|------|-------|---------|---------|
| `--json` | switch | off | Print one JSON object on stdout instead of the text report. See [JSON schema](#json-schema). |
| `--graph [path]` | path, optional | off | Write the HTML graph. With no path, the file is `neosyringe-graph.html`. See [Graph viewer](/tools/graph). |
| `--mermaid` | switch | off | Print the Mermaid diagrams on stdout, as Markdown. Validation still runs. It cannot be combined with `--json`: exit 2. See [Graph viewer](/tools/graph). |

### Token manifest

| Flag | Value | Default | Meaning |
|------|-------|---------|---------|
| `--tokens-manifest <path>` | path | off | Write the tokens manifest. It needs `--contract-version`. |
| `--contract-version <version>` | string | unset | The explicit token contract version. It needs `--tokens-manifest`. |

Both are explained in [Monorepos](/guide/monorepos).

### Retention

| Flag | Value | Default | Meaning |
|------|-------|---------|---------|
| `--explain <token>` | simple name or full token id | unset | Tell why a token is kept. It exits 0 when the token is found and 1 when it is absent. It is exclusive: with `--retention-report`, `--graph` or `--mermaid` it is a usage error (exit 2). |
| `--container <name\|key>` | `containerKey` or name | unset | Narrow `--explain` to one container, by `containerKey` first, then by name. Without a matching container, `--explain` exits 1 and its result carries `containerFound: false`. Without `--explain`, it is a usage error (exit 2). |
| `--retention-report [path]` | path, optional | off | Write the versioned retention report to the path, and still validate. With no path, print only the report on stdout (the banner and the errors go to stderr). It cannot be combined with `--json` or `--mermaid`. The report gives causes and paths only: no size attribution. |

Read the result in [Profiles and closed mode](/guide/profiles#see-why-something-was-kept).

### Usage errors

A flag without its value, an unknown argument, a positional argument and a `--name=value` form are usage errors (exit 2).

`--tokens-manifest` without `--contract-version`, or the reverse, is a usage error too (exit 2), except with `--explain`, which ignores both.

## Output

### Success

```text
Analyzing project: /path/to/tsconfig.json
🔍 Validating all dependency containers...
Analysed 1 file(s), 1 container(s).
✅ Validation passed! No errors found.
```

### Errors found

```text
Analyzing project: /path/to/tsconfig.json
🔍 Validating all dependency containers...
Analysed 1 file(s), 1 container(s).

❌ Validation failed — 1 error(s) found:

container.ts:4:70 error NEO_MISSING_PROVIDER
Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends
Dependency chain: UserService -> ILogger
Fix: Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial.
```

Each error is one block, with a blank line between blocks:

1. `<file>:<line>:<column> <severity> <code>`: the position of the registration in your source, and the stable `NEO_*` code (the error type when an error has no code yet). See the [Error codes](/api/errors) for what each code means.
2. The message.
3. `Dependency chain: A -> B`, when the analyzer recorded one. A missing provider lists the consumer then the missing token. A cycle lists the whole cycle.
4. `Fix: <hint>`, one targeted fix, when the error has a code.

::: warning The text format changed
The text used to be one line per error, `<file>:<line>:<column>  [<type>]  <message>`. A script that read that line must read the new first line (`<file>:<line>:<column> <severity> <code>`), or better, use `--json`. The JSON schema did not change: see [JSON schema](#json-schema).
:::

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | Validation passed. For `doctor`: no check is an `error` (`warning` and `unknown` are printed and do not fail) |
| 1 | Validation failed, or a fatal error before validation: a tsconfig that includes no file (a references-only root names `NEO_PROJECT_REFERENCES_UNSUPPORTED` and `-p`), a listed file that cannot be read, or no container unless `--allow-empty`. For `doctor`: a check is an `error` |
| 2 | A usage error: an unknown argument, a flag misused, or an argument `doctor` or `build` does not take |

## JSON schema

`--json` prints a single JSON object to stdout instead of the human-readable format, and suppresses the `Analyzing project...` / `🔍 Validating...` / `Analysed ...` lines:

```json
{
  "schemaVersion": 1,
  "ok": false,
  "errorCount": 1,
  "errors": [
    {
      "code": "NEO_MISSING_PROVIDER",
      "severity": "error",
      "file": "container.ts",
      "line": 4,
      "column": 70,
      "type": "missing",
      "message": "Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends",
      "containerId": "Container_4c42150d",
      "containerName": "App",
      "containerFile": "container.ts",
      "token": "ILogger",
      "chain": ["UserService", "ILogger"],
      "hint": "Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial."
    }
  ],
  "filesAnalyzed": 1,
  "containerCount": 1
}
```

`containerName` is there only when the container has a name. `code`, `chain` and `hint` are fields: read them, do not parse the message. `hint` is the sentence the text report prints after `Fix:`. It is absent when the error has no code. `hint` was added without removing or renaming a field, so `schemaVersion` stays `1`. The language service plugin reports the same code at the same position, and puts the chain and the fix in the related information of the diagnostic.

On success: `{"schemaVersion":1,"ok":true,"errorCount":0,"errors":[],"filesAnalyzed":1,"containerCount":1}`. `filesAnalyzed` is the number of root files and `containerCount` the number of containers. Adding them does not change `schemaVersion`. A fatal error before a tsconfig is read (e.g. no `tsconfig.json` found) instead produces `{"schemaVersion":1,"ok":false,"errorCount":0,"errors":[],"fatal":"<message>"}`. A fatal error after the tsconfig is read adds `filesAnalyzed` and, when the container count is known, `containerCount`.

## `neosyringe-check build`

```bash
neosyringe-check build [-p, --project <path>]
```

`build` compiles a project that builds with `tsc` alone, on TypeScript 7.1.2, where the ts-patch transformer does not exist. It validates the containers as `neosyringe-check` does, generates them in the JavaScript it writes under the `outDir` of the tsconfig, and composes the source maps with the generation: a stack trace names the original line. It never changes a file of your sources. Set `rootDir` in the tsconfig: TypeScript 7 does not infer it.

- A container error prints the report of `neosyringe-check` and writes no file. The exit code is 1.
- A type error follows `noEmitOnError`, as `tsc` does: with it set to `true` no file is written, with it unset or `false` the files are written. The exit code is 1 in both cases.
- `.d.ts` and `.d.ts.map` files stay as the compiler emits them.
- On TypeScript 5.9 and 6.0 `build` exits 1 with `NEO_TYPESCRIPT_UNSUPPORTED` and names ts-patch, which stays the path there. See [Use TypeScript alone](/guide/setup/tsc).
- It takes `--project` and `--help` only. Watch mode and project references are not supported.

## `neosyringe-check doctor`

```bash
neosyringe-check doctor [--json] [--probe-build] [-p, --project <path>]
```

`doctor` reads the environment and never your application: it resolves no service, writes no file, and prints no config value, secret, factory source or environment value, only check ids, versions, file names and its own sentences. It runs six checks:

| Check | What it reads | `error` when |
|-------|---------------|--------------|
| `typescript` | the nearest `node_modules/typescript`, compared with the `typescript` peer range of the resolved `@djodjonx/neosyringe-plugin` and of the CLI. In a `deno.json` project with no `node_modules`: the version in `deno.lock` | it is absent or outside that range (on Deno, TypeScript 7 is outside) |
| `binding` | the version of the `typescript` installed beside the CLI, which is not always the one of the project, and the compiler binding `neosyringe-check` reads it with | that version is in the range and the runtime refuses it: TypeScript 7.1 on Bun or Deno (`unknown` when the version is outside the range) |
| `neosyringe-packages` | the version of each NeoSyringe package found, and each `@djodjonx/*` dependency it declares, looked up from the real path of the package that declares it. In a `deno.json` project with no `node_modules`: the packages the project asks for and their versions in `deno.lock` | a found dependency is outside the declared range, or a `deno.json` project asks for no NeoSyringe package |
| `package-exports` | every `exports`, `main`, `module`, `types` and `bin` target of those packages | a target is not on disk (`unknown` when the packages name none: nothing was checked) |
| `tsconfig` | the configuration used (`--project`, else the nearest `tsconfig.json`, else the nearest `deno.json`) | it is missing, has errors, or includes no file |
| `integration` | the text of `vite`, `rollup`, `webpack`, `rspack` or `nuxt` config files in the working directory | never |

An example (the versions and counts are illustrative):

```text
NeoSyringe doctor
ok       typescript: typescript 5.9.3 (node_modules/typescript) satisfies ~5.9.3 || ~6.0.3 || ~7.1.2 by @djodjonx/neosyringe-plugin, ~5.9.3 || ~6.0.3 || ~7.1.2 by @djodjonx/neosyringe-cli.
ok       binding: the compiler binding in use is typescript-classic.
ok       neosyringe-packages: @djodjonx/neosyringe@0.5.0, @djodjonx/neosyringe-plugin@0.8.0, @djodjonx/neosyringe-cli@0.6.0. Read from the real path of each package: @djodjonx/neosyringe-plugin needs @djodjonx/neosyringe-core 4.1.0, resolved 4.1.0 (node_modules/.pnpm/...); @djodjonx/neosyringe-plugin needs @djodjonx/neosyringe-ui 0.4.0, resolved 0.4.0 (node_modules/.pnpm/...); @djodjonx/neosyringe-cli needs @djodjonx/neosyringe-ui 0.4.0, resolved 0.4.0 (node_modules/.pnpm/...); @djodjonx/neosyringe-cli needs @djodjonx/neosyringe-plugin 0.8.0, resolved 0.8.0 (node_modules/.pnpm/...); @djodjonx/neosyringe-cli needs @djodjonx/neosyringe-core 4.1.0, resolved 4.1.0 (node_modules/.pnpm/...).
ok       package-exports: all 22 export targets of 3 package(s) are on disk.
ok       tsconfig: tsconfig.json is read (14 file(s) included).
unknown  integration: vite.config.ts does not show a literal neoSyringePlugin.<bundler>() call (...): whether the plugin is declared is not proven.
  Fix: Write the call literally in the plugins of the config, or check a build.

Result: 0 error, 0 warning, 1 unknown. Exit code 0. Unknown means doctor could not prove it: it is not a success.
```

- `ok`, `warning`, `ERROR` and `unknown` are printed as they are. A check `doctor` cannot prove is `unknown`: it never becomes `ok` by default.
- `neosyringe-packages` looks a dependency up the way Node does: from the real path of the package that declares it, so a package symlinked into a store (pnpm) is read next to the store and not from your project folder. A declared dependency that cannot be found from there is `unknown`, not `ok`. A range or a version that doctor cannot compare is `unknown` too: a partial range with `~`, `<=` or `>` (`~5`), a hyphen range, `workspace:*`, and any pre-release version.
- `integration` reads the config file as text and does not run it. `ok` means **declared in `<file>`**: a literal `neoSyringePlugin.<bundler>(` call is there. It does not prove that the plugin runs in a build. A config that builds its plugin list dynamically, or only names the package, is `unknown`. A known config file that never mentions the plugin is a `warning`. No known config file is `unknown` (an esbuild script and a ts-patch setup are not inspected).
- `--json` prints `{ "schemaVersion": 1, "ok", "exitCode", "checks": [{ "id", "status", "message", "remedy"? }] }`. `ok` is true when no check is an error.
- `--probe-build` is opt-in and adds a seventh check, `plugin-marker-build`. It resolves `@djodjonx/neosyringe-plugin`, `@djodjonx/neosyringe` and `esbuild` from the working directory, writes a generated marker (one class, one container) to a new directory of the OS temporary folder, builds it with that plugin and that esbuild, and checks that the plugin turned `defineBuilderConfig` into a container. The folder is removed whatever happens. `ok` means the installed plugin transforms with the installed esbuild: it does not prove the wiring of your config file, which stays the `integration` check above, read as text. `error`: the plugin did not transform the marker, or the build failed (the first line of its message is printed). `unknown`: no esbuild, or no plugin or runtime package, is found from the working directory (vite, rollup, webpack and rspack are not probed). The probe runs the code of those two installed packages and nothing of your application or of your config file.
- A flag other than `--json`, `--probe-build`, `--project` and `--help` is a usage error (exit 2).

## `neosyringe-tsc-guard`

A command of `@djodjonx/neosyringe-plugin`. It checks the version of the `typescript` that Node resolves for the plugin against the supported range, then that ts-patch patched it: `lib/_tsc.js`, which `tsc` loads, and `lib/typescript.js`, which `nest build` loads. ts-patch need not be installed for the answer. It takes no flag, and reads no tsconfig and no source. Put it before `tsc` in the build script: on TypeScript 7, `tsc` loads no ts-patch transformer, so this check is what stops the build. On 5.9 and 6.0, `neosyringe-tsc-guard` also stops a compiler that is not patched, which would exit 0 and emit a program that throws at start.

```json
{ "scripts": { "build": "neosyringe-tsc-guard && tsc" } }
```

| Installed TypeScript | Exit | On stderr |
|----------------------|------|-----------|
| a release of 5.9 or 6.0 in the supported range, patched by ts-patch, such as `5.9.3` or `6.0.3` | 0 | Nothing |
| a pre-release below TypeScript 7, patched by ts-patch, such as `6.1.0-beta` | 0 | A warning on stderr: the version cannot be compared with the range |
| one of the two rows above, not patched by ts-patch | 1 | The version found, the ts-patch major to install (`ts-patch@3` for TypeScript 5.9, `ts-patch@4` otherwise) and the command that patches: `npx ts-patch install`. A pre-release keeps its warning first |
| `7.1.2` and later 7.1 patches | 1 | `NEO_TYPESCRIPT_UNSUPPORTED`, which names the bundler plugin and `neosyringe-check build` |
| any other version outside the range, a pre-release of TypeScript 7 or later included, such as `6.1.0`, `7.0.2`, `7.1.0-beta` or `7.2.0-dev.20261217.1` | 1 | `NEO_TYPESCRIPT_UNSUPPORTED`, with the supported range and the command that installs it |
