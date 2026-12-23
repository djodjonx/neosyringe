import { neoSyringePlugin } from '@djodjonx/neosyringe-plugin';

await Bun.build({
  entrypoints: ['src/main.ts'],
  outdir: 'dist',
  target: 'bun',
  plugins: [neoSyringePlugin.bun()]
});
