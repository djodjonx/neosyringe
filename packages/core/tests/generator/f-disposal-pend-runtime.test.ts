import { setImmediate as tick } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { MATRIX, destroyFailure, errorsOf, label, messages, withCell, type Env, type Parts } from '../helpers/t21-build';
import { createScope, use } from '../helpers/e18-build';

/**
 * Safety net of #241 part 2 (A2, A3, A4): what a disposer returns reaches `destroy()` the same way before and after an
 * early slot stops calling `_neoPend` for a non-thenable. Green on the base. Each case goes through an own slot (a class
 * with `dispose()`), a guarded factory slot and a guarded `[Symbol.dispose]` slot, on both emitters, full and minimal,
 * open and closed. Only observable effects are read: what destroy resolves or rejects with, what each disposer
 * counted, the order, and the unhandled rejections.
 */

/** Values a disposer returns that are not thenables. */
const PLAIN = [
  ['undefined', 'undefined'],
  ['null', 'null'],
  ['zero', '0'],
  ['empty', "''"],
  ['false', 'false'],
  ['object', '{ ok: 1 }'],
] as const;

/** Thenables: a promise and a bare `{ then }` object, each resolving and rejecting. */
const THEN = [
  ['promiseOk', 'Promise.resolve()'],
  ['thenOk', '{ then(resolve: () => void) { resolve(); } }'],
  ['promiseKo', "refuse('promiseKo')"],
  ['thenKo', "{ then(_resolve: unknown, reject: (error: unknown) => void) { reject(new Error('thenKo')); } }"],
] as const;

const HEAD_RUNTIME = `
const refuse = (name: string): Promise<void> => { const work = Promise.reject(new Error(name)); work.catch(() => undefined); return work; };
`;

type Entry = readonly [name: string, value: string];

/** Three slots per entry: an own `dispose()` class, a guarded factory, a guarded `[Symbol.dispose]` class. Each logs its call. */
function partsFor(entries: readonly Entry[], suffix = ''): Parts {
  const declarations: string[] = [HEAD_RUNTIME];
  const injections: string[] = [];
  const roots: string[] = [];
  for (const [name, value] of entries) {
    const own = `Own_${name}${suffix}`;
    const sym = `Sym_${name}${suffix}`;
    const fac = `fac_${name}${suffix}`;
    declarations.push(
      `export class ${own} { dispose(): unknown { log('call:${own}'); bump('${own}'); return ${value}; } }`,
      `export class ${sym} { [Symbol.dispose](): unknown { log('call:${sym}'); bump('${sym}'); return ${value}; } }`,
      `interface Made_${name}${suffix} { dispose(): unknown }`,
      `const ${fac} = useInterface<Made_${name}${suffix}>();`,
    );
    injections.push(
      `{ token: ${own} }`,
      `{ token: ${sym} }`,
      `{ token: ${fac}, useFactory: true, dependencies: [], provider: () => ({ dispose: () => { log('call:${fac}'); bump('${fac}'); return ${value}; } }) }`,
    );
    roots.push(own, sym, fac);
  }
  return { declarations: declarations.join('\n'), injections: `${injections.join(',\n    ')},`, roots: `[${roots.join(', ')}]` };
}

/** The tokens of `entries`, in the order the module exports or declares them. */
function tokensFor(entries: readonly Entry[], suffix = ''): string[] {
  return entries.flatMap(([name]) => [`Own_${name}${suffix}`, `Sym_${name}${suffix}`, `fac_${name}${suffix}`]);
}

/** Resolves every token of the container `owner`; the class tokens are exports, the interface tokens are read from `built.id`. */
function resolveTokens(env: Env, owner: unknown, tokens: readonly string[]): void {
  for (const name of tokens) {
    const token = name.startsWith('fac_') ? env.built.id(name.replace('fac_', 'Made_')) : env.token(name);
    use(owner, 'resolve', token);
  }
}

/** The rejections `scenario` left unhandled, as `unhandledDuring` of t21-disposal-runtime.test.ts (its listeners are set aside). */
async function unhandledDuring(scenario: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const saved = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  const onUnhandled = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);
  try {
    await scenario();
    await tick();
    await tick();
  } finally {
    process.off('unhandledRejection', onUnhandled);
    for (const listener of saved) process.on('unhandledRejection', listener);
  }
  return seen;
}

function calls(env: Env): string[] {
  return env.log().filter((entry) => entry.startsWith('call:')).map((entry) => entry.slice('call:'.length));
}

describe('A2 a disposer that returns a non-thenable is called once and destroy resolves', () => {
  for (const cell of MATRIX) {
    for (const [name, value] of PLAIN) {
      it(`A2 ${label(cell)}: a disposer that returns ${name} resolves destroy, each disposer ran once and nothing is unhandled`, () => {
        const entry: Entry = [name, value];
        return withCell(cell, partsFor([entry]), async (env) => {
          const seen = await unhandledDuring(async () => {
            resolveTokens(env, env.box, tokensFor([entry]));
            expect(await destroyFailure(env.box)).toBeUndefined();
          });
          expect(seen).toEqual([]);
          for (const token of tokensFor([entry])) expect(env.count(token), `${token} ran once`).toBe(1);
        });
      });
    }
  }
});

describe('A3 a thenable a disposer returns is observed: a rejection is named and nothing is unhandled', () => {
  for (const cell of MATRIX) {
    it(`A3 ${label(cell)}: resolving thenables resolve destroy and each disposer ran once`, () => {
      const entries = THEN.filter(([name]) => name.endsWith('Ok'));
      return withCell(cell, partsFor(entries), async (env) => {
        const seen = await unhandledDuring(async () => {
          resolveTokens(env, env.box, tokensFor(entries));
          expect(await destroyFailure(env.box)).toBeUndefined();
        });
        expect(seen).toEqual([]);
        for (const token of tokensFor(entries)) expect(env.count(token), `${token} ran once`).toBe(1);
      });
    });

    it(`A3 ${label(cell)}: rejecting thenables are named in disposal failed, in slot order, and nothing is unhandled`, () => {
      const entries = THEN.filter(([name]) => name.endsWith('Ko'));
      const tokens = tokensFor(entries);
      return withCell(cell, partsFor(entries), async (env) => {
        const seen = await unhandledDuring(async () => {
          resolveTokens(env, env.box, tokens);
          const rejected = await destroyFailure(env.box);
          expect(rejected).toBeInstanceOf(AggregateError);
          // One error per slot, in the order the disposers were called.
          const order = calls(env);
          expect(order, 'every disposer ran').toHaveLength(tokens.length);
          expect(messages(errorsOf(rejected))).toEqual(order.map((token) => (token.includes('promiseKo') ? 'promiseKo' : 'thenKo')));
          const message: unknown = Reflect.get(rejected as object, 'message');
          expect(String(message)).toBe(`[T21] disposal failed: ${order.map((token) => token.replace('fac_', 'Made_')).join(', ')}`);
        });
        expect(seen).toEqual([]);
      });
    });
  }
});

/** Every entry the safety net knows: the non-thenables, the resolving thenables and the rejecting ones. */
const OK_ENTRIES: readonly Entry[] = [...PLAIN, ...THEN.filter(([name]) => name.endsWith('Ok'))];
const KO_ENTRIES: readonly Entry[] = THEN.filter(([name]) => name.endsWith('Ko'));

/** The message `destroy` rejects with when the disposers of `tokens` rejected, in the order they ran. */
function failureMessage(order: readonly string[]): string {
  return `[T21] disposal failed: ${order.map((token) => token.replace('fac_', 'Made_')).join(', ')}`;
}

describe('A4 the values hold for two containers, a scope with its parent and a second destroy', () => {
  for (const cell of MATRIX) {
    it(`A4 ${label(cell)}: two containers dispose on their own, one resolves and one rejects, nothing is unhandled`, () =>
      withCell(cell, partsFor(OK_ENTRIES), (okEnv) =>
        withCell(cell, partsFor(KO_ENTRIES), async (koEnv) => {
          const seen = await unhandledDuring(async () => {
            resolveTokens(okEnv, okEnv.box, tokensFor(OK_ENTRIES));
            resolveTokens(koEnv, koEnv.box, tokensFor(KO_ENTRIES));
            const [okOutcome, koOutcome] = await Promise.all([destroyFailure(okEnv.box), destroyFailure(koEnv.box)]);
            expect(okOutcome).toBeUndefined();
            expect(koOutcome).toBeInstanceOf(AggregateError);
            expect(String(Reflect.get(koOutcome as object, 'message'))).toBe(failureMessage(calls(koEnv)));
          });
          expect(seen).toEqual([]);
          for (const token of tokensFor(OK_ENTRIES)) expect(okEnv.count(token), `${token} ran once`).toBe(1);
          for (const token of tokensFor(KO_ENTRIES)) expect(koEnv.count(token), `${token} ran once`).toBe(1);
        }),
      ));

    it(`A4 ${label(cell)}: a scope and its parent each dispose their own instances once, a rejection names its tokens`, () => {
      const entries: readonly Entry[] = [...OK_ENTRIES, ...KO_ENTRIES];
      const tokens = tokensFor(entries);
      return withCell(cell, partsFor(entries), async (env) => {
        const seen = await unhandledDuring(async () => {
          const scope = createScope(env.box);
          resolveTokens(env, env.box, tokens);
          resolveTokens(env, scope, tokens);
          const koTokens = new Set(tokensFor(KO_ENTRIES));
          const scopeOutcome = await destroyFailure(scope);
          expect(scopeOutcome).toBeInstanceOf(AggregateError);
          const scopeCalls = calls(env);
          expect(scopeCalls, 'the scope disposed its own instances, each once').toHaveLength(tokens.length);
          expect(String(Reflect.get(scopeOutcome as object, 'message'))).toBe(failureMessage(scopeCalls.filter((token) => koTokens.has(token))));
          const parentOutcome = await destroyFailure(env.box);
          expect(parentOutcome).toBeInstanceOf(AggregateError);
          const parentCalls = calls(env).slice(scopeCalls.length);
          expect(parentCalls, 'the parent disposed its own instances, each once').toHaveLength(tokens.length);
          expect(String(Reflect.get(parentOutcome as object, 'message'))).toBe(failureMessage(parentCalls.filter((token) => koTokens.has(token))));
        });
        expect(seen).toEqual([]);
      });
    });

    it(`A4 ${label(cell)}: a second destroy resolves and runs no disposer again`, () => {
      const tokens = tokensFor(OK_ENTRIES);
      return withCell(cell, partsFor(OK_ENTRIES), async (env) => {
        const seen = await unhandledDuring(async () => {
          resolveTokens(env, env.box, tokens);
          expect(await destroyFailure(env.box)).toBeUndefined();
          expect(await destroyFailure(env.box)).toBeUndefined();
        });
        expect(seen).toEqual([]);
        for (const token of tokens) expect(env.count(token), `${token} ran once`).toBe(1);
      });
    });

    it(`A4 ${label(cell)}: a second destroy after a rejection resolves and runs no disposer again`, () => {
      const tokens = tokensFor(KO_ENTRIES);
      return withCell(cell, partsFor(KO_ENTRIES), async (env) => {
        const seen = await unhandledDuring(async () => {
          resolveTokens(env, env.box, tokens);
          expect(await destroyFailure(env.box)).toBeInstanceOf(AggregateError);
          expect(await destroyFailure(env.box)).toBeUndefined();
        });
        expect(seen).toEqual([]);
        for (const token of tokens) expect(env.count(token), `${token} ran once`).toBe(1);
      });
    });
  }
});
