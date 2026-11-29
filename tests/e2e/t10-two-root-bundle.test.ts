import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildWithVite } from './helpers/bundler-builds';
import { bundleApp } from './helpers/t21-bundle';

// T10-B1, topic 10 step 4: one project built in two different absolute directories gives the same bytes. The ids
// and the class suffixes come from project-relative paths, so no checkout name reaches the bundle.
// Real esbuild and Vite, the built plugin (needs a fresh `pnpm build`).

const fixtureDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/t21-closed');

function files(): Record<string, string> {
  return {
    'app.ts': readFileSync(path.join(fixtureDir, 'app.ts'), 'utf8'),
    'heavy.ts': readFileSync(path.join(fixtureDir, 'heavy.ts'), 'utf8'),
  };
}

describe('T10 one project under two roots', () => {
  it('T10-B1 one project built under two real roots gives identical raw and minified bundles', async () => {
    const rawFirst = await bundleApp(files());
    const rawSecond = await bundleApp(files());
    expect(rawFirst.code).toContain('T21_EFFECT_REQUIRED');
    expect(rawSecond.code).toBe(rawFirst.code);
    // Vite minifies its production build: this is the minified bytes
    const minFirst = await buildWithVite(files());
    const minSecond = await buildWithVite(files());
    expect(minFirst.code.length).toBeGreaterThan(0);
    expect(minSecond.code).toBe(minFirst.code);
  }, 60_000);
});
