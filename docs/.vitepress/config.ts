import { defineConfig } from 'vitepress'
import { withMermaid } from 'vitepress-plugin-mermaid'
import { REDIRECTS } from './redirects'
import { SITE_BASE, writeRedirectStubs } from './redirect-stubs'
import { tableLabels } from './markdown/table-labels'
import { codeTheme } from './markdown/code-theme'
import { codeLines } from './markdown/code-lines'
import { codeBlocks } from './markdown/code-blocks'
import { errorCards } from './markdown/error-cards'

/** Sora, Figtree and JetBrains Mono: the three faces of DESIGN.md. */
const FONTS =
  'https://fonts.googleapis.com/css2?family=Sora:wght@500;600;700&family=Figtree:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap'

/**
 * Sets `data-theme` on the root element to `dark` or `light`, and keeps it in step with the `.dark` class that the VitePress
 * toggle sets. The theme CSS has a `prefers-color-scheme: dark` block guarded by `:root:not([data-theme="light"])`: without
 * this, a reader on a dark system who picks Light would still get the dark tokens.
 */
const THEME_SYNC =
  "(function(){var r=document.documentElement;function s(){r.setAttribute('data-theme',r.classList.contains('dark')?'dark':'light')}s();new MutationObserver(s).observe(r,{attributes:true,attributeFilter:['class']})})()"

/** The sidebar of the guide pages. The Tools, Recipes and Reference pages have a tree of their own. */
const guideSidebar = [
  {
    text: 'Getting started',
    items: [
      { text: 'Introduction', link: '/guide/' },
      { text: 'Quick start', link: '/guide/quick-start' },
      { text: 'Installation', link: '/guide/installation' },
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
      { text: 'Bun', link: '/guide/setup/bun' },
      { text: 'Deno', link: '/guide/setup/deno' },
      { text: 'Development tools', link: '/guide/setup/development' },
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
      { text: 'Comparison', link: '/guide/comparison' },
    ]
  }
]

/** The Tools pages: the menu of the nav and the group of the sidebar. */
const toolsItems = [
  { text: 'Editor plugin', link: '/tools/editor' },
  { text: 'CLI', link: '/tools/cli' },
  { text: 'Graph viewer', link: '/tools/graph' },
]

/** The Recipes pages: the menu of the nav and the group of the sidebar. */
const recipesItems = [
  { text: 'Node HTTP server', link: '/recipes/node-http' },
  { text: 'NestJS', link: '/recipes/nestjs' },
  { text: 'Nuxt', link: '/recipes/nuxt' },
  { text: 'Going to production', link: '/recipes/production' },
]

/** The sidebar of the Tools pages. */
const toolsSidebar = [
  {
    text: 'Tools',
    items: toolsItems
  }
]

/** The sidebar of the Recipes pages. */
const recipesSidebar = [
  {
    text: 'Recipes',
    items: recipesItems
  }
]

/** The top bar: five entries. A page of a menu is also an item of its own sidebar. */
export const nav = [
  { text: 'Guide', link: '/guide/' },
  {
    text: 'Tools',
    items: toolsItems
  },
  { text: 'Reference', link: '/api/functions' },
  {
    text: 'Recipes',
    items: recipesItems
  },
  {
    text: 'Releases',
    items: [
      { text: '@djodjonx/neosyringe', link: 'https://github.com/djodjonx/neosyringe/blob/main/packages/neosyringe/CHANGELOG.md' },
      { text: '@djodjonx/neosyringe-plugin', link: 'https://github.com/djodjonx/neosyringe/blob/main/packages/unplugin/CHANGELOG.md' },
      { text: '@djodjonx/neosyringe-core', link: 'https://github.com/djodjonx/neosyringe/blob/main/packages/core/CHANGELOG.md' },
      { text: '@djodjonx/neosyringe-cli', link: 'https://github.com/djodjonx/neosyringe/blob/main/packages/cli/CHANGELOG.md' },
      { text: '@djodjonx/neosyringe-lsp', link: 'https://github.com/djodjonx/neosyringe/blob/main/packages/lsp/CHANGELOG.md' },
      { text: '@djodjonx/neosyringe-ui', link: 'https://github.com/djodjonx/neosyringe/blob/main/packages/ui/CHANGELOG.md' },
      { text: 'GitHub', link: 'https://github.com/djodjonx/neosyringe' },
      { text: 'npm', link: 'https://www.npmjs.com/package/@djodjonx/neosyringe' },
    ]
  }
]

/**
 * One tree per section of the site. Only references. `apiSidebar` stays below, last before `export default` (the API pins
 * read that slice), so `/api/` is a getter: it reads the const when the tree is used, not when this object is built.
 */
export const sidebar = {
  '/guide/': guideSidebar,
  '/tools/': toolsSidebar,
  '/recipes/': recipesSidebar,
  get '/api/'() {
    return apiSidebar
  },
}

/** The sidebar of the API pages. */
const apiSidebar = [
  {
    text: 'Reference',
    items: [
      { text: 'Functions', link: '/api/functions' },
      { text: 'Container API', link: '/api/container' },
      { text: 'Types', link: '/api/types' },
      { text: 'Container config', link: '/api/configuration' },
      { text: 'Plugin options', link: '/api/plugin-options' },
      { text: 'CLI', link: '/api/cli' },
      { text: 'Error codes', link: '/api/errors' },
      { text: 'Compatibility', link: '/api/compatibility' },
    ]
  }
]

export default withMermaid(defineConfig({
  title: 'NeoSyringe',
  description: 'Compile-Time Dependency Injection for TypeScript',

  // The Mermaid colours come from the theme: `components/Mermaid.vue` renders with the light or the dark set of
  // `theme/mermaid-themes.ts`, so the plugin keeps only its own defaults here.
  mermaid: {},

  markdown: {
    theme: codeTheme,
    codeTransformers: [codeLines],
    // Callout titles in sentence case: "Tip", "Warning" (DESIGN.md, Callouts).
    container: { tipLabel: 'Tip', warningLabel: 'Warning', dangerLabel: 'Danger', infoLabel: 'Info', detailsLabel: 'Details' },
    config(md) {
      md.use(tableLabels)
      md.use(codeBlocks)
      md.use(errorCards)
    },
  },

  head: [
    ['link', { rel: 'icon', href: '/logo.png' }],
    ['script', {}, THEME_SYNC],
    ['link', { rel: 'preconnect', href: 'https://fonts.googleapis.com' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' }],
    ['link', { rel: 'stylesheet', href: FONTS }],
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
    logo: '/logo-header.webp',

    nav,

    sidebar,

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

