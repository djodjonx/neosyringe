import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface IFoo { bar: unknown }
class Bar { readonly id = 'bar'; }
`;

const TIMEOUT = 120_000;

describe('Class expression provider, end to end', () => {
  it('build fails naming Bar', async () => {
    const outcome = await executeFixture(`${HEAD}
const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };
export const c = defineBuilderConfig({
  injections: [{ token: useInterface<IFoo>(), provider: FooImpl }],
});
export function run() { return 1; }
`);

    expect(outcome.phase).toBe('build');
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic : '';
    expect(diagnostic).toMatch(/Missing injection: 'Bar'/);
  }, TIMEOUT);

  it('resolve gives a Bar', async () => {
    const outcome = await executeFixture(`${HEAD}
const FooImpl = class implements IFoo { constructor(public bar: Bar) {} };
const foo = useInterface<IFoo>();
export const c = defineBuilderConfig({
  injections: [{ token: Bar }, { token: foo, provider: FooImpl }],
});
export function run() {
  const first = c.resolve(foo);
  return { id: (first.bar as Bar).id, same: c.resolve(foo) === first, shared: first.bar === c.resolve(Bar) };
}
`);

    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual({ id: 'bar', same: true, shared: true });
  }, TIMEOUT);
});
