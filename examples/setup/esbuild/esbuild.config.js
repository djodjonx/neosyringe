import * as esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

await esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  outfile: 'dist/out.js',
  format: 'esm',
  platform: 'node',
  plugins: [neoSyringePlugin.esbuild()]
});
