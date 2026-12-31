import { describe, expect, it } from 'vitest';
import { build, call, destroyFailure, errorsOf, messages, readKey, withCell, type Cell, type Parts } from '../helpers/t21-build';
import { EMITTERS, HEAD, one } from '../helpers/e17-build';

/**
 * #636. From `COMPACT_FROM` slots, the set of the instances already seen answered `dispose()` itself: a property
 * assigned to a `Set`, which made `destroy()` slow. The set is plain. A slot that has nothing to dispose is then answered
 * `undefined` by `_neoTake`, which a compact slot calls with `?.dispose()`, and the seen set is asked once.
 */

const TIMEOUT = 120_000;
const SIZES: readonly number[] = [15, 16, 129];
/** Disposal slots from which a slot is written without its test (`COMPACT_FROM`, disposalEmitter). */
const COMPACT = 16;
/** The slots of `mixed` that look their disposer up: `alias`, `lazy`, `nil` and `und`. */
const GUARDED = 4;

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

function expectPlain(text: string, set: string, context: string): void {
  const declared = seenSets(text);
  expect(declared.length, `${context}: the disposal declares the seen set`).toBeGreaterThan(0);
  expect([...new Set(declared)], `${context}: the seen set is plain`).toEqual([`const __neoSeen = new ${set}();`]);
  expect(text, `${context}: nothing is assigned on an object`).not.toContain('.assign(');
  expect(text, `${context}: nothing is assigned on the seen set`).not.toMatch(/__neoSeen(\.\w+|\[[^\]]*\])\s*=[^=]/);
}

/** The lines of `destroy()` that write one slot: each reads its instance through `_neoTake`. */
function slotLines(text: string): string[] {
  return text.split('\n').filter((line) => line.includes('this._neoTake('));
}

/** The lines of `_neoTake`, from its signature to the return of the instance. */
function takeMember(text: string): string[] {
  const lines = text.split('\n').map((line) => line.trim());
  const from = lines.findIndex((line) => line.startsWith('private _neoTake('));
  const to = lines.indexOf('return __neoInst;', from);
  return from < 0 || to < 0 ? [] : lines.slice(from, to + 1);
}

interface Scenario {
  parts: Parts;
  plain: readonly string[];
}

/**
 * `size` slots: `size - 6` classes, `alias` (a factory that answers the instance of `C0`, so the instance has two keys),
 * `lazy` (a factory that is never built), `nil` and `und` (factories whose value is `null` and `undefined`), and two
 * classes with an asynchronous `dispose()`, which are late slots: `Slow`, and `Idle`, which is never built. The four
 * factories are slots that look their disposer up.
 */
function mixed(size: number): Scenario {
  const plain = numbered(size - 6);
  const late = ['Slow', 'Idle'];
  return {
    plain,
    parts: {
      declarations: `${classes(plain)}
${late.map((name) => `export class ${name} { disposed = 0; async dispose(): Promise<void> { await Promise.resolve(); this.disposed += 1; log('${name}'); } }`).join('\n')}
interface Alias { name?: string }
const alias = useInterface<Alias>();
interface Lazy { name?: string }
const lazy = useInterface<Lazy>();
interface Nil { name?: string }
const nil = useInterface<Nil>();
interface Und { name?: string }
const und = useInterface<Und>();
export const external = (): unknown => new C2();`,
      injections: `${registrations(plain)}
    ${registrations(late)}
    { token: alias, useFactory: true, dependencies: [C0], provider: (ctx) => ctx.resolve(C0) },
    { token: lazy, useFactory: true, dependencies: [], provider: () => ({ dispose() { log('lazy'); } }) },
    { token: nil, useFactory: true, dependencies: [], provider: () => null },
    { token: und, useFactory: true, dependencies: [], provider: () => undefined },`,
    },
  };
}

/** The text generated for the container of `mixed(size)`. */
function emittedMixed(size: number, emitter: Cell['emitter'], observation = false): string {
  const { parts } = mixed(size);
  const source = `${HEAD}
const log = (entry: string): void => { probe.log.push(entry); };
${parts.declarations ?? ''}
export const box = defineBuilderConfig({ name: 'Seen', injections: [
    ${parts.injections}
] });
`;
  return build(source, { emitter, observation }).generated[0] ?? '';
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
  it('A1 nothing is assigned on the seen set', () => {
    for (const emitter of EMITTERS) {
      for (const size of SIZES) {
        expectPlain(emitted(size, emitter), 'Set', `${emitter}, ${size} slots`);
        expectPlain(emitted(size, emitter, { observation: true }), 'Set', `${emitter}, ${size} slots, observed`);
        expectPlain(emitted(size, emitter, { extra: 'export class Set {}' }), 'globalThis.Set', `${emitter}, ${size} slots, the file declares Set`);
      }
    }
  }, TIMEOUT);

  it('A1 compact slots call ?.dispose() and no skip object is written', () => {
    for (const emitter of EMITTERS) {
      for (const size of SIZES.filter((candidate) => candidate >= COMPACT)) {
        const context = `${emitter}, ${size} slots`;
        const text = emittedMixed(size, emitter);
        expect(text, `${context}: no skip object`).not.toContain('__neoSkip');
        expect(text, `${context}: no local for it`).not.toContain('__neoNone');
        expect(text, `${context}: the old name of the member`).not.toContain('_neoMiss');
        expect(occurrences(text, 'private _neoErr('), `${context}: the member that gathers a failure`).toBe(1);

        const take = takeMember(text);
        expect(take[0], `${context}: the guard parameter`).toBe('private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>, __neoGuard?: 1): unknown {');
        expect(take.filter((line) => line.endsWith('return undefined;')).length, `${context}: nothing to dispose answers undefined`).toBe(2);

        const slots = slotLines(text);
        expect(slots.length, `${context}: one line per slot`).toBe(size);
        const guarded = slots.filter((line) => line.includes('this._neoDisposer('));
        expect(guarded.length, `${context}: the guarded slots`).toBe(GUARDED);
        for (const line of guarded) {
          expect(line, context).toMatch(/this\._neoTake\(__neoK = [^;]+, __neoSeen, 1\); if \(__neoG !== undefined\) \{/);
        }
        for (const line of slots.filter((slot) => !guarded.includes(slot))) {
          expect(line, context).toMatch(/this\._neoTake\(__neoK = [^;]+, __neoSeen\)[^;]*\)\?\.dispose\(\)/);
        }
      }
    }
  }, TIMEOUT);

  it('A2 every _neoTake asks the seen set once', () => {
    for (const emitter of EMITTERS) {
      for (const size of SIZES) {
        for (const observation of [false, true]) {
          const context = `${emitter}, ${size} slots, observation ${observation ? 'on' : 'off'}`;
          const asked = takeMember(emittedMixed(size, emitter, observation)).filter((line) => line.includes('__neoSeen.'));
          const none = size >= COMPACT && !observation ? 'undefined' : '__neoSeen';
          expect(asked, context).toEqual([
            'const __neoN = __neoSeen.size;',
            `if (this._borrowed?.has(__neoInst) || __neoSeen.add(__neoInst).size === __neoN) return ${none};`,
          ]);
        }
      }
    }
  }, TIMEOUT);

  it('A3 15 slots and observed containers change only the seen set', () => {
    for (const emitter of EMITTERS) {
      for (const [size, observation] of [[15, false], [15, true], [16, true], [129, true]] as const) {
        const context = `${emitter}, ${size} slots, observation ${observation ? 'on' : 'off'}`;
        const text = emittedMixed(size, emitter, observation);
        expect(takeMember(text), `${context}: _neoTake`).toEqual([
          'private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {',
          'const __neoInst = this.instances.get(__neoKey);',
          'if (__neoInst === undefined && !this.instances.has(__neoKey)) return __neoSeen;',
          'if (__neoInst != null) {',
          'const __neoN = __neoSeen.size;',
          'if (this._borrowed?.has(__neoInst) || __neoSeen.add(__neoInst).size === __neoN) return __neoSeen;',
          '}',
          'return __neoInst;',
        ]);
        expect(occurrences(text, 'private _neoMiss('), `${context}: the member keeps its name`).toBe(1);
        expect(text, context).not.toContain('_neoErr(');
        expect(text, context).not.toContain('?.dispose()');
        const slots = slotLines(text);
        expect(slots.length, `${context}: one line per slot`).toBe(size);
        for (const line of slots) {
          expect(line, context).toMatch(/this\._neoTake\(__neoK = [^;]+, __neoSeen\); if \(__neoG !== __neoSeen\) \{/);
          expect(line, context).toContain('this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK);');
        }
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

            // `C1`, `lazy` and `Idle` are never built. `C3` and `C4` are overridden in `box`, live in the second container.
            const inBox = plain.filter((name) => !['C1', 'C3', 'C4'].includes(name));
            const inSecond = plain.filter((name) => name !== 'C1');
            const instances: unknown[] = [];
            for (const name of inBox) instances.push(env.read(env.token(name)));
            for (const name of inSecond) instances.push(env.read(env.token(name), second));
            env.read(env.token('C3'));
            env.read(env.token('C4'));
            for (const owner of [env.box, second]) {
              env.read(env.built.id('Alias'), owner);
              instances.push(env.read(env.token('Slow'), owner));
              // Cached, so `destroy` reads them: their slots look a disposer up and find none.
              expect(env.read(env.built.id('Nil'), owner), `${context}: the value of nil`).toBeNull();
              expect(env.read(env.built.id('Und'), owner), `${context}: the value of und`).toBeUndefined();
            }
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
            // `Slow` is a late slot: its disposal ends after the early ones of both containers.
            expect(env.log().filter((entry) => entry !== 'Slow'), `${context}: live instances, once, in order`).toEqual([
              ...order(inBox.filter((name) => name !== 'C2')),
              ...order(inSecond),
            ]);
            expect(env.log().filter((entry) => entry === 'Slow'), `${context}: the late slot of each container`).toEqual(['Slow', 'Slow']);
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
