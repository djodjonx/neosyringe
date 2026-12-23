import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts', 'src/transformer.ts', 'src/bunPreload.ts', 'src/register.ts', 'src/bin/neosyringe-tsc-guard.ts'],
  format: ['esm', 'cjs'],
  clean: true,
  dts: true,
  copy: ['src/bundlerLoader.cjs'],
  // The CommonJS output is wanted: the `require` exports and the bin stay. engines.node >=22.12.0 makes tsdown recommend ESM.
  checks: { legacyCjs: false },
});
