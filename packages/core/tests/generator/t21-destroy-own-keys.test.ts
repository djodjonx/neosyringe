import { describe, expect, it } from 'vitest';
import {
  MATRIX,
  buildCell,
  call,
  capabilitySymbol,
  destroyFailure,
  errorsOf,
  label,
  messages,
  readKey,
  withCell,
  type Cell,
  type Env,
  type Parts,
} from '../helpers/t21-build';
import { createScope } from '../helpers/e18-build';

/**
 * Part of #241. The first `destroy()` used to add two own properties (`_neoAt`, `_neoMissed`) to the generated container,
 * which changed its shape and made `destroy` 1.5x to 2.2x slower. The key being disposed and the keys that failed live in
 * locals and arguments of the disposal block now. The tests build real containers (both emitters, full and minimal, open
 * and closed, observed or not), run `destroy()`, and compare `Reflect.ownKeys` before and after. Containers are reached
 * through `Reflect` on `unknown`.
 */

const TIMEOUT = 120_000;

/** Every cell of the matrix, with the container observed (topic 22) or not: the slot text differs between the two. */
const CELLS: ReadonlyArray<{ cell: Cell; observation: boolean }> = MATRIX.flatMap((cell) =>
  [false, true].map((observation) => ({ cell, observation })),
);

function title(entry: { cell: Cell; observation: boolean }): string {
  return `${label(entry.cell)}, observation ${entry.observation ? 'on' : 'off'}`;
}

/** The own keys of `owner` (strings and symbols), in the order the engine lists them. */
function keysOf(owner: unknown): Array<string | symbol> {
  if (typeof owner !== 'object' || owner === null) throw new Error('not an object');
  return Reflect.ownKeys(owner);
}

function objectOf(value: unknown, what: string): object {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} is not an object`);
  return value;
}

/** `Warm` makes the container async: its factory is async, so the container is initialized before it resolves. */
function withWarm(parts: Parts, async: boolean): Parts {
  if (!async) return parts;
  return {
    declarations: `interface IWarm { name: string }
const warm = useInterface<IWarm>();
${parts.declarations ?? ''}`,
    injections: `{ token: warm, useFactory: true, dependencies: [], provider: async () => ({ name: 'warm' }) },
    ${parts.injections}`,
    roots: parts.roots === undefined ? undefined : parts.roots.replace(/\]$/, ', warm]'),
  };
}

async function ready(env: Env, async: boolean): Promise<void> {
  if (async) await call(env.box, 'initialize');
}

function resolveAll(env: Env, names: readonly string[]): void {
  for (const name of names) env.read(env.token(name));
}

/** A destroy that fails is closed again: the second call is the one that settles. */
async function release(owner: unknown): Promise<void> {
  try {
    await call(owner, 'destroy');
  } catch {
    // A rejection here is the test's own failure scenario, already asserted.
  }
}

const SHAPES: readonly boolean[] = [false, true];

const NONE: Parts = {
  declarations: 'export class Plain { readonly value = 1; }',
  injections: '{ token: Plain },',
  roots: '[Plain]',
};

const ONE: Parts = {
  declarations: "export class One { dispose(): void { log('one'); } }",
  injections: '{ token: One },',
  roots: '[One]',
};

const MANY: Parts = {
  declarations: `
export class SyncA { dispose(): void { log('a'); } }
export class SyncB { dispose(): void { log('b'); } }
export class AsyncC { async dispose(): Promise<void> { await Promise.resolve(); log('c'); } }
export class AsyncD { async [Symbol.asyncDispose](): Promise<void> { await Promise.resolve(); log('d'); } }
export class SyncE { [Symbol.dispose](): void { log('e'); } }
export class SyncF { dispose(): void { log('f'); } }
`,
  injections: '{ token: SyncA }, { token: SyncB }, { token: AsyncC }, { token: AsyncD }, { token: SyncE }, { token: SyncF },',
  roots: '[SyncA, SyncB, AsyncC, AsyncD, SyncE, SyncF]',
};

const MANY_NAMES = ['SyncA', 'SyncB', 'AsyncC', 'AsyncD', 'SyncE', 'SyncF'];

describe('destroy leaves the own keys of the container as they were', () => {
  it('destroy adds no own key: no, one and many disposable services, sync and async disposer', async () => {
    const scenarios: ReadonlyArray<{ name: string; parts: Parts; names: readonly string[]; logged: readonly string[] }> = [
      { name: 'no service', parts: NONE, names: ['Plain'], logged: [] },
      { name: 'one service', parts: ONE, names: ['One'], logged: ['one'] },
      { name: 'many services', parts: MANY, names: MANY_NAMES, logged: ['a', 'b', 'c', 'd', 'e', 'f'] },
    ];
    for (const entry of CELLS) {
      for (const scenario of scenarios) {
        for (const async of SHAPES) {
          const context = `${scenario.name}, ${async ? 'async' : 'sync'} graph, ${title(entry)}`;
          await withCell(
            entry.cell,
            withWarm(scenario.parts, async),
            async (env) => {
              if (scenario.name === 'many services') capabilitySymbol(env.built, 'AsyncD');
              await ready(env, async);
              resolveAll(env, scenario.names);
              const before = keysOf(env.box);
              expect(await destroyFailure(env.box), context).toBeUndefined();
              expect(env.log().slice().sort(), `${context}: every disposer ran`).toEqual([...scenario.logged].sort());
              expect(keysOf(env.box), `${context}: the own keys after destroy()`).toEqual(before);
            },
            { observation: entry.observation },
          );
        }
      }
    }
  }, TIMEOUT);

  it('destroy adds no own key: a failing disposer, a late slot named in the message and a second destroy', async () => {
    const failing: Parts = {
      declarations: `
export class BoomA { dispose(): void { throw new Error('thrown'); } }
export class BoomB { dispose(): Promise<void> { return Promise.reject(new Error('rejected')); } }
export class Fine { dispose(): void { log('fine'); } }
`,
      injections: '{ token: BoomA }, { token: BoomB }, { token: Fine },',
      roots: '[BoomA, BoomB, Fine]',
    };
    const late: Parts = {
      declarations: `
export class Dep { dispose(): void { log('dispose:Dep'); } }
export class Late {
  constructor(readonly dep: Dep) {}
  async [Symbol.asyncDispose](): Promise<void> { await Promise.resolve(); throw new Error('late refused'); }
}
`,
      injections: '{ token: Late }, { token: Dep },',
      roots: '[Late, Dep]',
    };
    for (const entry of CELLS) {
      for (const async of SHAPES) {
        const context = `${async ? 'async' : 'sync'} graph, ${title(entry)}`;
        await withCell(
          entry.cell,
          withWarm(failing, async),
          async (env) => {
            await ready(env, async);
            resolveAll(env, ['BoomA', 'BoomB', 'Fine']);
            const before = keysOf(env.box);
            const rejected = await destroyFailure(env.box);
            expect(rejected, `${context}: destroy rejects`).toBeInstanceOf(AggregateError);
            expect(messages(errorsOf(rejected)), `${context}: the raw failures`).toEqual(['thrown', 'rejected']);
            expect(readKey(rejected, 'message'), `${context}: the message names the tokens`).toBe('[T21] disposal failed: BoomA, BoomB');
            expect(keysOf(env.box), `${context}: the own keys after a failed destroy()`).toEqual(before);
            await release(env.box);
            expect(keysOf(env.box), `${context}: the own keys after a second destroy()`).toEqual(before);
          },
          { observation: entry.observation },
        );
        await withCell(
          entry.cell,
          withWarm(late, async),
          async (env) => {
            capabilitySymbol(env.built, 'Late');
            await ready(env, async);
            resolveAll(env, ['Late', 'Dep']);
            const before = keysOf(env.box);
            const rejected = await destroyFailure(env.box);
            expect(rejected, `${context}: a late slot rejects destroy`).toBeInstanceOf(AggregateError);
            expect(readKey(rejected, 'message'), `${context}: the late slot is named`).toBe('[T21] disposal failed: Late');
            expect(env.log(), `${context}: the dependency is still disposed`).toEqual(['dispose:Dep']);
            expect(keysOf(env.box), `${context}: the own keys after a late failure`).toEqual(before);
            await release(env.box);
            expect(keysOf(env.box), `${context}: the own keys after a second destroy()`).toEqual(before);
          },
          { observation: entry.observation },
        );
      }
    }
  }, TIMEOUT);

  it('destroy adds no own key: a scope and its parent each keep their own keys, two containers', async () => {
    const parts: Parts = {
      declarations: `
export class ScopeA { dispose(): void { throw new Error('scope-a'); } }
export class ScopeB { dispose(): Promise<void> { return Promise.reject(new Error('scope-b')); } }
export class ScopeFine { dispose(): void { log('fine'); } }
`,
      injections: '{ token: ScopeA }, { token: ScopeB }, { token: ScopeFine },',
      roots: '[ScopeA, ScopeB, ScopeFine]',
    };
    for (const entry of CELLS) {
      const context = title(entry);
      const closed = entry.cell.mode === 'closed' ? "optimization: { mode: 'closed', roots: [ScopeA, ScopeB, ScopeFine] }," : '';
      // A second container of the module: same services, its own state.
      const other = `export const other = defineBuilderConfig({
  name: 'Other',
  runtime: { profile: '${entry.cell.profile}' },
  ${closed}
  injections: [{ token: ScopeA }, { token: ScopeB }, { token: ScopeFine }],
});`;
      await withCell(
        entry.cell,
        { ...parts, after: other },
        async (env) => {
          const second = objectOf(env.built.box('other'), 'the second container');
          const scope = objectOf(createScope(env.box), 'the scope');
          const sibling = objectOf(createScope(env.box), 'the sibling scope');
          try {
            for (const owner of [env.box, second, scope, sibling]) {
              for (const name of ['ScopeA', 'ScopeB', 'ScopeFine']) env.read(env.token(name), owner);
            }
            const snapshots = new Map<object, Array<string | symbol>>(
              [env.box, second, scope, sibling].map((owner) => [owner, keysOf(owner)]),
            );
            const expectSame = (owner: object, what: string): void => {
              expect(keysOf(owner), `${context}: ${what} keeps its own keys`).toEqual(snapshots.get(owner));
            };
            const scopeFailure = await destroyFailure(scope);
            expect(readKey(scopeFailure, 'message'), `${context}: the scope names its tokens`).toBe('[T21] disposal failed: ScopeA, ScopeB');
            expectSame(scope, 'the scope');
            expectSame(env.box, 'the parent after its scope was destroyed');
            expectSame(sibling, 'the sibling scope');
            expectSame(second, 'the other container');
            const parentFailure = await destroyFailure(env.box);
            expect(readKey(parentFailure, 'message'), `${context}: the parent names its tokens`).toBe('[T21] disposal failed: ScopeA, ScopeB');
            expectSame(env.box, 'the parent');
            expectSame(second, 'the other container after the parent was destroyed');
            const secondFailure = await destroyFailure(second);
            expect(readKey(secondFailure, 'message'), `${context}: the other container names its tokens`).toBe('[Other] disposal failed: ScopeA, ScopeB');
            expectSame(second, 'the other container');
          } finally {
            await release(sibling);
            await release(scope);
            await release(second);
            await release(env.box);
          }
        },
        { observation: entry.observation },
      );
    }
  }, TIMEOUT);
});

describe('the generated container names no bookkeeping property', () => {
  it('the generated module names neither _neoAt nor _neoMissed', async () => {
    const parts: Parts = {
      declarations: `
export class Dep { dispose(): void {} }
export class Late {
  constructor(readonly dep: Dep) {}
  async [Symbol.asyncDispose](): Promise<void> {}
}
export class Sync { dispose(): void {} }
export class Async { dispose(): Promise<void> { return Promise.resolve(); } }
`,
      injections: '{ token: Late }, { token: Dep }, { token: Sync }, { token: Async },',
      roots: '[Late, Dep, Sync, Async]',
    };
    for (const entry of CELLS) {
      for (const async of SHAPES) {
        const built = buildCell(entry.cell, withWarm(parts, async), { observation: entry.observation });
        try {
          const text = built.generated.join('\n');
          const context = `${async ? 'async' : 'sync'} graph, ${title(entry)}`;
          expect(text, `${context}: the module holds the disposal`).toContain('.dispose()');
          expect(text, `${context}: _neoAt`).not.toContain('_neoAt');
          expect(text, `${context}: _neoMissed`).not.toContain('_neoMissed');
        } finally {
          await built.close();
        }
      }
    }
  }, TIMEOUT);
});
