import { describe, expect, it } from 'vitest';
import { build, call, destroyFailure, errorsOf, messages, readKey, withCell, type Cell, type Parts } from '../helpers/t21-build';
import { EMITTERS, HEAD, one } from '../helpers/e17-build';

/**
 * #636, part 1. From `COMPACT_FROM` slots, the set of the instances already seen answered `dispose()` itself: a property
 * assigned to a `Set`, which made `destroy()` slow. The set is plain again, and what a slot that has nothing to dispose
 * answers is one static object of the container class.
 */

const TIMEOUT = 120_000;
const SIZES: readonly number[] = [15, 16, 129];
/** Disposal slots from which a slot is written without its test (`COMPACT_FROM`, disposalEmitter). */
const COMPACT = 16;
const SKIP = 'private static readonly __neoSkip = { dispose: (): void => {} };';

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

function classes(names: readonly string[]): string {
  return names
    .map((name) => `export class ${name} { disposed = 0; dispose(): void { this.disposed += 1; log('${name}'); } }`)
    .join('\n');
}

function registrations(names: readonly string[]): string {
  return names.map((name) => `{ token: ${name} },`).join('\n    ');
}

function numbered(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `C${index}`);
}

/** The text generated for `size` disposable classes; `extra` declares a name the module holds. */
function emitted(size: number, emitter: Cell['emitter'], options: { observation?: boolean; extra?: string } = {}): string {
  const names = numbered(size);
  const source = `${HEAD}
const log = (entry: string): void => { probe.log.push(entry); };
${options.extra ?? ''}
${classes(names)}
export const box = defineBuilderConfig({ name: 'Seen', injections: [
    ${registrations(names)}
] });
`;
  return build(source, { emitter, observation: options.observation }).generated[0] ?? '';
}

function seenSets(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('const __neoSeen ='));
}

function expectPlain(text: string, size: number, observation: boolean, set: string, context: string): void {
  const declared = seenSets(text);
  expect(declared.length, `${context}: the disposal declares the seen set`).toBeGreaterThan(0);
  expect([...new Set(declared)], `${context}: the seen set is plain`).toEqual([`const __neoSeen = new ${set}();`]);
  expect(text, `${context}: nothing is assigned on an object`).not.toContain('.assign(');
  expect(text, `${context}: nothing is assigned on the seen set`).not.toMatch(/__neoSeen(\.\w+|\[[^\]]*\])\s*=[^=]/);
  const skips = size >= COMPACT && !observation ? 1 : 0;
  expect(occurrences(text, SKIP), `${context}: the static skip object`).toBe(skips);
  expect(occurrences(text, 'dispose: (): void => {}'), `${context}: no other no-op dispose object`).toBe(skips);
}

interface Scenario {
  parts: Parts;
  plain: readonly string[];
}

/**
 * `size` slots: `size - 2` classes, `alias` (a factory that answers the instance of `C0`, so the instance has two keys)
 * and `lazy` (a factory that is never built). Both factories are slots that test what they read.
 */
function mixed(size: number): Scenario {
  const plain = numbered(size - 2);
  return {
    plain,
    parts: {
      declarations: `${classes(plain)}
interface Alias { name?: string }
const alias = useInterface<Alias>();
interface Lazy { name?: string }
const lazy = useInterface<Lazy>();
export const external = (): unknown => new C2();`,
      injections: `${registrations(plain)}
    { token: alias, useFactory: true, dependencies: [C0], provider: (ctx) => ctx.resolve(C0) },
    { token: lazy, useFactory: true, dependencies: [], provider: () => ({ dispose() { log('lazy'); } }) },`,
    },
  };
}

interface Run {
  failure: unknown;
  /** The sets `destroy()` added a tracked instance to. */
  sets: object[];
}

/** Runs `destroy` of every owner at once, and records each set that receives one of `tracked`. */
async function destroying(owners: readonly object[], tracked: readonly unknown[]): Promise<Run[]> {
  const sets: Array<Set<unknown>> = [];
  const add = Reflect.get(Set.prototype, 'add') as (value: unknown) => Set<unknown>;
  Set.prototype.add = function record(this: Set<unknown>, value: unknown): Set<unknown> {
    if (tracked.includes(value) && !sets.includes(this)) sets.push(this);
    return Reflect.apply(add, this, [value]) as Set<unknown>;
  };
  try {
    const failures = await Promise.all(owners.map((owner) => destroyFailure(owner)));
    return failures.map((failure) => ({ failure, sets }));
  } finally {
    Set.prototype.add = add;
  }
}

describe('the seen set of destroy() is a plain Set', () => {
  it('A1 plain seen set, skip object made once', () => {
    for (const emitter of EMITTERS) {
      for (const size of SIZES) {
        expectPlain(emitted(size, emitter), size, false, 'Set', `${emitter}, ${size} slots`);
        expectPlain(emitted(size, emitter, { observation: true }), size, true, 'Set', `${emitter}, ${size} slots, observed`);
        expectPlain(
          emitted(size, emitter, { extra: 'export class Set {}' }),
          size,
          false,
          'globalThis.Set',
          `${emitter}, ${size} slots, the file declares Set`,
        );
      }
    }
  }, TIMEOUT);

  it('A2 destroy of 15, 16 and 129 slots skips and disposes once', async () => {
    for (const emitter of EMITTERS) {
      for (const size of SIZES) {
        const context = `${emitter}, ${size} slots`;
        const { parts, plain } = mixed(size);
        const cell: Cell = { emitter, profile: 'full', mode: 'open' };
        const other = `export const other = defineBuilderConfig({ name: 'Other', injections: [
    ${parts.injections}
] });`;
        await withCell(
          cell,
          { ...parts, after: other },
          async (env) => {
            const second = env.built.box('other');
            const external = env.token('external') as () => object;
            const borrowed = external();
            await call(env.box, 'override', [env.token('C2'), () => borrowed]);
            await call(env.box, 'override', [env.token('C3'), () => null]);
            await call(env.box, 'override', [env.token('C4'), () => undefined]);

            // `C1` and `lazy` are never built. `C3` and `C4` are overridden in `box`, live in the second container.
            const inBox = plain.filter((name) => !['C1', 'C3', 'C4'].includes(name));
            const inSecond = plain.filter((name) => name !== 'C1');
            const instances: unknown[] = [];
            for (const name of inBox) instances.push(env.read(env.token(name)));
            for (const name of inSecond) instances.push(env.read(env.token(name), second));
            env.read(env.token('C3'));
            env.read(env.token('C4'));
            for (const owner of [env.box, second]) env.read(env.built.id('Alias'), owner);
            expect(instances[1], `${context}: the override is borrowed`).toBe(borrowed);
            const keys = [env.box, second].map((owner) => Reflect.ownKeys(owner));

            const runs = await destroying([env.box, second], instances);

            const [first, last] = runs;
            expect(errorsOf(first?.failure).map((error) => readKey(error, 'name')), `${context}: the gathered errors`).toEqual(['TypeError', 'TypeError']);
            expect(messages(errorsOf(first?.failure)), `${context}: null and undefined instances`).toEqual([
              "Cannot read properties of undefined (reading 'dispose')",
              "Cannot read properties of null (reading 'dispose')",
            ]);
            expect(last?.failure, `${context}: the other container has no failure`).toBeUndefined();

            // Early slots from the last registration to the first, then `alias`, which holds the instance of `C0`.
            const order = (names: readonly string[]): string[] => [...names.filter((name) => name !== 'C0').reverse(), 'C0'];
            expect(env.log(), `${context}: live instances, once, in order`).toEqual([
              ...order(inBox.filter((name) => name !== 'C2')),
              ...order(inSecond),
            ]);
            for (const instance of instances) {
              expect(readKey(instance, 'disposed'), `${context}: disposals of one instance`).toBe(instance === borrowed ? 0 : 1);
            }
            expect(first?.sets.length, `${context}: one seen set per container`).toBe(2);
            for (const set of first?.sets ?? []) expect(Reflect.ownKeys(set), `${context}: the seen set has no own key`).toEqual([]);
            expect([env.box, second].map((owner) => Reflect.ownKeys(owner)), `${context}: destroy adds no own key`).toEqual(keys);
          },
          { testOverrides: true },
        );
      }
    }
  }, TIMEOUT);

  it('A6 user classes named Set and __neoSkip beside 16 slots', async () => {
    const names = ['Set', '__neoSkip', ...numbered(14)];
    for (const emitter of EMITTERS) {
      const parts: Parts = {
        declarations: classes(names),
        injections: registrations(names),
      };
      const built = build(
        `${HEAD}
const log = (entry: string): void => { probe.log.push(entry); };
${parts.declarations}
export const box = defineBuilderConfig({ name: 'Names', injections: [
    ${parts.injections}
] });
`,
        { emitter },
      );
      try {
        const box = built.box();
        const instances = names.map((name) => one(box, built.exports[name]));
        const [run] = await destroying([box], instances);
        expect(run?.failure, `${emitter}: destroy resolves`).toBeUndefined();
        expect(built.probe.log.slice().sort(), `${emitter}: each class is disposed once`).toEqual([...names].sort());
        expect(run?.sets.length, `${emitter}: the seen set`).toBe(1);
        for (const set of run?.sets ?? []) expect(Reflect.ownKeys(set), `${emitter}: the seen set has no own key`).toEqual([]);
      } finally {
        await built.close();
      }
    }
  }, TIMEOUT);
});

describe('destroy() reads the cache once for a built instance', () => {
  it('A2 a live slot costs one lookup of the cache, a never built one is still skipped', async () => {
    const live = numbered(16);
    const names = [...live, 'Never'];
    for (const emitter of EMITTERS) {
      const built = build(
        `${HEAD}
const log = (entry: string): void => { probe.log.push(entry); };
${classes(names)}
export const box = defineBuilderConfig({ name: 'Once', injections: [
    ${registrations(names)}
] });
`,
        { emitter },
      );
      try {
        const box = built.box();
        for (const name of live) one(box, built.exports[name]);
        const keys = live.map((name) => built.exports[name]);
        let asked = 0;
        const has = Reflect.get(Map.prototype, 'has') as (key: unknown) => boolean;
        Map.prototype.has = function count(this: Map<unknown, unknown>, key: unknown): boolean {
          if (keys.includes(key)) asked += 1;
          return Reflect.apply(has, this, [key]) as boolean;
        };
        try {
          expect(await destroyFailure(box), `${emitter}: destroy resolves`).toBeUndefined();
        } finally {
          Map.prototype.has = has;
        }
        expect(built.probe.log.slice().sort(), `${emitter}: the built ones are disposed once`).toEqual([...live].sort());
        expect(asked, `${emitter}: a built instance is read once, not asked for first`).toBe(0);
      } finally {
        await built.close();
      }
    }
  }, TIMEOUT);
});
