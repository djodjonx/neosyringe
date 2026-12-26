import { afterEach, describe, expect, it } from 'vitest';
import { answerOf, checkOf, monorepo, workspace } from './helpers/check-and-run';

/** A provider is checked against the type of its token wherever the `useInterface<T>()` call is written: the check and the build say the same. */

const SLOW = 60_000;

afterEach(() => workspace.release());

const TOKENS = `import { useInterface } from '@djodjonx/neosyringe';
export interface Logger { log(message: string): string }
export const loggerToken = useInterface<Logger>();
export const TOKENS = { Logger: useInterface<Logger>() } as const;
`;

const mainOf = (token: string, registration: string, head = ''): string => `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { TOKENS, loggerToken, type Logger } from './tokens';
${head}
class Clock { now(): number { return 1; } }
class ConsoleLogger implements Logger { log(message: string): string { return 'log:' + message; } }
const container = defineBuilderConfig({ injections: [
  { token: ${token}, ${registration} },
] });
export const answer = container.resolve(${token}).log('hi');
void [TOKENS, loggerToken, useInterface, Clock, ConsoleLogger];
`;

const app = (main: string): string => monorepo({ 'src/main.ts': main, 'src/tokens.ts': TOKENS }, {});

const SPELLINGS: [name: string, token: string, head: string][] = [
  ['the call itself', 'useInterface<Logger>()', ''],
  ['a const of the file', 'localToken', 'const localToken = useInterface<Logger>();'],
  ['an imported const', 'loggerToken', ''],
  ['a member of an object of tokens', 'TOKENS.Logger', ''],
];

const REFUSED = `src/main.ts:7:3 error type-mismatch
Type mismatch: Provider 'Clock' is not assignable to token type 'Logger'.
Fix: Give the token a provider that has every member of its type, or register the provider under a token of its own type.`;

describe('a provider that does not fit its interface token', { timeout: SLOW }, () => {
  it.each(SPELLINGS)('is refused by the check and by the build at the registration: %s', async (_name, token, head) => {
    const folder = app(mainOf(token, 'provider: Clock', head));
    expect(checkOf(folder)).toEqual([REFUSED]);
    expect(await answerOf(folder, 'esbuild')).toContain(REFUSED);
  });

  it.each(SPELLINGS)('a factory that returns another type is refused too: %s', async (_name, token, head) => {
    const folder = app(mainOf(token, 'useFactory: true, dependencies: [], provider: () => new Clock()', head));
    expect(checkOf(folder)).toEqual([REFUSED]);
    expect(await answerOf(folder, 'esbuild')).toContain(REFUSED);
  });

  it.each(SPELLINGS)('a provider that fits is accepted: %s', async (_name, token, head) => {
    expect(checkOf(app(mainOf(token, 'provider: Clock', head)))).toEqual([REFUSED]);
    const folder = app(mainOf(token, 'provider: ConsoleLogger', head));
    expect({ check: checkOf(folder), answer: await answerOf(folder, 'esbuild') }).toEqual({ check: [], answer: 'log:hi' });
  });
});
