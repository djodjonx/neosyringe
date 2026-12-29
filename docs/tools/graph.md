# Graph viewer

Three ways to see your graph: an HTML file from the CLI, a live page in the Vite dev server, and a map in VS Code.

## Export a page

```bash
neosyringe-check --graph                    # writes neosyringe-graph.html
neosyringe-check --graph out/graph.html     # custom output path
```

Open it in any browser: Cytoscape and dagre are inlined. The page loads no external script.

`--graph` also validates: you get the page and the error report.

Node colors: green singleton, blue transient, orange factory, grey value. Solid arrow: required. Dashed arrow: optional. Dashed red box: nobody provides that dependency.

Boxes show type arguments (`Repo<Order>`), except for a `type` alias or a generic base class's `T`.

## Print Mermaid

```bash
neosyringe-check --mermaid > docs/graph.md
```

`--mermaid` prints Markdown on stdout and nothing else: a `mermaid` block per container, which GitHub renders. Another Mermaid tool takes the text of one block. Progress lines go to stderr, then the text error report when there are errors. Exit 1 on errors, else 0. `--json` cannot be combined with `--mermaid`: that is a usage error (exit 2).

By default, Mermaid draws up to 50000 characters (`maxTextSize`) and 500 edges (`maxEdges`) per container diagram. For a larger graph, use `--graph`.

## Vite dev server

Turn on `devtools` in the Vite plugin:

```typescript
// vite.config.ts
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin'

export default defineConfig({
  plugins: [
    neoSyringePlugin.vite({ devtools: true })
  ]
})
```

Open `http://localhost:5173/__neosyringe/`: every container of your tsconfig or `deno.json`, updated when you save a container file or a file a container reads, or add or delete one. Each error shows as in the terminal. No page open: nothing is analysed. It connects to its own origin only. `/__neosyringe/data.json` returns the same graphs.

::: info Development only
`devtools` only starts with `vite dev`, never with `NODE_ENV=production`.
:::

## VS Code extension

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

### Use it

Run **NeoSyringe: Show Dependency Graph** from the Command Palette, or click the line above a `defineBuilderConfig` call.

- One box per service. The panel opens on the one under the cursor.
- **Generated code** opens the code of the service. **Path to…** shows the shortest chain to another one.
- Errors stay above the map, one line per cause, and show in the Problems panel.
- The side bar lists the containers. The status bar counts the errors.

The analysis starts when you open the panel, the side bar or a file with a `defineBuilderConfig` call. Each save runs it again.

It needs VS Code `^1.85.0` and a `tsconfig.json` in the workspace root.

## One analysis

The CLI and Vite pages share one picture:

```text
@djodjonx/neosyringe-ui
  ├── serializeGraph()       strips AST references → JSON-serializable graph
  ├── graphToMermaid()       SerializableGraph → Mermaid flowchart syntax
  └── buildStandaloneHtml()  wraps diagrams in a self-contained HTML page
```
