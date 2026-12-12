import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { EMITTERS, errorCode, loadSource, type Container, type Emitter } from '../helpers/t06-run';
import { emitCase } from '../helpers/t23-program';

/**
 * A factory the build does not flag async never yields a hidden promise. A native Promise throws
 * NEO_FACTORY_RETURNED_PROMISE; any other value, a thenable included, is returned unchanged. The factories read what
 * they answer from `globalThis.__syncPromise`, typed `any`, so the build sees a synchronous factory.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const CODE = 'NEO_FACTORY_RETURNED_PROMISE';
const SLOT = '__syncPromise';

interface Hooks {
  make: () => unknown;
  calls: number;
  context?: { resolve: (token: unknown) => unknown };
}

type Kind = 'parameterless' | 'context' | 'opaque' | 'multi' | 'transient' | 'singleton';
const KINDS: readonly Kind[] = ['parameterless', 'context', 'opaque', 'multi', 'transient', 'singleton'];

const STUB = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
declare const hook: () => any;
declare const made: (ctx: any) => any;
interface IClient { ping(): string }
interface IDep { n: number }
const client = useInterface<IClient>();
const dep = useInterface<IDep>();
`;

/** The prelude gives the copied factory text the names it calls. */
const PRELUDE = `
const hook = () => { const slot = globalThis as unknown as { ${SLOT}: { make: () => unknown; calls: number } }; slot.${SLOT}.calls += 1; return slot.${SLOT}.make(); };
const made = (ctx: unknown) => { (globalThis as unknown as { ${SLOT}: { context: unknown } }).${SLOT}.context = ctx; return hook(); };
`;

function registration(kind: Kind): string {
  switch (kind) {
    case 'parameterless':
    case 'singleton':
      return '{ token: client, useFactory: true, dependencies: [], provider: () => hook() }';
    case 'transient':
      return "{ token: client, useFactory: true, lifecycle: 'transient', dependencies: [], provider: () => hook() }";
    case 'multi':
      return '{ token: client, useFactory: true, multi: true, dependencies: [], provider: () => hook() }';
    case 'context':
      return `{ token: dep, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }, { token: client, useFactory: true, dependencies: [dep], provider: (ctx) => {
        (globalThis as unknown as { ${SLOT}: { context: unknown } }).${SLOT}.context = ctx;
        ctx.resolve(dep);
        return hook();
      } }`;
    case 'opaque':
      return '{ token: client, useFactory: true, provider: made }';
  }
}

function sourceOf(kind: Kind): string {
  return `${STUB}
export const box = defineBuilderConfig({
  name: 'SyncPromise',
  injections: [${registration(kind)}],
});
`;
}

const opened: Container[] = [];

afterEach(async () => {
  for (const container of opened.splice(0).reverse()) await container.destroy().catch(() => undefined);
  Reflect.deleteProperty(globalThis, SLOT);
});

function install(make: () => unknown): Hooks {
  const hooks: Hooks = { make, calls: 0 };
  Reflect.set(globalThis, SLOT, hooks);
  return hooks;
}

function open(kind: Kind, emitter: Emitter): { box: Container; token: string } {
  const loaded = loadSource(sourceOf(kind), kind === 'opaque' ? { validation: 'compatible' } : {});
  const graph = loaded.graph('box');
  // The copied factory text names `dep`: bind it to the token id of the graph.
  const prelude = kind === 'context' ? `${PRELUDE}\nconst dep = ${JSON.stringify(loaded.token(graph, 'IDep'))};` : PRELUDE;
  const built = loaded.open('box', { emitter, prelude });
  opened.push(built.container);
  return { box: built.container, token: loaded.token(built.graph, 'IClient') };
}

/** `resolve`, or `resolveAll` and its first item for a multi registration. */
function read(box: Container, token: string, kind: Kind): unknown {
  if (kind !== 'multi') return box.resolve(token);
  const all = Reflect.get(box, 'resolveAll') as (token: unknown) => unknown[];
  return Reflect.apply(all, box, [token])[0];
}

function thrown(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('a sync factory that answers a native promise is refused', () => {
  for (const emitter of EMITTERS) {
    for (const kind of KINDS) {
      it(`S1 a sync factory returning a promise throws NEO_FACTORY_RETURNED_PROMISE naming the token (${emitter}, ${kind})`, () => {
        install(() => Promise.resolve({ ping: () => 'pong' }));
        const { box, token } = open(kind, emitter);
        const error = thrown(() => read(box, token, kind));
        expect(errorCode(error)).toBe(CODE);
        expect((error as Error).message).toContain('IClient');
      });
    }
  }
});

describe('an eager sync singleton that answers a promise fails the initialization', () => {
  const eagerSource = (mixed: boolean): string => `${STUB}
interface IOther { n: number }
const other = useInterface<IOther>();
export const box = defineBuilderConfig({
  name: 'EagerSyncPromise',
  optimization: { mode: 'closed', roots: [client${mixed ? ', other' : ''}], eager: [client] },
  injections: [
    { token: client, useFactory: true, dependencies: [], provider: () => hook() },
    ${mixed ? "{ token: other, useFactory: true, dependencies: [], provider: async () => ({ n: 1 }) }," : ''}
  ],
});
`;
  for (const emitter of EMITTERS) {
    for (const mixed of [false, true]) {
      it(`S2 an eager sync singleton returning a promise rejects initialize, sync container and mixed container (${emitter}, ${mixed ? 'mixed' : 'sync'})`, async () => {
        install(() => Promise.resolve({ ping: () => 'pong' }));
        const built = loadSource(eagerSource(mixed)).open('box', { emitter, prelude: PRELUDE });
        opened.push(built.container);
        const failure = await built.container.initialize().then(() => undefined, (error: unknown) => error);
        expect(errorCode(failure)).toBe(CODE);
        expect((failure as Error).message).toContain('IClient');
      });
    }
  }
});

describe('a refused promise leaves nothing behind', () => {
  for (const emitter of EMITTERS) {
    for (const kind of ['context', 'opaque', 'singleton'] as const) {
      it(`S3 a second resolve throws again and the context is expired first (${emitter}, ${kind})`, () => {
        const hooks = install(() => Promise.resolve({ ping: () => 'pong' }));
        const { box, token } = open(kind, emitter);
        expect(errorCode(thrown(() => box.resolve(token)))).toBe(CODE);
        expect(errorCode(thrown(() => box.resolve(token)))).toBe(CODE);
        // Nothing was stored: the factory ran for each resolve.
        expect(hooks.calls).toBe(2);
        if (hooks.context !== undefined) {
          const late = hooks.context;
          expect(errorCode(thrown(() => late.resolve(token)))).toBe('NEO_FACTORY_CONTEXT_EXPIRED');
        }
      });
    }
  }
});

describe('a thenable that is not a promise is the service', () => {
  for (const emitter of EMITTERS) {
    for (const kind of KINDS) {
      it(`S4 a thenable from a sync factory is the exact instance on M (see A1) and a class token (${emitter}, ${kind})`, () => {
        let thenCalls = 0;
        const thenable = { then: (): void => { thenCalls += 1; } };
        install(() => thenable);
        const { box, token } = open(kind, emitter);
        expect(read(box, token, kind)).toBe(thenable);
        expect(thenCalls).toBe(0);
        if (kind === 'singleton' || kind === 'parameterless' || kind === 'context' || kind === 'opaque') {
          expect(box.resolve(token)).toBe(thenable);
          expect(thenCalls).toBe(0);
        }
      });
    }

    it(`S4 a thenable from a sync factory is the exact instance on M (see A1) and a class token (${emitter}, class token)`, () => {
      const source = `${STUB}
export class Query { where = 'x'; then(done: (v: string) => void): void { done('rows'); } }
export const box = defineBuilderConfig({ name: 'ClassThenable', injections: [{ token: Query }] });
`;
      class Query { where = 'x'; then(done: (v: string) => void): void { done('rows'); } }
      const code = emitCase({ name: 'class thenable', profile: 'full', source, testOverrides: false, parent: false }, emitter).outputs[0]?.code ?? '';
      const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
      const record: { exports: Record<string, Container | undefined> } = { exports: {} };
      new Function('module', 'exports', 'require', js)(record, record.exports, () => ({ Query }));
      const box = record.exports.box;
      if (box === undefined) throw new Error('generated module did not export box');
      opened.push(box);
      const value = box.resolve(Query);
      expect(value).toBeInstanceOf(Query);
      expect(value).not.toBeInstanceOf(Promise);
    });
  }
});

describe('a factory the build flags async is still awaited', () => {
  const asyncSource = (provider: string): string => `${STUB}
declare class Query { where: string; then(done: (v: string) => void): void }
export const box = defineBuilderConfig({
  name: 'AsyncControl',
  injections: [{ token: client, useFactory: true, dependencies: [], provider: ${provider} }],
});
`;
  const CASES: ReadonlyArray<{ name: string; provider: string; expected: unknown }> = [
    { name: 'async', provider: 'async () => hook()', expected: 'pong' },
    { name: 'Promise<T>', provider: '(): Promise<IClient> => hook()', expected: 'pong' },
    { name: 'async thenable', provider: 'async (): Promise<Query> => hook()', expected: 'rows' },
    { name: 'sync thenable', provider: '(): Query => hook()', expected: 'same' },
  ];
  for (const emitter of EMITTERS) {
    for (const item of CASES) {
      it(`S6 async, Promise<T> and async thenable factories resolve awaited, a sync thenable stays as is (${emitter}, ${item.name})`, async () => {
        const answer = item.name.endsWith('thenable')
          ? { then: (done: (value: string) => void): void => done('rows') }
          : { ping: () => 'pong' };
        install(() => (item.name === 'sync thenable' ? answer : Promise.resolve(answer)));
        const loaded = loadSource(asyncSource(item.provider));
        const built = loaded.open('box', { emitter, prelude: PRELUDE });
        opened.push(built.container);
        await built.container.initialize();
        const value = built.container.resolve(loaded.token(built.graph, 'IClient'));
        if (item.expected === 'same') expect(value).toBe(answer);
        else if (item.expected === 'pong') expect((value as { ping: () => string }).ping()).toBe('pong');
        else expect(value).toBe('rows');
      });
    }
  }
});

describe('the docs and the public type', () => {
  it('S5 the docs list the code and define a thenable service', () => {
    const text = (file: string): string => readFileSync(path.join(root, file), 'utf8');
    const errors = text('docs/api/errors.md');
    // Part 3 of #185: the error reference has one H2 per code, `## NEO_FACTORY_RETURNED_PROMISE` holds the run time rule.
    const from = errors.search(new RegExp(`^## ${CODE}\\b`, 'm'));
    expect(from, `docs/api/errors.md has an H2 for ${CODE}`).toBeGreaterThanOrEqual(0);
    const runtime = errors.slice(from, errors.indexOf('\n## ', from + 1));
    expect(runtime).toContain(CODE);
    for (const file of ['docs/api/types.md', 'packages/neosyringe/src/types.ts']) {
      expect(text(file), file).not.toContain('`initialize()` unwraps the promise');
      expect(text(file), file).toMatch(/only a factory the build flags async/i);
    }
    // #182: the rule of the thenable service moved from async-factories.md to the error reference, under its own heading.
    expect(errors).toMatch(/^### Thenable services/m);
    expect(errors.slice(errors.indexOf('### Thenable services'))).toMatch(/thenable service/i);
  });
});
