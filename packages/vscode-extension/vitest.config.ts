import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'clover'],
      include: ['src/analysis.ts', 'src/containerCalls.ts'],
      thresholds: {
        statements: 94,
        branches: 88,
        functions: 90,
        lines: 94,
      },
    },
  },
});
