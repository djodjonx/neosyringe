# @djodjonx/neosyringe-lsp

TypeScript Language Service Plugin for NeoSyringe. Provides the same analysis as the build in your IDE, on each TypeScript program update. No latency is promised. A minor version can refuse code that the previous one accepted; a patch version does not. A class that a registration names by a name imported as a type only is reported at the registration: `NEO_TOKEN_UNSUPPORTED`, reason `type-only-class`. A factory that resolves from a container imported from another file is reported too: `NEO_UNDECLARED_FACTORY_DEP`.

Each diagnostic carries the stable `NEO_*` code in its message, and the dependency chain and the targeted fix as related information (`Dependency chain: A -> B`, `Fix: ...`), the same lines the CLI prints. Whether an editor shows related information is up to the editor.

## Setup

```bash
npm install -D @djodjonx/neosyringe-lsp
```

Add to `tsconfig.json`:

```json
{
  "compilerOptions": {
    "plugins": [{ "name": "@djodjonx/neosyringe-lsp" }]
  }
}
```

## IDE Configuration

### VS Code ✅
Works automatically. Select "Use Workspace Version" for TypeScript. The tsserver plugin does not load on TypeScript 7. Use the [VS Code extension](https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension) there: it reads the workspace TypeScript and shows the same errors in the Problems panel.

### IntelliJ IDEA / WebStorm

On TypeScript 5.9 and 6.0, the plugin gives its errors to the TypeScript server. This project has not checked that a JetBrains editor shows them. `neosyringe-check` reports the same errors.

1. In **Settings**, open **Languages & Frameworks | TypeScript**.
2. Select **TypeScript Language Service** (selected by default).
3. Keep the field **TypeScript** on the project's `typescript`.

**See [INTELLIJ.md](https://github.com/djodjonx/neosyringe/blob/main/packages/lsp/INTELLIJ.md) for details.**

## Documentation

See [IDE Plugin Guide](https://djodjonx.github.io/neosyringe/tools/editor).
