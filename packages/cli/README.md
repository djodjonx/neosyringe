# @djodjonx/neosyringe-cli

CLI validator for NeoSyringe dependency graphs. A minor version can refuse code that the previous one accepted; a patch version does not. A factory that resolves from a container imported from another file fails the check: `NEO_UNDECLARED_FACTORY_DEP`.

## Usage

```bash
npx neosyringe-check
```

See [Documentation](https://djodjonx.github.io/neosyringe/tools/cli).

## Build without a bundler

On TypeScript 7.1, `neosyringe-check build` checks the containers, then writes the output of the project:

```bash
npm install -D @djodjonx/neosyringe-cli typescript@~7.1.2
npx neosyringe-check build
```

On TypeScript 5.9 and 6.0 it refuses: build with ts-patch, as the [tsc setup page](https://djodjonx.github.io/neosyringe/guide/setup/tsc) shows.

## Options

- `--project <path>` (`-p`): `tsconfig.json` or `deno.json` to analyze, or a folder: its `tsconfig.json`, else its `deno.json`, else its `deno.jsonc`.
- `--json`: machine-readable output.
- `--allow-empty`: exit 0 when the project holds no container.
- `--graph [path]`: write the HTML dependency graph.
- `--mermaid`: print the Mermaid diagrams on stdout, as Markdown that GitHub renders. Progress goes to stderr. Exit 1 when the graph has errors.
- `--tokens-manifest <path>`: write the tokens manifest (needs `--contract-version`).
- `--contract-version <version>`: explicit token contract version (needs `--tokens-manifest`).
- `--explain <token>`: tell why a token is kept.
- `--container <name|key>`: narrow `--explain` to one container.
- `--retention-report [path]`: write the retention report to `path`, or print it to stdout.
- `--help`: print the usage.

## Diagnostics in text

A class that a registration names by a name imported as a type only is an error: `NEO_TOKEN_UNSUPPORTED`, reason `type-only-class`.

Each error is one block: `<file>:<line>:<column> <severity> <code>`, the message, `Dependency chain: A -> B` when the analyzer recorded one,
and `Fix: <hint>` when the error has a code. The position is the registration in your source. The text used to be one line per error
(`<file>:<line>:<column>  [<type>]  <message>`): read the first line of a block, or use `--json`.

## Doctor

```bash
npx neosyringe-check doctor [--json] [--probe-build] [-p <path>]
```

Checks `typescript` against the range the plugin declares, the versions of the NeoSyringe packages (each dependency is read from the real path of the package that declares it, as Node resolves it), their package exports, the tsconfig used,
and whether a known bundler config file declares the plugin. It is read-only, resolves no application service and prints no config value,
secret or factory source. A fact it cannot prove is `unknown`, never `ok`. `integration: ok` means "declared in `<file>`": the file is read, not run.
Exit 1 when a check is an `error`; `warning` and `unknown` are printed and exit 0. A flag it does not take is a usage error (exit 2).

`--probe-build` is opt-in and adds a seventh check, `plugin-marker-build`.

## Diagnostics in JSON

`--json` prints `schemaVersion: 1`. Each error carries a stable `code` (for example `NEO_MISSING_PROVIDER`)
and a `severity` (`error` or `warning`). The `message` is for humans and may be reworded: match on `code`.
`token`, `chain` and `containerId` are present when the analyzer knows them. `hint` is the targeted fix the text prints after `Fix:`;
it was added without removing a field, so `schemaVersion` stays 1. When `containerId` is set,
`containerName` and `containerFile` (relative to the working directory) name that container and its source file,
for example for a constructor dependency that no registration of the container provides.
The LSP and the devtools graph (`serializeGraph`) report the same `code` and `severity`.

## Explain why a token is kept

```bash
npx neosyringe-check --explain UserRepository
npx neosyringe-check --explain UserRepository --container AppContainer --json
```

`<token>` is the simple name, else the full token id. `--container` takes a `containerKey`, else a container name.
Two containers can share a name, so the answer has one result per matching container.
The command exits 0 when the token is found and 1 when it is absent.
An absent token names the container that was asked and its source file.
A `--container` that matches no container is a different answer: the result is
`{ "found": false, "token": "...", "containerFound": false, "container": "<the filter>" }` and the text says so. It also exits 1.
When one container has several registrations for the same token (a multi token), the text mode prints the `registrationId` of each.

`--explain --json` prints:

```json
{
  "schemaVersion": 1,
  "results": [
    {
      "found": true,
      "token": "UserRepository",
      "containerKey": "c_1a2b3c4d",
      "containerName": "AppContainer",
      "sourceFile": "src/container.ts",
      "registrationId": "src/container.ts:312",
      "cause": "dependency-of",
      "path": ["UserController", "UserService", "UserRepository"]
    }
  ]
}
```

`path` starts at the root and follows the recorded reason of each registration.

## Retention report

```bash
npx neosyringe-check --retention-report retention.json
npx neosyringe-check --retention-report > retention.json
```

With no path, `stdout` holds the report only: the `Analyzing project` line and the validation messages go to `stderr`,
so the redirect gives a valid JSON file. With a path, the report is written to the file and the normal run goes on.

### Flag combinations and exit codes

| Command | Behavior |
|---|---|
| `--retention-report <path>` (with or without `--json`) | writes the file, then validates as usual: `--json` still prints the validation report on stdout and the run exits 1 on errors |
| `--retention-report` (no path) | prints the report on stdout, validation messages on stderr, exit 1 when validation fails, else 0 |
| `--retention-report` (no path) with `--json` or `--mermaid` | usage error (exit 2): two documents cannot share stdout; give a path |
| `--mermaid` | prints the diagrams on stdout only, one `mermaid` block per container. Progress goes to stderr, then the text error report. Exit 1 when the graph has errors, else 0 |
| `--json` with `--mermaid` | usage error (exit 2): the diagram and the JSON report cannot share stdout |
| `--explain` with `--retention-report`, `--graph` or `--mermaid` | usage error (exit 2) |
| `--explain` without a token, `--container` without a value, `--container` without `--explain` | usage error (exit 2) |
| unknown argument, positional argument, `--name=value`, `-p`/`--tokens-manifest`/`--contract-version` without a value | usage error (exit 2) |
| `--tokens-manifest` without `--contract-version`, or the reverse, except with `--explain`, which ignores both | usage error (exit 2) |

| Exit | Meaning |
|---|---|
| 0 | success (`--explain`: token found) |
| 1 | validation errors, a fatal error, or `--explain` with an absent token or an unknown `--container` |
| 2 | usage error |

In `--json` mode a usage error prints a fatal report (`schemaVersion: 1`, `fatal` holds the message) on stdout.
A value that starts with `-` is never taken as a flag value: `--retention-report -p tsconfig.json` prints to stdout and uses `tsconfig.json` as the project.

```json
{
  "schemaVersion": 1,
  "containers": [
    {
      "containerKey": "c_1a2b3c4d",
      "containerName": "AppContainer",
      "sourceFile": "src/container.ts",
      "entries": [
        { "registrationId": "src/container.ts:312", "token": "UserRepository", "cause": "dependency-of", "path": ["UserController", "UserService", "UserRepository"] }
      ]
    }
  ]
}
```

Containers are identified by `containerKey`, never by name.
Service values, secrets and runtime objects are never written.

### Causes

| `cause` | Meaning |
|---|---|
| `root` | exported root of a closed container |
| `eager` | eager root, constructed once from `initialize` |
| `dependency-of` | required by the registration named before it in `path` |
| `multi-contribution-of` | contribution to a multi token that the registration before it in `path` requests with `{ all: token }` |
| `open-parent` | open or absent optimization mode: the container is a conservative boundary, everything stays |
| `opaque-boundary` | compatible-mode factory without a `dependencies` list: its subgraph cannot be shaken |
| `unreachable` | no root reaches it in a closed container (`path` is empty) |

The report states why a registration is kept. There is no size field: the report gives no size attribution
and invents no removable weight.
