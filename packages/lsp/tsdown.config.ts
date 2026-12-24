import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs'], // LSP souvent CJS pour tsserver ?
  clean: true,
  dts: true,
  // The CommonJS output is wanted. Silences the warning tsdown prints for it at engines.node >=22.12.0.
  checks: { legacyCjs: false },
});
