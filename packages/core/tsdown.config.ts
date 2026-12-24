import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: [
    'src/analyzer/index.ts',
    'src/generator/index.ts',
    'src/TSContext.ts',
    'src/app/index.ts',
    'src/app/testing.ts'
  ],
  format: ['esm', 'cjs'],
  clean: true,
  dts: true,
  // The CommonJS output is wanted. Silences the warning tsdown prints for it at engines.node >=22.12.0.
  checks: { legacyCjs: false },
});