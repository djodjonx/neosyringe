---
layout: home
markdownStyles: false

home:
  hero:
    logo:
      src: /logo-hero.webp
      alt: NeoSyringe logo, a glass syringe
    title: Compile-time dependency injection for TypeScript
    lead: Your container is resolved at build time. No reflection, no decorators.
    primary:
      text: Get started
      link: /guide/quick-start
    secondary:
      text: View on GitHub
      link: https://github.com/djodjonx/neosyringe
    install: pnpm add @djodjonx/neosyringe
  demo:
    title: A missing registration shows up in your editor
    text: Delete the ILogger line. The editor flags UserService with the chain and fix. The build stops on the same error.
    writeLabel: You write
    editorLabel: Your editor, with the ILogger line deleted
    note: Line 9 deleted. No code ran.
  columns:
    - title: Plain classes
      text: No decorators, no DI imports in your classes.
      code: "constructor(logger: ILogger)"
    - title: Interfaces as tokens
      text: Bind an interface to its implementation.
      code: "useInterface<ILogger>()"
    - title: Errors before run time
      text: Reported at build time and in your editor, with the same analysis as the build.
      code: NEO_MISSING_PROVIDER
  start:
    title: Get started
    text: Install the runtime and the build plugin.
    button:
      text: Read the quick start
      link: /guide/quick-start
    toolsTitle: Set up by toolchain
    tools:
      - name: Vite
        call: neoSyringePlugin.vite()
        link: /guide/setup/vite
      - name: Rollup and Rolldown
        call: .rollup() / .rolldown()
        link: /guide/setup/rollup
      - name: webpack and Rspack
        call: .webpack() / .rspack()
        link: /guide/setup/webpack
      - name: esbuild
        call: neoSyringePlugin.esbuild()
        link: /guide/setup/esbuild
      - name: TypeScript alone
        call: neosyringe-plugin/transformer
        link: /guide/setup/tsc
---

<HomeHero />

<HomeDemo />

<HomeColumns />

<HomeStart>

::: code-group

```sh [pnpm]
pnpm add @djodjonx/neosyringe
pnpm add -D @djodjonx/neosyringe-plugin
```

```sh [npm]
npm install @djodjonx/neosyringe
npm install -D @djodjonx/neosyringe-plugin
```

```sh [yarn]
yarn add @djodjonx/neosyringe
yarn add -D @djodjonx/neosyringe-plugin
```

:::

</HomeStart>
