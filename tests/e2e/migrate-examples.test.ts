import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';
import { bundleApp, runBundle } from './helpers/t21-bundle';

// #183 part 2: the examples of "Migrate from another DI library" build with the real plugin and run with the real
// tsyringe and the real InversifyJS. No mock of either container. Needs a fresh `pnpm build` (executeFixture checks it).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const examplesDir = path.join(repoRoot, 'examples/migrate');
const PAGE = 'docs/guide/migrate-from-other-di.md';
/** The libraries as the harness loads them: the same module instance the generated code reads. */
const harnessRequire = createRequire(path.join(repoRoot, 'packages/neosyringe/package.json'));

function example(file: string): string {
  const full = path.join(examplesDir, file);
  expect(existsSync(full), `missing examples/migrate/${file}`).toBe(true);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

function page(): string {
  const full = path.join(repoRoot, PAGE);
  expect(existsSync(full), `missing ${PAGE}`).toBe(true);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

async function run(file: string): Promise<unknown> {
  const outcome = await executeFixture(example(file), { validation: 'strict' });
  expect(outcome, `${file}: ${JSON.stringify(outcome)}`).toMatchObject({ phase: 'ok', transformed: true });
  return outcome.phase === 'ok' ? outcome.value : undefined;
}

/** Only the guard that the example file is the one the page shows. */
function pageIncludes(file: string): void {
  expect(page()).toContain(`<<< @/../examples/migrate/${file}`);
}

function docsExamplesScript(): string {
  const manifest = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  return manifest.scripts['docs:examples'] ?? '';
}

afterEach(() => {
  harnessRequire('reflect-metadata');
  const { container } = harnessRequire('tsyringe') as { container: { reset(): void } };
  container.reset();
});

describe('the migrate examples', () => {
  it('the tsyringe example builds and resolves legacy and NeoSyringe services together', async () => {
    expect(docsExamplesScript()).toContain('tests/e2e/migrate-examples.test.ts');
    pageIncludes('tsyringe/container.ts');
    const source = example('tsyringe/container.ts');
    // The declaration is a constant, and the tokens come from the real tsyringe container.
    expect(source).toMatch(/^const \w+ = declareContainerTokens</m);
    expect(source).not.toMatch(/useContainer: declareContainerTokens/);
    expect(source).toContain("from 'tsyringe'");

    // `resolve(LegacyClass)` returns the tsyringe instance; a NeoSyringe service gets one through a factory.
    expect(await run('tsyringe/container.ts')).toEqual({
      validToken: true,
      wrongToken: false,
      sameInstance: true,
      sameInService: true,
      greeting: 'console: hello John',
    });
  });

  // One build per case: the first build of the file also pays the first load of the plugin.
  it('the tsyringe phases example runs the four phases of the migration strategy', async () => {
    pageIncludes('tsyringe/phases.ts');
    expect(await run('tsyringe/phases.ts')).toEqual({
      phase1: true,
      phase2: true,
      phase3Moved: true,
      phase3Legacy: true,
      phase4: 'ServiceB',
    });
  });

  it('the InversifyJS example builds and resolves legacy and NeoSyringe services together', async () => {
    pageIncludes('inversify/container.ts');
    const source = example('inversify/container.ts');
    expect(source).toMatch(/^const \w+ = declareContainerTokens</m);
    expect(source).not.toMatch(/useContainer: declareContainerTokens/);
    expect(source).toContain("from 'inversify'");

    expect(await run('inversify/container.ts')).toEqual({
      sameInstance: true,
      sameInService: true,
      rows: ['rows for orders'],
      report: 'rows for select * from orders',
    });
  });
});

// #469: a declared class is handed to the old container as itself. NeoSyringe borrows the instance: it never closes it.

/** A real tsyringe container that owns one disposable class. */
const TSYRINGE_OLD = `
import 'reflect-metadata';
import { container as old } from 'tsyringe';
import { declareContainerTokens, defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

class Session {
  closed = 0;
  dispose(): void { this.closed += 1; }
}
old.registerSingleton(Session);
const legacy = declareContainerTokens<{ Session: Session }>(old);
`;

/** The value `run()` of a fixture answers. A build or run failure fails on the outcome, which names it. */
async function answer(source: string): Promise<unknown> {
  const outcome = await executeFixture(source, { validation: 'strict' });
  expect(outcome, JSON.stringify(outcome)).toMatchObject({ phase: 'ok', transformed: true });
  return outcome.phase === 'ok' ? outcome.value : undefined;
}

describe('a declared class of the old container', () => {
  it('tsyringe: two services', async () => {
    expect(await answer(`${TSYRINGE_OLD}
      class Login { constructor(readonly session: Session) {} }
      class Audit { constructor(readonly session: Session) {} }
      export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: Login }, { token: Audit }] });
      export async function run() {
        const login = app.resolve(Login).session === old.resolve(Session);
        const audit = app.resolve(Audit).session === old.resolve(Session);
        await app.destroy();
        return { login, audit, closed: old.resolve(Session).closed };
      }
    `)).toEqual({ login: true, audit: true, closed: 0 });
  });

  it('InversifyJS constructor', async () => {
    expect(await answer(`
      import 'reflect-metadata';
      import { Container } from 'inversify';
      import { declareContainerTokens, defineBuilderConfig } from '@djodjonx/neosyringe';

      class Session {
        closed = 0;
        dispose(): void { this.closed += 1; }
      }
      const old = new Container();
      old.bind(Session).toSelf().inSingletonScope();
      const legacy = declareContainerTokens<{ Session: Session }>({ resolve: (token: new () => unknown) => old.get(token) });

      class Login { constructor(readonly session: Session) {} }
      class Audit { constructor(readonly session: Session) {} }
      export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: Login }, { token: Audit }] });
      export async function run() {
        const login = app.resolve(Login).session === old.get(Session);
        const audit = app.resolve(Audit).session === old.get(Session);
        await app.destroy();
        return { login, audit, closed: old.get(Session).closed };
      }
    `)).toEqual({ login: true, audit: true, closed: 0 });
  });

  it('factory dependency', async () => {
    expect(await answer(`${TSYRINGE_OLD}
      interface Report { session: Session }
      export const app = defineBuilderConfig({ useContainer: legacy, injections: [
        { token: useInterface<Report>(), useFactory: true, dependencies: [Session], provider: (ctx) => ({ session: ctx.resolve(Session) }) },
      ] });
      export async function run() {
        const same = app.resolve(useInterface<Report>()).session === old.resolve(Session);
        await app.destroy();
        return { same, closed: old.resolve(Session).closed };
      }
    `)).toEqual({ same: true, closed: 0 });
  });

  it('alias', async () => {
    expect(await answer(`${TSYRINGE_OLD}
      interface Closable { dispose(): void }
      class Login { constructor(readonly session: Closable) {} }
      export const app = defineBuilderConfig({ useContainer: legacy, injections: [
        { token: useInterface<Closable>(), useExisting: Session },
        { token: Login },
      ] });
      export async function run() {
        const read = app.resolve(useInterface<Closable>()) === old.resolve(Session);
        const taken = app.resolve(Login).session === old.resolve(Session);
        await app.destroy();
        return { read, taken, closed: old.resolve(Session).closed };
      }
    `)).toEqual({ read: true, taken: true, closed: 0 });
  });

  it('bridging parent', async () => {
    expect(await answer(`${TSYRINGE_OLD}
      class Login { constructor(readonly session: Session) {} }
      export const bridge = defineBuilderConfig({ name: 'Bridge', useContainer: legacy, injections: [] });
      export const app = defineBuilderConfig({ name: 'App', useContainer: bridge, injections: [{ token: Login }] });
      export async function run() {
        const same = app.resolve(Login).session === old.resolve(Session);
        await app.destroy();
        await bridge.destroy();
        return { same, closed: old.resolve(Session).closed };
      }
    `)).toEqual({ same: true, closed: 0 });
  });

  it('package d.ts class', async () => {
    // The class is declared in an internal .d.ts that the entry re-exports: the output has to import `oldlib`.
    const bundle = await bundleApp({
      'node_modules/oldlib/package.json': JSON.stringify({ name: 'oldlib', version: '1.0.0', main: 'index.js', types: 'index.d.ts' }),
      'node_modules/oldlib/dist/mailer.js': 'exports.Mailer = class Mailer { closed = 0; dispose() { this.closed += 1; } };\n',
      'node_modules/oldlib/dist/mailer.d.ts': 'export declare class Mailer { closed: number; dispose(): void; }\n',
      'node_modules/oldlib/index.js': `
        const { Mailer } = require('./dist/mailer');
        const held = new Mailer();
        exports.Mailer = Mailer;
        exports.old = { resolve: (token) => (token === Mailer ? held : { unknownToken: String(token) }) };
      `,
      'node_modules/oldlib/index.d.ts': `
        export { Mailer } from './dist/mailer';
        export declare const old: { resolve(token: unknown): unknown };
      `,
      'app.ts': `
        import { declareContainerTokens, defineBuilderConfig } from '@djodjonx/neosyringe';
        import { Mailer, old } from 'oldlib';

        const legacy = declareContainerTokens<{ Mailer: Mailer }>(old);
        class Newsletter { constructor(readonly mailer: Mailer) {} }
        export const app = defineBuilderConfig({ useContainer: legacy, injections: [{ token: Newsletter }] });
        export async function run() {
          const same = app.resolve(Newsletter).mailer === old.resolve(Mailer);
          await app.destroy();
          return { same, closed: (old.resolve(Mailer) as Mailer).closed };
        }
      `,
    });
    expect(await runBundle(bundle.code)).toEqual({ same: true, closed: 0 });
  });
});
