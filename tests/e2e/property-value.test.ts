import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

// `{ token: useProperty<T>(Class, 'parameter'), useValue }`: the value reaches the parameter, and its type is checked.

const head = `import { declareContainerTokens, defineBuilderConfig, definePartialConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
interface Limits { max: number }
class Api {
  constructor(readonly url: string, readonly retries: number, readonly debug: boolean, readonly limits: Limits, readonly suffix: string) {}
}
const limits: Limits = { max: 3 };
const url = useProperty<string>(Api, 'url');
const retries = useProperty<number>(Api, 'retries');
const debug = useProperty<boolean>(Api, 'debug');
const limitsToken = useProperty<Limits>(Api, 'limits');
const suffix = useProperty<string>(Api, 'suffix');
`;
const values = `{ token: url, useValue: '/api' }, { token: retries, useValue: 0 }, { token: debug, useValue: false }, { token: limitsToken, useValue: limits }, { token: suffix, useValue: '' }`;
const read = (from: string): string => `(() => { const api = ${from}.resolve(Api); return [api.url, api.retries, api.debug, api.limits === limits, api.suffix]; })()`;
const expected = ['/api', 0, false, true, ''];

describe('useValue on a property token', () => {
  it('gives each value to its constructor parameter', async () => {
    const outcome = await executeFixture(`${head}
const app = defineBuilderConfig({ injections: [{ token: Api }, ${values}] });
export const run = () => [...${read('app')}, app.resolve(url)];
`);
    expect(outcome).toEqual({ phase: 'ok', transformed: true, value: [...expected, '/api'] });
  });

  it('works in a partial, from a parent container and in a factory', async () => {
    const outcome = await executeFixture(`${head}
const part = definePartialConfig({ injections: [${values}] });
const parent = defineBuilderConfig({ name: 'Parent', extends: [part], injections: [] });
const child = defineBuilderConfig({ name: 'Child', useContainer: parent, injections: [
  { token: Api },
  { token: useInterface<Limits>(), useFactory: true, dependencies: [retries], provider: (ctx) => ({ max: ctx.resolve(retries) + 1 }) },
] });
export const run = () => [...${read('child')}, child.resolve(useInterface<Limits>()).max];
`);
    expect(outcome).toEqual({ phase: 'ok', transformed: true, value: [...expected, 1] });
  });

  it('refuses a value of another type', async () => {
    const outcome = await executeFixture(`${head}
const app = defineBuilderConfig({ injections: [{ token: Api }, ${values.replace("useValue: '/api'", 'useValue: 5 as never as number')}] });
export const run = () => app.resolve(Api).url;
`);
    expect(outcome).toMatchObject({ phase: 'build' });
    if (outcome.phase === 'build') expect(outcome.diagnostic).toContain("Type mismatch: useValue for useProperty<string> is 'number', but 'string' is expected.");
  });

  it('refuses an owned value, as on an interface token', async () => {
    const outcome = await executeFixture(`${head}
const app = defineBuilderConfig({ injections: [{ token: Api }, ${values.replace("'/api' }", "'/api', ownership: 'owned' }")}] });
export const run = () => app.resolve(Api).url;
`);
    expect(outcome).toMatchObject({ phase: 'build' });
    if (outcome.phase === 'build') expect(outcome.diagnostic).toContain('useValue cannot be declared owned');
  });
});
