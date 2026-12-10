import { describe, expect, it } from 'vitest';
import { bundleApp, runBundle } from './helpers/t21-bundle';

// A factory the build does not flag async never yields a hidden promise: a native Promise is refused with
// NEO_FACTORY_RETURNED_PROMISE, any other value, a thenable included, is the service. Real esbuild plugin, production mode.

const FILES: Record<string, string> = {
  'qb.ts': "export class QueryBuilder { where = 'x'; then(done: (v: string) => void): void { done('rows'); } }\n",
  'container.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface IClient { ping(): string }
export const client = useInterface<IClient>();
const lib: any = { connect: async () => ({ ping: () => 'pong' }) };
export class Uses { constructor(public c: IClient) {} }
export const container = defineBuilderConfig({
  name: 'App',
  injections: [
    { token: client, useFactory: true, dependencies: [], provider: () => lib.connect() },
    { token: Uses },
  ],
});
`,
  'box2.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { QueryBuilder } from './qb';
export interface IQuery { where: string }
export const query = useInterface<IQuery>();
export const box2 = defineBuilderConfig({
  name: 'Box2',
  injections: [{ token: query, useFactory: true, dependencies: [], provider: (): QueryBuilder => new QueryBuilder() }],
});
`,
  'app.ts': `import { container, Uses } from './container';
import { box2, query } from './box2';
import { QueryBuilder } from './qb';

export async function run(): Promise<unknown> {
  await container.initialize();
  let code = '';
  let message = '';
  try {
    container.resolve(Uses);
  } catch (error) {
    code = String((error as { code?: unknown }).code);
    message = (error as Error).message;
  }
  await box2.initialize();
  const built = box2.resolve(query);
  const again = box2.resolve(query);
  await container.destroy();
  await box2.destroy();
  return { code, message, isPromise: built instanceof Promise, isQueryBuilder: built instanceof QueryBuilder, sameInstance: built === again };
}
`,
};

describe('sync factory that answers a promise, bundled with the esbuild plugin', () => {
  it('E1 the reproduction bundled with the esbuild plugin', async () => {
    const bundle = await bundleApp(FILES);
    const result = await runBundle(bundle.code);
    expect(result).toMatchObject({ code: 'NEO_FACTORY_RETURNED_PROMISE', isPromise: false, isQueryBuilder: true, sameInstance: true });
    expect((result as { message: string }).message).toContain('IClient');
  }, 120_000);
});
