# IntelliJ IDEA and WebStorm

On TypeScript 5.9 and 6.0, the plugin gives its errors to the TypeScript server. This project has not checked that a JetBrains editor shows them. `neosyringe-check` reports the same errors.

The plugin does not load on TypeScript 7. On TypeScript 7.1, use `neosyringe-check`.

## Set up the plugin

Install it:

```bash
npm install -D @djodjonx/neosyringe-lsp
```

Add it to `tsconfig.json`:

```json
{
  "compilerOptions": {
    "plugins": [{ "name": "@djodjonx/neosyringe-lsp" }]
  }
}
```

Then, in **Settings**, open **Languages & Frameworks | TypeScript**:

- Select the checkbox **TypeScript Language Service** (selected by default).
- Keep the field **TypeScript** on the `typescript` package of the project's `node_modules` (the default).

## Check with the CLI

The CLI is the sure way to see each error. Install it in the project:

```bash
npm install -D @djodjonx/neosyringe-cli
```

`neosyringe-check` is the command of this package, not a package of its own: install the package before you run `npx`.

Run it once. It exits 1 when it finds an error.

```bash
npx neosyringe-check
```

As an npm script, in `package.json`:

```json
{
  "scripts": {
    "di:check": "neosyringe-check"
  }
}
```

As a step of a GitHub Actions job, after the install of the dependencies:

```yaml
- run: npx neosyringe-check
```

The [CLI page](https://djodjonx.github.io/neosyringe/tools/cli) gives the options.
