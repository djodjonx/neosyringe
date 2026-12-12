---
layout: home
markdownStyles: false

home:
  hero:
    logo:
      src: /logo-hero.webp
      alt: NeoSyringe logo, a glass syringe
    title: Compile-time dependency injection for TypeScript
    lead: "NeoSyringe resolves your container when you build and writes it out as plain code. No reflection, no decorators: your classes stay plain TypeScript."
    primary:
      text: Get started
      link: /guide/quick-start
    secondary:
      text: View on GitHub
      link: https://github.com/djodjonx/neosyringe
    install: pnpm add @djodjonx/neosyringe
  demo:
    title: A missing registration shows up in your editor, before any run
    text: You declare the container once and resolve from it. Delete the ILogger line, and the editor flags UserService, which needs it, with the chain and the fix. The build and neosyringe-check stop on the same error.
    writeLabel: You write
    editorLabel: Your editor, with the ILogger line deleted
    note: "Same file, line 9 deleted. No code ran: the analysis reads the types."
  columns:
    - title: Plain classes
      text: Your business classes carry no decorators and no DI imports. The container is declared once, in its own file.
      code: "constructor(logger: ILogger)"
    - title: Interfaces as tokens
      text: Bind an interface to its implementation without hand-made symbols.
      code: "useInterface<ILogger>()"
    - title: Errors before run time
      text: Missing dependencies, cycles and duplicates are reported at build time and in your editor, with the same analysis as the build.
      code: NEO_MISSING_PROVIDER
  start:
    title: Get started
    text: Install the runtime, and the build plugin as a dev dependency. Then add the plugin to your build.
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
      - name: TypeScript alone, through ts-patch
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
