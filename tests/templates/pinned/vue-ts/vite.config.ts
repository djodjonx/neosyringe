import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [neoSyringePlugin.vite({ project: 'tsconfig.app.json' }), vue()],
})
