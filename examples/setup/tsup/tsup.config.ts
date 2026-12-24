import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: 'esm',
  esbuildPlugins: [neoSyringePlugin.esbuild()]
});
