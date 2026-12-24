# NeoSyringe — VSCode Extension

See, browse and debug the containers of your [NeoSyringe](https://github.com/djodjonx/neosyringe) project in VS Code.

## Features

- **Container map** — one band per container, the child above its parent. An arc goes from a service to what it needs. Above 40 services, the rows are source folders
- **Opens where you are** — with the cursor on a registration, the panel opens on that service: who uses it, how it is made, what it needs
- **Generated code** — opens the code the build writes for a service, at the right line
- **Errors first** — one block per cause, with the code, the message and the services it stops. A service nobody registers has a dashed red outline
- **Search** — by service, class or folder (`/` in the panel)
- **Find a path to…** — the shortest chain between two services
- **Services that no service asks for** — entry points, or registrations to remove
- **Keyboard and themes** — arrow keys, `Enter`, light, dark and high contrast
- **CodeLens** — a _Show Dependency Graph_ lens appears above every `defineBuilderConfig` call
- **Auto-refresh** — saving a TypeScript file refreshes the page where you are. Only the projects that include that file are analysed again. The panel names each project it cannot read, its title counts them, and the NeoSyringe output channel lists them

## Usage

### Command Palette

1. Open Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`)
2. Run **NeoSyringe: Show Dependency Graph**

### CodeLens

Click the `$(type-hierarchy) Show Dependency Graph` lens that appears above any `defineBuilderConfig` call in your code.

## Requirements

- VSCode `^1.85.0`
- A `tsconfig.json` in the workspace root
- A NeoSyringe project with at least one `defineBuilderConfig` call

## Installation

### From Open VSX (recommended)

Search **NeoSyringe** in the Extensions panel, or download the `.vsix` from [GitHub Releases](https://github.com/djodjonx/neosyringe/releases) and install via:

```
Extensions → ··· → Install from VSIX...
```

### From command line

```bash
curl -L "https://open-vsx.org/api/djodjonx/neosyringe-vscode/latest/file/djodjonx.neosyringe-vscode-latest.vsix" \
  -o neosyringe-vscode.vsix
code --install-extension neosyringe-vscode.vsix
```

## Related

- [NeoSyringe](https://www.npmjs.com/package/@djodjonx/neosyringe) — the DI library
- [CLI Validator](https://www.npmjs.com/package/@djodjonx/neosyringe-cli) — `neosyringe-check --graph`
- [Vite Plugin](https://www.npmjs.com/package/@djodjonx/neosyringe-plugin) — `devtools: true` for browser devtools

## Credits

Icons: [Codicons](https://github.com/microsoft/vscode-codicons) by Microsoft, CC BY 4.0.
