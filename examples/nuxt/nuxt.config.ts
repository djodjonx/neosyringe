import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  vite: {
    // Nuxt 4 builds from app/ and its tsconfig.json only references the generated projects: name the one that lists app/.
    plugins: [neoSyringePlugin.vite({ project: '../.nuxt/tsconfig.app.json' })],
    build: {
      minify: false
    }
  },
  nitro: {
    minify: false,
  },
  typescript: {
    tsConfig: {
      compilerOptions: {
        plugins: [
          {
            name: "@djodjonx/neosyringe-lsp",
            verbose: true
          }
        ]
      }
    }
  }
})
