import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

const TIMEOUT = 120_000;

const HEAD = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
interface ILogger { name: string }
interface IRepo { name: string }
class ConsoleLogger implements ILogger { name = 'console'; }
class FileLogger implements ILogger { name = 'file'; }
class SqlRepo implements IRepo { name = 'sql'; }
const TOKENS = {
  Logger: useInterface<ILogger>(),
  Repo: useInterface<IRepo>(),
} as const;
`;

describe('A token read from an as const object, end to end', () => {
  it('fails the Vite build on an unregistered member', async () => {
    const outcome = await executeFixture(`${HEAD}
export const c = defineBuilderConfig({
  name: 'A',
  injections: [{ token: TOKENS.Logger, provider: ConsoleLogger }],
});
export function run() { return c.resolve(TOKENS.Repo); }
`);

    expect(outcome.phase).toBe('build');
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic : '';
    expect(diagnostic).toContain('NEO_MISSING_PROVIDER');
    expect(diagnostic).toContain('IRepo');
    expect(diagnostic).not.toContain('ILogger');
  }, TIMEOUT);

  it('resolves the registered member at run time', async () => {
    const outcome = await executeFixture(`${HEAD}
export const c = defineBuilderConfig({
  name: 'A',
  injections: [{ token: TOKENS.Logger, provider: ConsoleLogger }],
});
export async function run() {
  try {
    const first = c.resolve(TOKENS.Logger);
    return { name: first.name, same: c.resolve(TOKENS.Logger) === first };
  } finally {
    await c.destroy();
  }
}
`);

    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual({ name: 'console', same: true });
  }, TIMEOUT);

  it('resolves each of two members to its own provider', async () => {
    const outcome = await executeFixture(`${HEAD}
export const c = defineBuilderConfig({
  name: 'A',
  injections: [
    { token: TOKENS.Logger, provider: ConsoleLogger },
    { token: TOKENS.Repo, provider: SqlRepo },
  ],
});
// Two containers read one token object: each answers with its own provider.
export const other = defineBuilderConfig({
  name: 'B',
  injections: [{ token: TOKENS.Logger, provider: FileLogger }],
});
export async function run() {
  try {
    return {
      logger: c.resolve(TOKENS.Logger).name,
      repo: c.resolve(TOKENS.Repo).name,
      other: other.resolve(TOKENS.Logger).name,
    };
  } finally {
    await c.destroy();
    await other.destroy();
  }
}
`);

    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual({ logger: 'console', repo: 'sql', other: 'file' });
  }, TIMEOUT);

  it('injects a member into a constructor and a factory', async () => {
    const outcome = await executeFixture(`${HEAD}
class Service { constructor(readonly logger: ILogger) {} }
class Report { constructor(readonly logger: ILogger) {} }
export const c = defineBuilderConfig({
  name: 'A',
  injections: [
    { token: TOKENS.Logger, provider: ConsoleLogger },
    { token: Service },
    { token: Report, useFactory: true, dependencies: [TOKENS.Logger], provider: (ctx) => new Report(ctx.resolve(TOKENS.Logger)) },
  ],
});
export async function run() {
  try {
    const logger = c.resolve(TOKENS.Logger);
    return {
      service: c.resolve(Service).logger === logger,
      report: c.resolve(Report).logger === logger,
      name: logger.name,
    };
  } finally {
    await c.destroy();
  }
}
`);

    expect(outcome.phase).toBe('ok');
    expect(outcome.phase === 'ok' ? outcome.value : undefined).toEqual({ service: true, report: true, name: 'console' });
  }, TIMEOUT);
});
