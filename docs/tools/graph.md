# Graph viewer

See your dependency graph as a picture. Three ways: an HTML file from the CLI, a live page in the Vite dev server, and a panel in VS Code.

## Export a page

```bash
neosyringe-check --graph                    # writes neosyringe-graph.html
neosyringe-check --graph out/graph.html     # custom output path
```

Open the file in any browser. The diagram is rendered with Cytoscape and its dagre layout, inlined in the page. The page loads no external script. No server and no network are required.

`--graph` runs next to the validation: you get the page and the usual error report in one command.

Node colors show the kind of registration: green singleton, blue transient, orange factory, grey value. A solid arrow is a required dependency and a dashed arrow an optional one. A dashed red box: nobody provides that dependency.

## Print Mermaid

```bash
neosyringe-check --mermaid >> docs/architecture.md
```

`--mermaid` prints the Mermaid flowchart on stdout and nothing else, so you can embed it in Markdown or feed another tool. Progress lines go to stderr, then the text error report when there are errors. The run exits 1 when the graph has errors, otherwise 0. `--json` cannot be combined with `--mermaid`: that is a usage error (exit 2), because both would share stdout.

## Vite dev server

With the Vite build plugin, turn on the devtools middleware:

```typescript
// vite.config.ts
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin'

export default defineConfig({
  plugins: [
    neoSyringePlugin.vite({ devtools: true })
  ]
})
```

Open `http://localhost:5173/__neosyringe/` while the dev server runs. `/__neosyringe/data.json` returns the raw graph. The page updates when you save a container file.

::: info Development only
`devtools` has no effect in production builds (`NODE_ENV=production`). It is safe to leave on: it only starts with `vite dev`.
:::

## VS Code extension

The extension shows a panel with your graph and refreshes it on every save. Install it from Open VSX:

```bash
code --install-extension djodjonx.neosyringe-vscode
```

Or install the `.vsix` of the GitHub Release you want. Replace `<file>` with its name:

```bash
code --install-extension <file>.vsix
```

Or build it from source:

```bash
cd packages/vscode-extension
node esbuild.mjs
npx @vscode/vsce package --no-dependencies --out neosyringe-vscode.vsix
code --install-extension neosyringe-vscode.vsix
```

Open the panel from the Command Palette (`Cmd+Shift+P` or `Ctrl+Shift+P`) with **NeoSyringe: Show Dependency Graph**, or click the lens above a `defineBuilderConfig` call.

- The panel opens beside your editor.
- Saving a TypeScript file analyses again only the projects whose tsconfig includes it.
- With no `defineBuilderConfig` in the workspace, the panel says "No containers found".
- When no project has a graph, the panel names each failing tsconfig and its message. When another project has one, the panel title counts the failed projects and the NeoSyringe output channel names them.

It needs VS Code `^1.85.0` and a `tsconfig.json` in the workspace root.

## One renderer

The three surfaces share `@djodjonx/neosyringe-ui`, so the picture is the same:

```text
@djodjonx/neosyringe-ui
  ├── serializeGraph()       strips AST references → JSON-serializable graph
  ├── graphToMermaid()       SerializableGraph → Mermaid flowchart syntax
  └── buildStandaloneHtml()  wraps diagrams in a self-contained HTML page
```
