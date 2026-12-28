/**
 * An application of several files as a Node ESM project writes it: relative imports with `.js`, a partial in a folder of its own that
 * keeps functions, constants, types and classes to itself, a parent container in another file and an old container behind
 * `declareContainerTokens`. It is compiled by the compiler of the test, then run with node.
 */
export const ESM_PROJECT: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({ name: 'esm-project', private: true, type: 'module' }),
  // The two members of `node:crypto` the project reads: the workspace has no `@types/node`.
  'src/node.d.ts': `declare module 'node:crypto' {
  export interface Hash { update(text: string): Hash; digest(encoding: 'hex'): string }
  export function createHash(algorithm: string): Hash;
}
`,
  'src/types.ts': `export interface Ids { next(): string }
export interface Config { readonly url: string }
export interface Logger { log(message: string): string }
export interface Plugin { readonly name: string }
export interface Db { query(sql: string): string }
export interface Summary { readonly text: string }
`,
  'src/ids/clock.ts': `export class Clock { constructor(readonly port?: number) {} now(): number { return 7; } }
`,
  'src/ids/lazy.ts': `export function connect(url: string): { query(sql: string): string } { return { query: (sql) => url + ':' + sql }; }
`,
  'src/ids/ids.partial.ts': `import { definePartialConfig, useInterface, useProperty } from '@djodjonx/neosyringe';
import { createHash, type Hash } from 'node:crypto';
import { Clock } from './clock.js';
import type { Config, Db, Ids, Logger, Plugin, Summary } from '../types.js';

interface Local { readonly size: number }
const PREFIX = 'id-';
function helper(value: string): string { return PREFIX + value; }
function makeIds(): Ids {
  const hash: Hash = createHash('md5');
  return { next: () => helper(hash.update('a').digest('hex').slice(0, 4)) };
}

class ConsoleLogger implements Logger {
  constructor(private readonly clock: Clock, private readonly config: Config) {}
  log(message: string): string { return [this.clock.now(), this.config.url, message].join(' '); }
}
class Hidden { readonly tag = 'hidden'; constructor(readonly clock: Clock) {} }
class Shown { constructor(readonly hidden: Hidden) {} }
export { Shown as Visible };
class PluginA implements Plugin { readonly name = 'a'; }

const PORT = useProperty<number>(Clock, 'port');

export const idsPartial = definePartialConfig({
  injections: [
    { token: useInterface<Ids>(), useFactory: true, dependencies: [], provider: makeIds },
    { token: useInterface<Config>(), useValue: { url: '/api' } },
    { token: Clock },
    { token: useInterface<Logger>(), provider: ConsoleLogger },
    { token: Hidden },
    { token: Shown },
    { token: useInterface<Plugin>(), provider: PluginA, multi: true },
    { token: useInterface<Plugin>(), useFactory: true, multi: true, dependencies: [], provider: () => ({ name: helper('b') }) },
    { token: useInterface<Db>(), useFactory: true, dependencies: [useInterface<Config>()],
      provider: async (ctx) => (await import('./lazy.js')).connect(ctx.resolve(useInterface<Config>()).url) },
    { token: PORT, useFactory: true, dependencies: [], provider: () => PREFIX.length },
    { token: useInterface<Summary>(), useFactory: true,
      dependencies: [useInterface<Logger>(), Hidden, PORT, { all: useInterface<Plugin>() }],
      provider: function (ctx) {
        const local: Local = { size: ctx.resolve(PORT) };
        const names = ctx.resolveAll(useInterface<Plugin>()).map((plugin) => plugin.name).join('+');
        return { text: helper([ctx.resolve(useInterface<Logger>()).log('hi'), ctx.resolve(Hidden).tag, local.size, names].join(' ')) };
      } },
  ],
});
`,
  'src/greeter.ts': `import type { Db, Ids, Summary } from './types.js';
import type { Visible } from './ids/ids.partial.js';
export class Greeter {
  constructor(private readonly ids: Ids, private readonly db: Db, private readonly summary: Summary, private readonly visible: Visible) {}
  hello(): string { return [this.ids.next(), this.db.query('q'), this.summary.text, this.visible.hidden.tag].join(' | '); }
}
`,
  'src/container.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { Greeter } from './greeter.js';
import { idsPartial } from './ids/ids.partial.js';
export const container = defineBuilderConfig({ name: 'App', extends: [idsPartial], injections: [{ token: Greeter }] });
`,
  'src/auth.ts': `export class AuthService { valid(token: string): boolean { return token === 'ok'; } }
`,
  'src/old.ts': `import { declareContainerTokens } from '@djodjonx/neosyringe';
import { AuthService } from './auth.js';
const auth = new AuthService();
export const old = declareContainerTokens<{ AuthService: AuthService }>({ resolve: (token: unknown) => token === AuthService ? auth : undefined });
`,
  'src/session.ts': `import type { AuthService } from './auth.js';
export class Session { constructor(readonly auth: AuthService) {} }
`,
  'src/bridge.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { old } from './old.js';
import { Session } from './session.js';
export const bridge = defineBuilderConfig({ name: 'Bridge', useContainer: old, injections: [{ token: Session }] });
`,
  'src/job.ts': `import type { Clock } from './ids/clock.js';
import type { Config } from './types.js';
export class Job { constructor(readonly clock: Clock, readonly config: Config) {} }
`,
  'src/jobs.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { container } from './container.js';
import { Job } from './job.js';
export const jobs = defineBuilderConfig({ name: 'Jobs', useContainer: container, injections: [{ token: Job }] });
`,
  'src/main.ts': `import { container } from './container.js';
import { Greeter } from './greeter.js';
import { bridge } from './bridge.js';
import { Session } from './session.js';
import { jobs } from './jobs.js';
import { Job } from './job.js';
await container.initialize();
await jobs.initialize();
const job = jobs.resolve(Job);
console.log(container.resolve(Greeter).hello(), '/', bridge.resolve(Session).auth.valid('ok'), '/', job.clock.now(), job.config.url);
`,
};

/** What `node dist/main.js` prints. */
export const ESM_OUTPUT = 'id-0cc1 | /api:q | id-7 /api hi hidden 3 a+id-b | hidden / true / 7 /api\n';

/** The options of the project, with every strict flag a project can add on top of `strict`. */
export const ESM_OPTIONS: Readonly<Record<string, unknown>> = {
  target: 'ES2022',
  module: 'NodeNext',
  moduleResolution: 'NodeNext',
  rootDir: 'src',
  outDir: 'dist',
  declaration: true,
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noPropertyAccessFromIndexSignature: true,
  noImplicitOverride: true,
  verbatimModuleSyntax: true,
  types: [],
};
