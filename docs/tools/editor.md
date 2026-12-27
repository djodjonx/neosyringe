# Editor plugin

Get the same analysis as the build in your editor. It runs on each TypeScript program update. Editor latency is not measured; [the incremental session benchmark](https://github.com/djodjonx/neosyringe/blob/main/contributing/benchmarks/G04-incremental-session.md) measures the build plugin.

## Set up

Install the package:

```bash
npm install -D @djodjonx/neosyringe-lsp
```

Add the plugin to `tsconfig.json`:

```json
{
  "compilerOptions": {
    "plugins": [
      { "name": "@djodjonx/neosyringe-lsp" }
    ]
  }
}
```

::: tip No build-plugin options apply here
This entry only takes `name`. Options like `debug` (see [How it works](/guide/how-it-works#inspect-the-output)) belong to the ts-patch **transformer** entry (`{ "transform": "@djodjonx/neosyringe-plugin/transformer" }`), a separate plugin. The editor plugin never generates a container.
:::

The tsserver plugin does not load on TypeScript 7. Use the [VS Code extension](/tools/graph#vs-code-extension) there: it reads the workspace TypeScript and shows the same errors in the Problems panel.

On TypeScript 5.9 and 6.0, VS Code can run this plugin and the [extension](/tools/graph#vs-code-extension). Use one of them: with both, each error shows twice.

The plugin only works with the workspace TypeScript version.

- **VS Code**: run **TypeScript: Select TypeScript Version** from the Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`) and choose **Use Workspace Version**.
- **JetBrains** (WebStorm, IntelliJ): in **Settings**, **Languages & Frameworks | TypeScript**, select **TypeScript Language Service**. On TypeScript 5.9 and 6.0, the plugin gives its errors to the TypeScript server. This project has not checked that a JetBrains editor shows them. `neosyringe-check` reports the same errors.
- **Neovim** with nvim-lspconfig:

```lua
require('lspconfig').tsserver.setup {
  init_options = {
    plugins = {
      {
        name = "@djodjonx/neosyringe-lsp"
      }
    }
  }
}
```

Then restart the TypeScript server: **TypeScript: Restart TS Server** in VS Code, **File**, **Invalidate Caches / Restart** in WebStorm.

## What it shows

The plugin reports a missing dependency, a cycle once it exists in the program, and a duplicate registration, all at once. VS Code lists them in the Problems panel. Each error sits on the exact `token` property, even for a service imported from another file. The [build-time errors](/guide/errors) page lists the codes.

```typescript
export const container = defineBuilderConfig({
  injections: [
    { token: ServiceA },  // 🔴 Missing: ILogger
    { token: ServiceB },  // 🔴 Missing: ILogger
    { token: ServiceC },  // 🔴 Missing: IDatabase
  ]
});
```

An error has the same stable `NEO_*` code, at the same position, in the editor, in the CLI text and in the CLI `--json` report. The editor message starts with `[NeoSyringe] <code>:`. The dependency chain (`Dependency chain: A -> B`) and the fix (`Fix: ...`) are its related information, the same two lines the CLI prints. Whether your editor shows related information is up to the editor.

The plugin checks the constructor dependencies of each class, across files:

- `defineBuilderConfig`: the local injections, the parent container (`useContainer`) and the extended partials (`extends`). A local injection with `scoped: true` overrides the rest.
- `definePartialConfig`: the local injections only.

The editor runs one analysis per TypeScript project, under its root. See [Monorepos](/guide/monorepos).

## Logs

The plugin logs to the TypeScript server log, only when server logging is on. `NEO_SYRINGE_LSP_VERBOSE=1` in the environment of the TypeScript server enables the VERBOSE level. This version writes no message at that level.

## Troubleshooting

- **Nothing shows**: check that the plugin is in `compilerOptions.plugins`, that the editor uses the workspace TypeScript, that the package is in `node_modules`, and restart the TypeScript server.
- **No error on a file**: save it, and check it is a `.ts` or `.tsx` file that holds a `defineBuilderConfig`.
- **An error that should not exist**: check the imports and the interface names, then restart the TypeScript server.
