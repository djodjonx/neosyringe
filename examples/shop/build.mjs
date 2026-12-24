import esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

await esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: 'dist/shop.mjs',
  plugins: [neoSyringePlugin.esbuild({ project: 'tsconfig.json' })],
});
