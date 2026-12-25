# NeoSyringe — VSCode Extension

See, browse and debug the containers of your [NeoSyringe](https://github.com/djodjonx/neosyringe) project in VS Code.

## Features

- **Container map** — one box per service, the child container above its parent, a line from a service to what it needs. Above 40 services, the boxes are sorted by source folder
- **Details beside the map** — who uses the service, what it needs, how it is made, and the registration as you wrote it. Each name is a link
- **In the side bar** — every container of the workspace with its services, and what is missing
- **In the status bar** — the number of containers, or of errors
- **Errors first** — one line per cause above the map, with its fix and the services it stops
- **Generated code** — opens the code the build writes for a service, at the right line. From there, each service leads back to the map
- **Search** — by service, class or folder (`/` in the panel)
- **Related only** — only the services linked to the selected one
- **Path to…** — the shortest chain between two services
- **Services that no service asks for** — entry points, or registrations to remove
- **In the Problems panel** — the errors of the build. The [editor plugin](https://djodjonx.github.io/neosyringe/tools/editor) (`@djodjonx/neosyringe-lsp`) shows the same ones: use one of them, or each error shows twice
- **Keyboard and themes** — arrow keys, `Enter`, `Alt+Left` to go back; light, dark and high contrast

## Usage

- Run **NeoSyringe: Show Dependency Graph** from the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`). With the cursor on a registration, the panel opens on that service
- Or click the line above a `defineBuilderConfig` call: it says how many services the container has
- Or open **NeoSyringe** in the activity bar

The analysis starts when you open the panel, the side bar or a file with a `defineBuilderConfig` call. From then on, saving a TypeScript file analyses again the projects that include it. The panel and the side bar name each project the extension cannot read, and the NeoSyringe output channel lists them.

To try it, open [examples/shop](https://github.com/djodjonx/neosyringe/tree/main/examples/shop): four containers, 20 services, and two errors to trigger.

## Requirements

- VSCode `^1.85.0`
- A `tsconfig.json` in the workspace root
- A NeoSyringe project with at least one `defineBuilderConfig` call

## Installation

### VS Code

Download the `.vsix` file from [Open VSX](https://open-vsx.org/extension/djodjonx/neosyringe-vscode), then run:

```bash
code --install-extension <file>.vsix
```

### Editors that use Open VSX

Install `djodjonx.neosyringe-vscode` from the Extensions panel, or run:

```bash
codium --install-extension djodjonx.neosyringe-vscode
```

## Related

- [NeoSyringe](https://www.npmjs.com/package/@djodjonx/neosyringe) — the DI library
- [CLI Validator](https://www.npmjs.com/package/@djodjonx/neosyringe-cli) — `neosyringe-check --graph`
- [Vite Plugin](https://www.npmjs.com/package/@djodjonx/neosyringe-plugin) — `devtools: true` for browser devtools

## Credits

Icons: [Codicons](https://github.com/microsoft/vscode-codicons) by Microsoft, CC BY 4.0.
