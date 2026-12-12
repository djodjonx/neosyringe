# CLI

Validate your dependency graph in a terminal or in CI. The same errors and codes as the build, in one command.

## Run it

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

Run it in the folder of your `tsconfig.json`:

```bash
pnpm exec neosyringe-check
```

A valid graph prints `Validation passed!` and exits 0. An invalid graph prints one block for each error and exits 1:

```text
container.ts:4:57 error NEO_MISSING_PROVIDER
Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends
Dependency chain: UserService -> ILogger
Fix: Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial.
```

Every flag, the full output, the exit codes and the JSON schema are in the [CLI reference](/api/cli). To draw the graph, see the [Graph viewer](/tools/graph).

## Read the report in a script

`--json` prints one JSON object. The recipe keeps the exit code of the check and still prints each message:

```bash
neosyringe-check --json > neosyringe-report.json || status=$?
jq -r '.fatal // empty, .errors[].message' neosyringe-report.json
exit "${status:-0}"
```

Read `code`, `chain` and `hint` as fields: the [JSON schema](/api/cli#json-schema) lists them.

## `doctor` — check the environment <Badge type="tip" text="main only" />

```bash
neosyringe-check doctor
```

`doctor` reads the environment and never your application. It checks TypeScript, the NeoSyringe packages, their exports, the tsconfig and the bundler config, and prints `ok`, `warning`, `error` or `unknown` for each. It exits 1 when a check is an `error`. The checks and the flags are in the [reference](/api/cli#neosyringe-check-doctor).

```text
NeoSyringe doctor
ok       typescript: typescript 5.9.3 (node_modules/typescript) satisfies ~5.9.3 || ~6.0.3 by @djodjonx/neosyringe-plugin, ~5.9.3 || ~6.0.3 by @djodjonx/neosyringe-cli.
ok       tsconfig: tsconfig.json is read (14 file(s) included).
unknown  integration: vite.config.ts does not show a literal neoSyringePlugin.<bundler>() call (...): whether the plugin is declared is not proven.
  Fix: Write the call literally in the plugins of the config, or check a build.

Result: 0 error, 0 warning, 1 unknown. Exit code 0. Unknown means doctor could not prove it: it is not a success.
```

## Run it in CI

Run the check before the build, so a wrong graph stops the pipeline early.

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

### npm scripts and Husky

Add the check to `package.json`, so the build runs it first:

```json
{
  "scripts": {
    "validate": "neosyringe-check",
    "prebuild": "neosyringe-check",
    "ci": "pnpm lint && pnpm validate && pnpm test"
  }
}
```

To validate on pre-push, put the command in the hook:

```bash
# .husky/pre-push
pnpm exec neosyringe-check
```
