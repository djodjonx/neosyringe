import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'clover'],
      include: ['src/**'],
      thresholds: {
        // The CLI is measured in-process only. src/index.ts is run by the spawned binaries
        // of the integration tests, so it is not counted here.
        statements: 54,
        branches: 54,
        functions: 66,
        lines: 53,
      },
    },
  },
});
