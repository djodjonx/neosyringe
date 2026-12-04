import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/transformer.ts', 'src/bin/neosyringe-tsc-guard.ts'],
  format: ['esm', 'cjs'],
  clean: true,
  dts: true,
  copy: ['src/bundlerLoader.cjs'],
});
