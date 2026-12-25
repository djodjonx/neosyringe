// #region import
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
// #endregion import

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  vite: {
    // #region plugin
    // Nuxt 4 builds from app/ and its tsconfig.json only references the generated projects: name the one that lists app/.
    plugins: [neoSyringePlugin.vite({ project: '../.nuxt/tsconfig.app.json' })],
    // #endregion plugin
    build: {
      minify: false
    }
  },
  nitro: {
    // #region server
    // Nitro builds server/, not Vite. Its tsconfig is .nuxt/tsconfig.server.json.
    rollupConfig: { plugins: [neoSyringePlugin.rollup({ project: '.nuxt/tsconfig.server.json' })] },
    // #endregion server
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
