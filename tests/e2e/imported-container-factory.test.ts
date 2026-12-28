import { describe, expect, it } from 'vitest';
import { bundleApp, runBundle } from './helpers/t21-bundle';

// #581: the strict build refuses a factory that resolves from a container of another file, and the program that applies
// the fix of the message builds and runs. Needs a fresh `pnpm build` (the plugin is the built one).

const KERNEL = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
export class Db { constructor(readonly q: string) {} }
export const kernel = defineBuilderConfig({
  name: 'Kernel',
  injections: [{ token: Db, useFactory: true, dependencies: [], provider: async () => new Db('row') }],
});
`;

function containerSource(builder: string, dependencies: string, provider: string): string {
  return `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Db, kernel } from './k';
export class S { constructor(readonly q: string) {} }
export const app = defineBuilderConfig({
  name: 'App',${builder}
  injections: [{ token: S, useFactory: true, dependencies: ${dependencies}, provider: ${provider} }],
});
`;
}

const APP = `import { kernel } from './k';
import { app, S } from './container';
export async function run(): Promise<string> {
  await kernel.initialize();
  await app.initialize();
  return app.resolve(S).q;
}
`;

const bundle = (container: string) => bundleApp({ 'k.ts': KERNEL, 'container.ts': container, 'app.ts': APP });

describe('a factory that resolves an imported container', () => {
  it('the refused factory builds and answers once the fix is applied', async () => {
    let failure = '';
    let bundled: string | undefined;
    try {
      bundled = (await bundle(containerSource('', '[]', '() => new S(kernel.resolve(Db).q)'))).code;
    } catch (error) {
      failure = (error as Error).message;
    }
    expect(bundled, 'the build must stop before a bundle exists').toBeUndefined();
    expect(failure).toContain("NEO_UNDECLARED_FACTORY_DEP: factory 'S' resolves a captured container instead of its context.");

    const fixed = await bundle(containerSource('\n  useContainer: kernel,', '[Db]', '(ctx) => new S(ctx.resolve(Db).q)'));

    expect(await runBundle(fixed.code)).toBe('row');
  }, 120_000);
});
