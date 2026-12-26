import { afterEach, describe, expect, it } from 'vitest';
import { answerOf, checkOf, monorepo, workspace } from './helpers/check-and-run';

/** `useInterface<T>()` of a type no declaration names: the refusal says why and gives a fix, and the fix works when it is applied. */

const SLOW = 60_000;

afterEach(() => workspace.release());

const FIX = 'Fix: Declare an interface over the type, then use it in useInterface<T>() and as the parameter type: interface Config extends z.infer<typeof schema> {}. For a function: interface Handler { (event: string): void }.';

/** What `z.infer` does, with no dependency on zod. */
const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
type Infer<T> = T extends { readonly _output: infer O } ? O : never;
type Shape<T> = { [K in keyof T]: T[K] extends 'number' ? number : string };
declare const schema: { readonly _output: Shape<{ port: 'number'; host: 'string' }> };
interface User { id: number; name: string }
interface Named { name: string }
`;

const mainOf = (declared: string, type: string, value: string): string => `${HEAD}${declared}
class Service { constructor(readonly taken: ${type}) {} }
const container = defineBuilderConfig({ injections: [
  { token: useInterface<${type}>(), useFactory: true, dependencies: [], provider: () => (${value}) },
  { token: Service },
] });
export const answer = JSON.stringify(container.resolve(Service).taken) ?? typeof container.resolve(Service).taken;
`;

const CASES: [name: string, declared: string, type: string, named: string, value: string, answer: string][] = [
  ['a type inferred from a schema', '', 'Infer<typeof schema>', 'interface Config extends Infer<typeof schema> {}', "{ port: 1, host: 'h' }", '{"port":1,"host":"h"}'],
  ['an alias of it', 'type Settings = Infer<typeof schema>;', 'Settings', 'interface Config extends Infer<typeof schema> {}', "{ port: 1, host: 'h' }", '{"port":1,"host":"h"}'],
  ['a Pick', '', "Pick<User, 'id'>", "interface Config extends Pick<User, 'id'> {}", '{ id: 1 }', '{"id":1}'],
  ['a function', 'type Handler = (event: string) => void;', 'Handler', 'interface Config { (event: string): void }', '() => undefined', 'function'],
];

describe('useInterface<T>() of a type with no name of its own', { timeout: SLOW }, () => {
  it.each(CASES)('is refused at the token, with a reason and a fix that says how to name it: %s', async (_name, declared, type, _named, value) => {
    const app = monorepo({ 'src/main.ts': mainOf(declared, type, value) }, {});
    const refusal = `src/main.ts:10:12 error NEO_TOKEN_UNSUPPORTED
NEO_TOKEN_UNSUPPORTED: anonymous-object '${type}': it is or holds a type that no interface or class declares, so the token has no name
${FIX}`;
    const check = checkOf(app);
    expect(check).toContain(refusal);
    // The parameter of the same type is refused with the same fix.
    expect(check.filter((block) => !block.endsWith(FIX))).toEqual([]);
    expect(await answerOf(app, 'esbuild')).toContain(refusal);
  });

  it.each(CASES)('the fix works: %s', async (_name, declared, type, named, value, answer) => {
    const refused = checkOf(monorepo({ 'src/main.ts': mainOf(declared, type, value) }, {})).join('\n');
    expect(refused).toContain(`src/main.ts:10:12 error NEO_TOKEN_UNSUPPORTED\nNEO_TOKEN_UNSUPPORTED: anonymous-object '${type}'`);
    expect(refused).toContain(FIX);
    const app = monorepo({ 'src/main.ts': mainOf(named, 'Config', value) }, {});
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer });
  });

  it('an intersection is refused with the same fix, and an interface that extends both works', async () => {
    const refused = monorepo({ 'src/main.ts': mainOf('', 'User & Named', "{ id: 1, name: 'ada' }") }, {});
    expect(checkOf(refused).join('\n')).toContain("NEO_TOKEN_UNSUPPORTED: intersection 'User & Named': it is or holds a type that no interface or class declares, so the token has no name\n" + FIX);
    const app = monorepo({ 'src/main.ts': mainOf('interface Config extends User, Named {}', 'Config', "{ id: 1, name: 'ada' }") }, {});
    expect({ check: checkOf(app), answer: await answerOf(app, 'esbuild') }).toEqual({ check: [], answer: '{"id":1,"name":"ada"}' });
  });

  it('a resolve of such a token is refused by the check too, at the token', async () => {
    const app = monorepo({ 'src/main.ts': `${HEAD}export const container = defineBuilderConfig({ injections: [] });
export const read = () => container.resolve(useInterface<Pick<User, 'id'>>());
void (0 as unknown as Named | typeof schema);
` }, {});
    const refusal = `src/main.ts:8:45 error NEO_TOKEN_UNSUPPORTED
NEO_TOKEN_UNSUPPORTED: anonymous-object 'Pick<User, 'id'>': it is or holds a type that no interface or class declares, so the token has no name
${FIX}`;
    expect(checkOf(app)).toEqual([refusal]);
    expect(await answerOf(app, 'esbuild')).toContain(refusal);
  });
});
