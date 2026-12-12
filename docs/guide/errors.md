# Build-time errors

A wrong config fails when you build, not when you run. This one gives a factory no `dependencies`:

<<< @/../examples/new-api/errors/factory-dependencies.ts

## Read a diagnostic

Every diagnostic has the same three parts:

1. The **code**, such as [`NEO_FACTORY_DEPENDENCIES_REQUIRED`](/api/errors#reported-at-build-time). The code is stable. The wording may change.
2. The **file and line**, as `file:line:column`.
3. The **fix**, on the line that starts with `Fix:`.

## In the editor

The editor shows the message under the line of the config. The file and line are the place of the squiggle.

```text
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'useInterface<IConfig>()' requires a dependencies list.
Fix: Add a dependencies list to the factory: dependencies: [] when it needs nothing, else the tokens it reads from its context.
```

## In the build

The bundler plugin and the TypeScript transformer stop the build and print the place first.

```text
factory-dependencies.ts:11:5 error NEO_FACTORY_DEPENDENCIES_REQUIRED
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'useInterface<IConfig>()' requires a dependencies list.
Fix: Add a dependencies list to the factory: dependencies: [] when it needs nothing, else the tokens it reads from its context.
```

## With `neosyringe-check`

`neosyringe-check` runs the same checks without a build. Run it in the project folder. It prints the block on stderr and exits with 1.

```text
factory-dependencies.ts:11:5 error NEO_FACTORY_DEPENDENCIES_REQUIRED
NEO_FACTORY_DEPENDENCIES_REQUIRED: factory 'useInterface<IConfig>()' requires a dependencies list.
Fix: Add a dependencies list to the factory: dependencies: [] when it needs nothing, else the tokens it reads from its context.
```

## Where to go next

- The full list of codes, with their causes: [Error reference](/api/errors).
- Other frequent codes: [`NEO_MISSING_PROVIDER`](/api/errors#reported-at-build-time) and [`NEO_CYCLE`](/api/errors#reported-at-build-time).
- The editor plugin and the CLI options: [Editor plugin](/tools/editor) and [CLI](/tools/cli).
