import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite 8 transforms TS with Oxc. Oxc leaves legacy decorators in the
  // output unless this is set, and Node then rejects the file.
  oxc: {
    decorator: {
      legacy: true,
    },
  },
  test: {
    globals: true,
    environment: 'node',
    // A test that stubs an env var gets it undone before the next test, even after a timeout.
    unstubEnvs: true,
    // Fails a file of tests/e2e whose core selects another binding than NEOSYRINGE_EXPECT_BINDING; a no-op without the env.
    setupFiles: ['tests/e2e/helpers/expect-binding.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'clover'],
      // Thresholds are now set per-package in packages/*/vitest.config.ts
      // to match the actual coverage levels of each package.
    },
  },
});
