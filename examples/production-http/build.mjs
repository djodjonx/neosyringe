// Builds the pilot into dist/pilot.mjs with the NeoSyringe esbuild plugin. Guide: docs/guide/production-http.md.
import esbuild from 'esbuild';
import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

await esbuild.build({
  entryPoints: ['src/entry.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: 'dist/pilot.mjs',
  plugins: [neoSyringePlugin.esbuild({ project: 'tsconfig.json', validation: 'strict', observation: true })],
});
