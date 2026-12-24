# Graph viewer

See your dependency graph as a picture. Three ways: an HTML file from the CLI, a live page in the Vite dev server, and a map in VS Code.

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

The extension draws a map of your containers and refreshes it on every save. Install it from Open VSX:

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

Run **NeoSyringe: Show Dependency Graph** from the Command Palette, or click the lens above a `defineBuilderConfig` call.

- The panel opens on the service under the cursor, with its users and needs. Elsewhere it opens on the map, one band per container.
- **Generated code** opens the code of the service. **Find a path to…** shows the shortest chain to another one.
- Unreadable projects come first, then errors, one block per cause.
- Saving a TypeScript file analyses again only the projects whose tsconfig includes it.

It needs VS Code `^1.85.0` and a `tsconfig.json` in the workspace root.

## One analysis

The three surfaces read the same graph. The CLI and Vite pages share one picture:

```text
@djodjonx/neosyringe-ui
  ├── serializeGraph()       strips AST references → JSON-serializable graph
  ├── graphToMermaid()       SerializableGraph → Mermaid flowchart syntax
  └── buildStandaloneHtml()  wraps diagrams in a self-contained HTML page
```
