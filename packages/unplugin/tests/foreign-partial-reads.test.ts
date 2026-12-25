import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

// The plugin imports the core from dist. These tests follow src, so a change of the generator is seen without a rebuild.
vi.mock('@djodjonx/neosyringe-core/generator', () => import('../../core/src/generator/index'));
vi.mock('@djodjonx/neosyringe-core/analyzer', () => import('../../core/src/analyzer/index'));
vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));
vi.mock('@djodjonx/neosyringe-core/app', () => import('../../core/src/app/index'));
import { rollup, type Plugin } from 'rollup';
import * as esbuild from 'esbuild';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import { neoSyringePlugin } from '../src/index';

// What a container reads of a partial written in another file: the bundle is built, then it runs. A name the generated
// code cannot import was left out with no error, and the bundle threw at the first resolve.

const HARNESS_PROJECT = fileURLToPath(new URL('../../../tests/e2e/fixtures/tsconfig.harness.json', import.meta.url));
const RUNTIME = fileURLToPath(new URL('../../neosyringe/dist/index.mjs', import.meta.url));

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => {
  vi.resetConfig();
});

const dirs: string[] = [];
afterEach(() => {
  TSContext.reset();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TYPES = `export interface Ids { next(): string }
export interface Logger { log(message: string): string }
export interface Config { url: string }
export interface Db { query(sql: string): string }
`;

/** A package as npm installs one: a declaration file, and a JavaScript file no import of the declaration file reaches. */
const PACKAGE = {
  'node_modules/fakedb/package.json': JSON.stringify({ name: 'fakedb', version: '1.0.0', type: 'module', types: './index.d.ts', exports: { '.': { types: './index.d.ts', default: './index.js' } } }),
  'node_modules/fakedb/index.d.ts': `export declare class Pool { readonly kind: string; }
export default class Redis { readonly kind: string; }
`,
  'node_modules/fakedb/index.js': `export class Pool { kind = 'pool'; }
export default class Redis { kind = 'redis'; }
`,
};

async function bundle(files: Record<string, string>, testOverrides: boolean): Promise<{ code: string; file: string }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'foreign-partial-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries({ 'package.json': JSON.stringify({ type: 'module' }), ...files })) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  const resolution: Plugin = {
    name: 'fixture-resolution',
    resolveId(source, importer) {
      if (source === '@djodjonx/neosyringe') return RUNTIME;
      if (!source.startsWith('.') || !importer) return importer && !path.isAbsolute(source) ? { id: source, external: true } : null;
      const absolute = path.resolve(path.dirname(importer), source);
      return [absolute, `${absolute}.ts`].find((candidate) => existsSync(candidate)) ?? null;
    },
  };
  const stripTypes: Plugin = {
    name: 'fixture-typescript',
    async transform(source, id) {
      if (!id.endsWith('.ts')) return null;
      return { code: (await esbuild.transform(source, { loader: 'ts', target: 'es2022', format: 'esm' })).code, map: null };
    },
  };
  const build = await rollup({
    input: path.join(dir, 'container.ts'),
    plugins: [resolution, neoSyringePlugin.rollup({ debug: false, testOverrides, project: HARNESS_PROJECT }), stripTypes],
    // A name nobody exports is a warning of the bundler, as in vite and esbuild: the run is what the test reads.
    onwarn() {},
  });
  try {
    const generated = await build.generate({ format: 'esm', inlineDynamicImports: true });
    const file = path.join(dir, 'bundle.mjs');
    writeFileSync(file, generated.output[0].code);
    return { code: generated.output[0].code, file };
  } finally {
    await build.close();
  }
}

/** What `run()` of the bundle answers, or the error it stops with. */
async function outcome(files: Record<string, string>, { testOverrides = false } = {}): Promise<string> {
  const { file } = await bundle(files, testOverrides);
  try {
    const loaded = await import(pathToFileURL(file).href) as { run: () => unknown };
    return String(await loaded.run());
  } catch (error: unknown) {
    return String(error);
  }
}

describe('a factory of a partial of another file reads what only that file can read', () => {
  const partial = (body: string): Record<string, string> => ({
    'types.ts': TYPES,
    'partial.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import type { Config, Db, Ids } from './types';
import { createHash } from 'node:crypto';
import { join as joined } from 'node:path';
const PREFIX = 'id:';
function helper(text: string): string { return PREFIX + text; }
${body}`,
  });
  const container = (run: string): Record<string, string> => ({
    'container.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { Config, Db, Ids } from './types';
import { part } from './partial';
export const container = defineBuilderConfig({ name: 'C', extends: [part], injections: [] });
export const run = async () => { ${run} };
`,
  });

  it('a node: import and a function the partial keeps to itself', async () => {
    expect(await outcome({
      ...partial(`export const part = definePartialConfig({ injections: [
  { token: useInterface<Ids>(), useFactory: true, dependencies: [], provider: () => ({ next: () => helper(joined('a', createHash('md5').digest('hex').slice(0, 4))) }) },
] });`),
      ...container('return container.resolve(useInterface<Ids>()).next();'),
    // The factory joins with the `node:path` of the platform it runs on.
    })).toBe(`id:${path.join('a', 'd41d')}`);
  });

  it('a named function, a function expression and an async factory, with their dependencies', async () => {
    expect(await outcome({
      ...partial(`function makeIds(): Ids { return { next: () => helper('named') }; }
export const part = definePartialConfig({ injections: [
  { token: useInterface<Ids>(), useFactory: true, dependencies: [], provider: makeIds },
  { token: useInterface<Config>(), useFactory: true, dependencies: [useInterface<Ids>()], provider: function (ctx) { return { url: helper(ctx.resolve(useInterface<Ids>()).next()) }; } },
  { token: useInterface<Db>(), useFactory: true, dependencies: [useInterface<Config>()],
    provider: async (ctx) => { const { url } = ctx.resolve(useInterface<Config>()); return { query: (sql) => helper(url + sql) }; } },
] });`),
      ...container('await container.initialize(); return container.resolve(useInterface<Db>()).query("?");'),
    })).toBe('id:id:id:named?');
  });

  it('two contributions of a multi token', async () => {
    expect(await outcome({
      ...partial(`export const part = definePartialConfig({ injections: [
  { token: useInterface<Ids>(), useFactory: true, multi: true, dependencies: [], provider: () => ({ next: () => helper('a') }) },
  { token: useInterface<Ids>(), useFactory: true, multi: true, dependencies: [], provider: () => ({ next: () => helper('b') }) },
] });`),
      ...container('return container.resolveAll(useInterface<Ids>()).map((ids) => ids.next()).join();'),
    })).toBe('id:a,id:b');
  });

  it('a partial that extends a partial of a third file, its factory and its value', async () => {
    const inner = partial(`export const inner = definePartialConfig({ injections: [
  { token: useInterface<Config>(), useValue: { url: helper('value') }, multi: true },
  { token: useInterface<Config>(), useFactory: true, dependencies: [], provider: () => ({ url: helper('factory') }), multi: true },
] });`);
    expect(await outcome({
      'types.ts': TYPES,
      'inner.ts': inner['partial.ts'],
      'partial.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
import { inner } from './inner';
export const part = definePartialConfig({ extends: [inner], injections: [] });
`,
      ...container('return container.resolveAll(useInterface<Config>()).map((config) => config.url).join();'),
    })).toBe('id:value,id:factory');
  });

  it('a partial reached through a namespace import', async () => {
    expect(await outcome({
      ...partial(`export const part = definePartialConfig({ injections: [
  { token: useInterface<Ids>(), useFactory: true, dependencies: [], provider: () => ({ next: () => helper('ns') }) },
] });`),
      'container.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { Ids } from './types';
import * as parts from './partial';
export const container = defineBuilderConfig({ name: 'C', extends: [parts.part], injections: [] });
export const run = () => container.resolve(useInterface<Ids>()).next();
`,
    })).toBe('id:ns');
  });

  it('a relative import() of a partial of another folder', async () => {
    expect(await outcome({
      'types.ts': TYPES,
      'db/lazy.ts': `export const connect = (url: string) => ({ query: (sql: string) => url + sql });\n`,
      'db/partial.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import type { Db } from '../types';
export const part = definePartialConfig({ injections: [
  { token: useInterface<Db>(), useFactory: true, dependencies: [], provider: async () => (await import('./lazy')).connect('lazy') },
] });
`,
      'container.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { Db } from './types';
import { part } from './db/partial';
export const container = defineBuilderConfig({ name: 'C', extends: [part], injections: [] });
export const run = async () => { await container.initialize(); return container.resolve(useInterface<Db>()).query('?'); };
`,
    })).toBe('lazy?');
  });

  it('an export written type is not a value the copy can import', async () => {
    expect(await outcome({
      ...partial(`class Box { text = helper('box'); }
export type { Box };
export const part = definePartialConfig({ injections: [
  { token: useInterface<Ids>(), useFactory: true, dependencies: [], provider: () => ({ next: () => new Box().text }) },
] });`),
      ...container('return container.resolve(useInterface<Ids>()).next();'),
    })).toBe('id:box');
  });

  it('a factory whose reads are all exported is still copied', async () => {
    const files = {
      'types.ts': TYPES,
      'partial.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import type { Ids } from './types';
export const shared = 'exported';
export const part = definePartialConfig({ injections: [
  { token: useInterface<Ids>(), useFactory: true, dependencies: [], provider: () => ({ next: () => shared }) },
] });
`,
      ...container('return container.resolve(useInterface<Ids>()).next();'),
    };
    expect(await outcome(files)).toBe('exported');
    expect((await bundle(files, false)).code).not.toContain('.provider');
  });
});

describe('a class of a partial of another file that generated code cannot import', () => {
  const PARTIAL = `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
import type { Config, Logger } from './types';
class Clock { now() { return 7; } }
class ConsoleLogger implements Logger {
  constructor(private readonly clock: Clock, private readonly config: Config) {}
  log(message: string) { return [this.clock.now(), this.config.url, message].join(' '); }
}
class Shown { constructor(readonly clock: Clock) {} text() { return 'shown ' + this.clock.now(); } }
export { Shown as Visible };
export const part = definePartialConfig({ injections: [
  { token: Clock },
  { token: useInterface<Config>(), useValue: { url: '/api' } },
  { token: useInterface<Logger>(), provider: ConsoleLogger },
  { token: Shown },
] });
`;
  const CONTAINER = (options: string): string => `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import type { Logger } from './types';
import { part, Visible } from './partial';
export const container = defineBuilderConfig({ name: 'C', extends: [part], injections: [], ${options} });
export const run = () => [container.resolve(useInterface<Logger>()).log('hi'), container.resolve(Visible).text()].join(' | ');
`;

  it('a provider, a token and a class exported under another name', async () => {
    expect(await outcome({ 'types.ts': TYPES, 'partial.ts': PARTIAL, 'container.ts': CONTAINER('') })).toBe('7 /api hi | shown 7');
  });

  it('the same in a closed container of the minimal profile', async () => {
    const closed = `optimization: { mode: 'closed', roots: [useInterface<Logger>(), Visible] }, runtime: { profile: 'minimal' }`;
    expect(await outcome({ 'types.ts': TYPES, 'partial.ts': PARTIAL, 'container.ts': CONTAINER(closed) })).toBe('7 /api hi | shown 7');
  });

  it('the same in a build with test overrides, one token replaced', async () => {
    const files = { 'types.ts': TYPES, 'partial.ts': PARTIAL, 'container.ts': CONTAINER('').replace(
      /export const run = .*/,
      `export const run = async () => {
  await container.override(Visible, () => ({ text: () => 'mock' }) as unknown as Visible);
  return [container.resolve(useInterface<Logger>()).log('hi'), container.resolve(Visible).text()].join(' | ');
};`,
    ) };
    expect(await outcome(files, { testOverrides: true })).toBe('7 /api hi | mock');
  });

  it('the classes of a package, named and default', async () => {
    expect(await outcome({
      ...PACKAGE,
      'partial.ts': `import { definePartialConfig } from '@djodjonx/neosyringe';
import Redis, { Pool } from 'fakedb';
export const part = definePartialConfig({ injections: [{ token: Pool }, { token: Redis }] });
`,
      'container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import Redis, { Pool } from 'fakedb';
import { part } from './partial';
class Repo { constructor(readonly pool: Pool, readonly redis: Redis) {} }
export const container = defineBuilderConfig({ name: 'C', extends: [part], injections: [{ token: Repo }] });
export const run = () => { const repo = container.resolve(Repo); return [repo.pool.kind, repo.redis.kind, container.resolve(Pool) === repo.pool, container.resolve(Redis) === repo.redis].join(); };
`,
    })).toBe('pool,redis,true,true');
  });
});

describe('a class of a package named outside a partial', () => {
  it('a default import and a namespace import, registered in the file of the container', async () => {
    expect(await outcome({
      ...PACKAGE,
      'container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import Redis from 'fakedb';
import * as db from 'fakedb';
export const container = defineBuilderConfig({ name: 'C', injections: [{ token: Redis }, { token: db.Pool }] });
export const run = () => [container.resolve(Redis).kind, container.resolve(db.Pool).kind].join();
`,
    })).toBe('redis,pool');
  });

  it('a class the parent container of another file registers', async () => {
    expect(await outcome({
      ...PACKAGE,
      'parent.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import Redis, { Pool } from 'fakedb';
class Shown { text = 'shown'; }
export { Shown as Visible };
export const parent = defineBuilderConfig({ name: 'P', injections: [{ token: Pool }, { token: Redis }, { token: Shown }] });
`,
      'repo.ts': `import type Redis from 'fakedb';
import type { Pool } from 'fakedb';
import type { Visible } from './parent';
export class Repo { constructor(readonly pool: Pool, readonly redis: Redis, readonly shown: Visible) {} }
`,
      'container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { parent } from './parent';
import { Repo } from './repo';
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [{ token: Repo }] });
export const run = () => { const repo = container.resolve(Repo); return [repo.pool.kind, repo.redis.kind, repo.shown.text].join(); };
`,
    })).toBe('pool,redis,shown');
  });

  it('a class the module of the parent gives as a type only is refused where the child takes it', async () => {
    const files = {
      'parent.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
class Secret { text = 'secret'; }
export type { Secret };
export const parent = defineBuilderConfig({ name: 'P', injections: [{ token: Secret }] });
`,
      'repo.ts': `import type { Secret } from './parent';
export class Repo { constructor(readonly secret: Secret) {} }
`,
      'container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { parent } from './parent';
import { Repo } from './repo';
export const container = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [{ token: Repo }] });
export const run = () => container.resolve(Repo).secret.text;
`,
    };
    type Refused = Error & { analysisErrors?: { code?: string; message: string; line: number; origin: { file: string } }[] };
    const failure = await bundle(files, false).then(() => undefined, (error: unknown) => error as Refused);
    const registration = files['container.ts'].split('\n').findIndex((line) => line.includes('{ token: Repo }'));
    expect(failure?.analysisErrors?.map((error) => ({ code: error.code, file: path.basename(error.origin.file), line: error.line })))
      .toEqual([{ code: 'NEO_TOKEN_UNSUPPORTED', file: 'container.ts', line: registration }]);
    expect(failure?.analysisErrors?.[0]?.message).toContain("NEO_TOKEN_UNSUPPORTED: constructor parameter 'secret' of 'Repo' takes 'Secret', a class of the parent container that generated code cannot import");
  });
});
