import { defineConfig } from 'vitest/config';

/** The page of the panel in Chromium, apart from the unit suite. */
export default defineConfig({ test: { environment: 'node', include: ['tests/webview/**/*.test.ts'] } });
