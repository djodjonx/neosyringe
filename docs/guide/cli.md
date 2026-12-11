# CLI Validator

Validate your dependency graph in CI/CD pipelines.

## Installation

Install the CLI package:

::: code-group

```bash [pnpm]
pnpm add -D @djodjonx/neosyringe-cli
```

```bash [npm]
npm install -D @djodjonx/neosyringe-cli
```

```bash [yarn]
yarn add -D @djodjonx/neosyringe-cli
```

:::

## Usage

Run in your project root (where `tsconfig.json` is located):

```bash
npx neosyringe-check
# or
pnpm exec neosyringe-check
```

### Options

```bash
neosyringe-check [options]

Options:
  -p, --project <path>          tsconfig to analyze (default: ./tsconfig.json)
  --json                        machine-readable output, schemaVersion 1
  --allow-empty                 exit 0 when the project holds no container
  --graph [path]                write the HTML dependency graph
  --mermaid                     print the Mermaid diagram on stdout (validation still runs)
  --tokens-manifest <path>      write the tokens manifest (needs --contract-version)
  --contract-version <version>  explicit token contract version
  --explain <token>             tell why a token is kept (simple name or full token id)
  --container <name|key>        narrow --explain to one container (containerKey first, then name)
  --retention-report [path]     write the versioned retention report to path, or print it to stdout
  --help                        print this text
```

This is the `Options` section that `neosyringe-check --help` prints (`packages/cli/src/report.ts:30-41`). Where each flag is explained:

- `--json`, `--graph`, `--mermaid`: the sections below. `--graph` with no path writes `neosyringe-graph.html` (`packages/cli/src/graphExport.ts:6`). `--mermaid` cannot be combined with `--json`: exit 2 (`packages/cli/src/report.ts:150`).
- `--tokens-manifest`, `--contract-version`: [Monorepos](./monorepos.md).
- `--explain`, `--container`, `--retention-report`: [From Open to Closed](./closed-mode.md#see-why-something-was-kept). `--container` narrows `--explain` to one container (`packages/cli/src/report.ts:39`).

## Output

### Success

```
Analyzing project: /path/to/tsconfig.json
🔍 Validating all dependency containers...
✅ Validation passed! No errors found.
```

### Errors found

```
Analyzing project: /path/to/tsconfig.json
🔍 Validating all dependency containers...

❌ Validation failed — 1 error(s) found:

container.ts:4:57 error NEO_MISSING_PROVIDER
Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends
Dependency chain: UserService -> ILogger
Fix: Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial.
```

Each error is one block, with a blank line between blocks:

1. `<file>:<line>:<column> <severity> <code>`: the position of the registration in your source, and the stable `NEO_*` code (the error type when an error has no code yet). See the [Error Reference](/api/errors) for what each code means.
2. The message.
3. `Dependency chain: A -> B`, when the analyzer recorded one. A missing provider lists the consumer then the missing token. A cycle lists the whole cycle.
4. `Fix: <hint>`, one targeted fix, when the error has a code.

::: warning The text format changed
The text used to be one line per error, `<file>:<line>:<column>  [<type>]  <message>`. A script that read that line must read the new first line (`<file>:<line>:<column> <severity> <code>`), or better, use `--json`. The JSON schema did not change: see below.
:::

### `--json` — machine-readable output for CI

```bash
neosyringe-check --json
```

Prints a single JSON object to stdout instead of the human-readable format, and suppresses the `Analyzing project...` / `🔍 Validating...` lines:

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
      "column": 57,
      "type": "missing",
      "message": "Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends",
      "token": "ILogger",
      "chain": ["UserService", "ILogger"],
      "hint": "Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial."
    }
  ]
}
```

`code`, `chain` and `hint` are fields: read them, do not parse the message. `hint` is the sentence the text report prints after `Fix:`. It is absent when the error has no code. `hint` was added without removing or renaming a field, so `schemaVersion` stays `1`. The language service plugin reports the same code at the same position, and puts the chain and the fix in the related information of the diagnostic.

On success: `{"schemaVersion":1,"ok":true,"errorCount":0,"errors":[],"filesAnalyzed":1,"containerCount":1}`. `filesAnalyzed` is the number of root files and `containerCount` the number of containers. Adding them does not change `schemaVersion`. A fatal error before a tsconfig is read (e.g. no `tsconfig.json` found) instead produces `{"schemaVersion":1,"ok":false,"errorCount":0,"errors":[],"fatal":"<message>"}`. A fatal error after the tsconfig is read adds `filesAnalyzed` and, when the container count is known, `containerCount`.

```bash
neosyringe-check --json > neosyringe-report.json || status=$?
jq -r '.fatal // empty, .errors[].message' neosyringe-report.json
exit "${status:-0}"
```

### `--graph` — export graph as HTML

```bash
neosyringe-check --graph                    # writes neosyringe-graph.html
neosyringe-check --graph out/graph.html     # custom output path
```

Generates a standalone HTML file with an interactive Cytoscape diagram of your dependency graph, laid out with dagre. The library is inlined in the file. The page loads no external script. Open it in any browser — no server required.

Nodes are color-coded by type:
- 🟢 **Green** — singleton services
- 🔵 **Blue** — transient services
- 🟠 **Orange** — factory registrations
- ⚫ **Grey** — value registrations

Solid arrows = required dependencies, dashed arrows = optional dependencies.

::: tip Combine with validation
`--graph` runs alongside normal validation. You get both a visual output and the usual error report in one command.
:::

### `--mermaid` — print raw Mermaid syntax

```bash
neosyringe-check --mermaid
```

Prints the Mermaid diagram on stdout and nothing else. Progress lines go to stderr, then the text error report when there are errors. The run exits 1 when the graph has errors, otherwise 0.

`--json` cannot be combined with `--mermaid`: that is a usage error (exit 2), because the diagram and the JSON report would share stdout.

```bash
# Append to a markdown file. Progress and errors stay on the terminal.
neosyringe-check --mermaid >> docs/architecture.md
```

See also: [Graph Visualization](/guide/graph-visualization) for the VSCode extension and Vite devtools.

### `doctor` — check the environment <Badge type="tip" text="main only" />

```bash
neosyringe-check doctor [--json] [--probe-build] [-p, --project <path>]
```

`doctor` reads the environment and never your application: it resolves no service, writes no file, and prints no config value, secret, factory source or environment value, only check ids, versions, file names and its own sentences. It runs five checks:

| Check | What it reads | `error` when |
|-------|---------------|--------------|
| `typescript` | the nearest `node_modules/typescript`, compared with the `typescript` peer range of the resolved `@djodjonx/neosyringe-plugin` and of the CLI | it is absent or outside that range |
| `neosyringe-packages` | the version of each NeoSyringe package found, and each `@djodjonx/*` dependency it declares, looked up from the real path of the package that declares it (`packages/cli/src/doctor.ts:225`) | a found dependency is outside the declared range |
| `package-exports` | every `exports`, `main`, `module`, `types` and `bin` target of those packages | a target is not on disk (`unknown` when the packages name none: nothing was checked, `packages/cli/src/doctor.ts:394`) |
| `tsconfig` | the tsconfig used (`--project`, else the nearest `tsconfig.json`) | it is missing, has errors, or includes no file |
| `integration` | the text of `vite`, `rollup`, `webpack`, `rspack` or `nuxt` config files in the working directory | never |

An example (the versions and counts are illustrative):

```
NeoSyringe doctor
ok       typescript: typescript 5.9.3 (node_modules/typescript) satisfies ~5.9.3 || ~6.0.3 by @djodjonx/neosyringe-plugin, ~5.9.3 || ~6.0.3 by @djodjonx/neosyringe-cli.
ok       neosyringe-packages: @djodjonx/neosyringe@0.3.0, @djodjonx/neosyringe-plugin@0.6.1. Read from the real path of each package: @djodjonx/neosyringe-plugin needs @djodjonx/neosyringe-core 0.6.1, resolved 0.6.1 (node_modules/.pnpm/...).
ok       package-exports: all 12 export targets of 2 package(s) are on disk.
ok       tsconfig: tsconfig.json is read (14 file(s) included).
unknown  integration: vite.config.ts does not show a literal neoSyringePlugin.<bundler>() call (...): whether the plugin is declared is not proven.
  Fix: Write the call literally in the plugins of the config, or check a build.

Result: 0 error, 0 warning, 1 unknown. Exit code 0. Unknown means doctor could not prove it: it is not a success.
```

- `ok`, `warning`, `ERROR` and `unknown` are printed as they are. A check `doctor` cannot prove is `unknown`: it never becomes `ok` by default.
- `neosyringe-packages` looks a dependency up the way Node does: from the real path of the package that declares it, so a package symlinked into a store (pnpm) is read next to the store and not from your project folder. A declared dependency that cannot be found from there is `unknown`, not `ok`. A range or a version that doctor cannot compare is `unknown` too: a partial range with `~`, `<=` or `>` (`~5`), a hyphen range, `workspace:*`, and any pre-release version (`packages/cli/src/doctor.ts:103`, `:138`).
- `integration` reads the config file as text and does not run it. `ok` means **declared in `<file>`**: a literal `neoSyringePlugin.<bundler>(` call is there. It does not prove that the plugin runs in a build. A config that builds its plugin list dynamically, or only names the package, is `unknown`. A known config file that never mentions the plugin is a `warning`. No known config file is `unknown` (an esbuild script and a ts-patch setup are not inspected).
- `--json` prints `{ "schemaVersion": 1, "ok", "exitCode", "checks": [{ "id", "status", "message", "remedy"? }] }`. `ok` is true when no check is an error.
- `--probe-build` is opt-in and adds a sixth check, `plugin-marker-build` (`packages/cli/src/doctor.ts:531`). It resolves `@djodjonx/neosyringe-plugin`, `@djodjonx/neosyringe` and `esbuild` from the working directory, writes a generated marker (one class, one container) to a new directory of the OS temporary folder, builds it with that plugin and that esbuild, and checks that the plugin turned `defineBuilderConfig` into a container. The folder is removed whatever happens. `ok` means the installed plugin transforms with the installed esbuild: it does not prove the wiring of your config file, which stays the `integration` check above, read as text. `error`: the plugin did not transform the marker, or the build failed (the first line of its message is printed). `unknown`: no esbuild, or no plugin or runtime package, is found from the working directory (vite, rollup, webpack and rspack are not probed). The probe runs the code of those two installed packages and nothing of your application or of your config file. `packages/cli/tests/t07-doctor-probe.test.ts` runs the built binary on the four outcomes and checks that no file is left in the project, none in the temporary folder, and that a config file with a side effect is not run.
- A flag other than `--json`, `--probe-build`, `--project` and `--help` is a usage error (exit 2).

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Validation passed. For `doctor`: no check is an `error` (`warning` and `unknown` are printed and do not fail) |
| 1 | Validation failed, or a fatal error before validation: a tsconfig that includes no file (a references-only root names `NEO_PROJECT_REFERENCES_UNSUPPORTED` and `-p`), a listed file that cannot be read, or no container unless `--allow-empty`. For `doctor`: a check is an `error` |
| 2 | A usage error: an unknown argument, a flag misused, or an argument `doctor` does not take |

## CI/CD Integration

### GitHub Actions

```yaml
# .github/workflows/ci.yml
name: CI

on: [push, pull_request]

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      
      - uses: pnpm/action-setup@v4
      
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: 'pnpm'
      
      - run: pnpm install --frozen-lockfile
      
      - name: Validate DI Graph
        run: pnpm exec neosyringe-check
```

### GitLab CI

```yaml
# .gitlab-ci.yml
validate:
  stage: test
  script:
    - pnpm install
    - pnpm exec neosyringe-check
```

### npm scripts

Add to `package.json`:

```json
{
  "scripts": {
    "validate": "neosyringe-check",
    "prebuild": "neosyringe-check",
    "ci": "pnpm lint && pnpm validate && pnpm test"
  }
}
```

## Best Practices

### Run Before Build

Validate before building to catch errors early:

```json
{
  "scripts": {
    "prebuild": "neosyringe-check",
    "build": "vite build"
  }
}
```

### Run in PR Checks

Add validation to your PR workflow:

```yaml
- name: Validate Dependencies
  run: pnpm exec neosyringe-check
  # Fails the PR if validation fails
```

### Use with Husky

Validate on pre-push:

```bash
# .husky/pre-push
pnpm exec neosyringe-check
```
[x](./no-such-page.md)
