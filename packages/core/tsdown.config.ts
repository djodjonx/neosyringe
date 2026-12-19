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
});