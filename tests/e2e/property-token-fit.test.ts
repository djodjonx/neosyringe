import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

// #580: a property token that fits its constructor parameter runs, one that does not never builds.

const head = `import { defineBuilderConfig, useProperty } from '@djodjonx/neosyringe';
class Base { constructor(readonly rate: number, readonly max?: number) {} }
class Api extends Base {}
class Wide { constructor(readonly id: string | number, readonly mode: 'a' | 'b', readonly url: string) {} }
`;

describe('a property token and its constructor parameter', () => {
  it('a fitting token runs, a boolean one does not build', async () => {
    const container = (url: string): string => `${head}
const app = defineBuilderConfig({ injections: [
  { token: Api }, { token: Wide },
  { token: useProperty<number>(Api, 'rate'), useValue: 2 },
  { token: useProperty<number | undefined>(Api, 'max'), useValue: undefined },
  { token: useProperty<string>(Wide, 'id'), useValue: 'w' },
  { token: useProperty<'a'>(Wide, 'mode'), useValue: 'a' },
  ${url},
] });
export const run = () => [app.resolve(Api).rate, app.resolve(Api).max, app.resolve(Wide).id, app.resolve(Wide).mode, app.resolve(Wide).url];
`;

    const fitting = await executeFixture(container("{ token: useProperty<string>(Wide, 'url'), useValue: '/api' }"));
    const boolean = await executeFixture(container("{ token: useProperty<boolean>(Wide, 'url'), useValue: true }"));

    expect(fitting).toEqual({ phase: 'ok', transformed: true, value: [2, undefined, 'w', 'a', '/api'] });
    expect(boolean).toMatchObject({ phase: 'build' });
    if (boolean.phase === 'build') {
      expect(boolean.diagnostic).toContain("useProperty<boolean>(Wide, 'url') does not fit parameter 'url' of 'Wide', which is 'string'.");
    }
  }, 60_000);
});
