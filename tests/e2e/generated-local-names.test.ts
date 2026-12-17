import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildWithVite } from './helpers/bundler-builds';

// Issue #277, real path: a Vite production build with the built plugin (needs a fresh `pnpm build`), the bundle run in Node.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const APP = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface IUser { n: string }
const userFactory = (): IUser => ({ n: 'u' });
export const c = defineBuilderConfig({ injections: [
  { token: useInterface<IUser>(), provider: userFactory, useFactory: true, dependencies: [] },
]});
export const run = () => c.resolve(useInterface<IUser>()).n;
`;

describe('#277 a factory named userFactory, end to end', () => {
  beforeAll(() => {
    expect(existsSync(path.join(repoRoot, 'packages/unplugin/dist/index.cjs')), 'run pnpm build').toBe(true);
  });

  it('a Vite build of a factory named userFactory runs', async () => {
    const built = await buildWithVite({ 'app.ts': APP });
    const record: { exports: { run?: () => unknown } } = { exports: {} };
    new Function('module', 'exports', 'require', built.code)(record, record.exports, (id: string) => {
      throw new Error(`unexpected require ${id}`);
    });
    const run = record.exports.run;
    let outcome: { value: unknown } | { error: string };
    try {
      outcome = { value: typeof run === 'function' ? run() : 'run is not exported' };
    } catch (error) {
      outcome = { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
    }
    expect(outcome).toEqual({ value: 'u' });
  }, 120_000);
});
