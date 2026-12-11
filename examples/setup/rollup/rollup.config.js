import esbuild from 'rollup-plugin-esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

export default {
  input: 'src/main.ts',
  output: { file: 'dist/bundle.js', format: 'esm' },
  plugins: [neoSyringePlugin.rollup(), esbuild()]
};
