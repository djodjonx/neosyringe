import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { REDIRECTS } from './redirects'
import { SITE_BASE, writeRedirectStubs } from './redirect-stubs'

/** The sidebar of the guide pages. The Tools pages (`/tools/`) and the Recipes pages (`/recipes/`) show the same one. */
const guideSidebar = [
  {
    text: 'Introduction',
    items: [
      { text: 'Introduction', link: '/guide/' },
      { text: 'Quick start', link: '/guide/quick-start' },
      { text: 'Installation', link: '/guide/installation' },
      { text: 'Comparison', link: '/guide/comparison' },
    ]
  },
  {
    text: 'Set up by toolchain',
    items: [
      { text: 'Vite', link: '/guide/setup/vite' },
      { text: 'Rollup and Rolldown', link: '/guide/setup/rollup' },
      { text: 'webpack and Rspack', link: '/guide/setup/webpack' },
      { text: 'esbuild', link: '/guide/setup/esbuild' },
      { text: 'TypeScript alone (tsc)', link: '/guide/setup/tsc' },
    ]
  },
  {
    text: 'Essentials',
    items: [
      { text: 'Core concepts', link: '/guide/concepts' },
      { text: 'Registering services', link: '/guide/registering' },
      { text: 'Factories', link: '/guide/factories' },
      { text: 'Resolving', link: '/guide/resolving' },
      { text: 'Lifecycles', link: '/guide/lifecycle' },
      { text: 'Splitting the config', link: '/guide/partials' },
      { text: 'Async services', link: '/guide/async' },
      { text: 'Cleaning up', link: '/guide/disposable' },
      { text: 'Build-time errors', link: '/guide/errors' },
    ]
  },
  {
    text: 'In depth',
    items: [
      { text: 'Parent containers', link: '/guide/parent-container' },
      { text: 'Scopes', link: '/guide/scopes' },
      { text: 'Container lifecycle', link: '/guide/container-states' },
      { text: 'Aliases', link: '/guide/aliases' },
      { text: 'Multi registration', link: '/guide/multi' },
      { text: 'Several containers per file', link: '/guide/multi-containers' },
      { text: 'Profiles and closed mode', link: '/guide/profiles' },
      { text: 'Observability', link: '/guide/observability' },
      { text: 'Testing', link: '/guide/testing' },
      { text: 'Monorepos', link: '/guide/monorepos' },
      { text: 'How it works', link: '/guide/how-it-works' },
    ]
  },
  {
    text: 'Migrating',
    items: [
      { text: 'Migrate from another DI library', link: '/guide/migrate-from-other-di' },
      { text: 'Upgrading', link: '/guide/upgrading' },
    ]
  },
  {
    text: 'Recipes',
    items: [
      { text: 'Node HTTP server', link: '/recipes/node-http' },
      { text: 'NestJS', link: '/recipes/nestjs' },
      { text: 'Nuxt', link: '/recipes/nuxt' },
      { text: 'Going to production', link: '/recipes/production' },
    ]
  },
  {
    text: 'Tools',
    items: [
      { text: 'Editor plugin', link: '/tools/editor' },
      { text: 'CLI', link: '/tools/cli' },
      { text: 'Graph viewer', link: '/tools/graph' },
    ]
  }
]

/** The sidebar of the API pages. */
const apiSidebar = [
  {
    text: 'API Reference',
    items: [
      { text: 'Types', link: '/api/types' },
      { text: 'Functions', link: '/api/functions' },
      { text: 'Container API', link: '/api/container' },
      { text: 'Configuration', link: '/api/configuration' },
      { text: 'Plugin options', link: '/api/plugin-options' },
      { text: 'Error Reference', link: '/api/errors' },
      { text: 'Compatibility', link: '/api/compatibility' },
      { text: 'CLI', link: '/api/cli' },
    ]
  }
]

export default withMermaid(defineConfig({
  title: 'NeoSyringe',
  description: 'Compile-Time Dependency Injection for TypeScript',

  // A link to a page that moved is served by its redirect stub (docs/index.md still links one, #187).
  ignoreDeadLinks: [(url: string) => url.replace(/[?#].*$/, '').replace(/\.html$/, '') in REDIRECTS],

  mermaid: {
    // No explicit `theme`: the plugin already swaps in mermaid's 'dark'
    // theme when the site is in dark mode, and 'default' otherwise. Both
    // ship complete, well-contrasted line/text defaults — `theme: 'base'`
    // looked broken (invisible signal lines/text) since 'base' derives
    // those from primaryColor instead of using tested presets.
    themeVariables: {
      // Brand teal for the "boxes" (actors, notes, labels) — borrowed from
      // the site's own theme-color. Left unset: lineColor/signalColor/text
      // colors, so arrows and prose keep each mermaid theme's own
      // light/dark contrast instead of a single static color fighting one
      // of the two page themes.
      primaryColor: '#0d9488',
      primaryBorderColor: '#0f766e',
      primaryTextColor: '#ffffff',
      actorBkg: '#0d9488',
      actorBorder: '#0f766e',
      actorTextColor: '#ffffff',
      labelBoxBkgColor: '#0d9488',
      labelBoxBorderColor: '#0f766e',
      labelTextColor: '#ffffff',
      // loopTextColor draws directly on the page background (the "[condition]"
      // text next to an alt/loop block), not on a colored box — it defaults to
      // actorTextColor (white) if left unset, which is invisible in light mode.
      loopTextColor: '#6b7280',
      noteBkgColor: '#99f6e4',
      noteBorderColor: '#0f766e',
      noteTextColor: '#134e4a',
    },
  },

  head: [
    ['link', { rel: 'icon', href: '/logo.png' }],
    ['meta', { name: 'theme-color', content: '#0d9488' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'NeoSyringe' }],
    ['meta', { property: 'og:description', content: 'Compile-Time Dependency Injection for TypeScript' }],
    ['meta', { property: 'og:image', content: '/logo.png' }],
  ],

  base: SITE_BASE,

  // GitHub Pages has no server redirects: each map entry is a static stub page, written once the site is built.
  buildEnd(site) {
    writeRedirectStubs(site.outDir, REDIRECTS)
  },

  themeConfig: {
    logo: '/logo.png',

    nav: [
      { text: 'Guide', link: '/guide/quick-start' },
      { text: 'API', link: '/api/types' },
      {
        text: 'Examples',
        items: [
          { text: 'Basic Usage', link: '/guide/registering' },
          { text: 'Parent Container', link: '/guide/parent-container' },
          { text: 'Migrate from another DI library', link: '/guide/migrate-from-other-di' },
          { text: 'Upgrading', link: '/guide/upgrading' },
        ]
      },
      {
        text: 'Links',
        items: [
          { text: 'GitHub', link: 'https://github.com/djodjonx/neosyringe' },
          { text: 'NPM', link: 'https://www.npmjs.com/package/@djodjonx/neosyringe' },
          { text: 'Changelog', link: 'https://github.com/djodjonx/neosyringe/blob/main/CHANGELOG.md' },
        ]
      }
    ],

    sidebar: {
      '/guide/': guideSidebar,
      '/tools/': guideSidebar,
      '/recipes/': guideSidebar,
      '/api/': apiSidebar,
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/djodjonx/neosyringe' },
      { icon: 'npm', link: 'https://www.npmjs.com/package/@djodjonx/neosyringe' }
    ],

    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © 2024-present NeoSyringe Contributors'
    },

    search: {
      provider: 'local'
    },

    editLink: {
      pattern: 'https://github.com/djodjonx/neosyringe/edit/main/docs/:path',
      text: 'Edit this page on GitHub'
    }
  }
}))

