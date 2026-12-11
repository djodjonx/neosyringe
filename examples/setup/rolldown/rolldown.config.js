import { defineConfig } from 'rolldown';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default defineConfig({
  input: 'src/main.ts',
  output: { file: 'dist/bundle.js', format: 'esm' },
  plugins: [neoSyringePlugin.rolldown()]
});
