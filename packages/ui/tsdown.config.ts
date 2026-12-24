import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: { index: 'src/index.ts', serialize: 'src/serialize.ts' },
  format: ['esm', 'cjs'],
  clean: true,
  dts: true,
  // The CommonJS output is wanted. Silences the warning tsdown prints for it at engines.node >=22.12.0.
  checks: { legacyCjs: false },
});
