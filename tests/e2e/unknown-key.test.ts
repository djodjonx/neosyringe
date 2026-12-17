import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWithVite } from './helpers/bundler-builds';

// MG-44, real path: a Vite production build with the built plugin (needs a fresh `pnpm build`).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const APP = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class A { tag = 'a'; }
export const c = defineBuilderConfig({
  name: 'Unknown',
  injections: [{ token: A, lifecyle: 'transient' }],
});
export const run = () => c.resolve(A) === c.resolve(A);
`;

const KEY_LINE = APP.split('\n').findIndex((line) => line.includes('lifecyle')) + 1;
const KEY_COLUMN = APP.split('\n')[KEY_LINE - 1]!.indexOf('lifecyle') + 1;

describe('an unknown registration key, end to end', () => {
  beforeAll(() => {
    expect(existsSync(path.join(repoRoot, 'packages/unplugin/dist/index.cjs')), 'run pnpm build').toBe(true);
  });

  it('mistyped lifecycle fails the Vite build at lifecyle', async () => {
    let outcome = '';
    try {
      const built = await buildWithVite({ 'app.ts': APP });
      outcome = `build succeeded (${built.code.length} bytes)`;
    } catch (error) {
      outcome = error instanceof Error ? error.message : String(error);
    }

    expect(outcome).toContain(`app.ts:${KEY_LINE}:${KEY_COLUMN} error NEO_CONFIG_UNSUPPORTED`);
    expect(outcome).toContain("unknown registration key 'lifecyle'. Did you mean 'lifecycle'?");
  }, 120_000);
});
