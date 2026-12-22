import { beforeAll, describe, expect, it } from 'vitest';
import { build, HEAD, type Built, type Emitter } from '../helpers/e17-build';
import { EMITTERS, MATRIX, type Cell, call, failure, label, readKey, use, withEnv } from '../helpers/e18-build';
import { warmLibCache } from '../fastProgram';

/**
 * L4. `_borrowed` is created on the first `_neoBorrow`, not at construction. A container or scope with no borrowed seed
 * holds `undefined` under the own key `_borrowed`; a container with a seed holds the set from construction. Every
 * reader (destroy, rollback, clearOverrides, the release of scope inputs) works while it is still `undefined`.
 */

type Profile = 'full' | 'minimal';
type Timing = 'sync' | 'async';

interface Variant {
  emitter: Emitter;
  profile: Profile;
  timing: Timing;
}

const VARIANTS: readonly Variant[] = EMITTERS.flatMap((emitter) =>
  (['full', 'minimal'] as const).flatMap((profile) => (['sync', 'async'] as const).map((timing) => ({ emitter, profile, timing }))),
);

const tag = (variant: Variant): string => `${variant.emitter} ${variant.profile} ${variant.timing}`;

/** One named case per variant: the title carries the tag string, never the object. */
const VARIANT_CASES: ReadonlyArray<readonly [string, Variant]> = VARIANTS.map((variant) => [tag(variant), variant] as const);

const MATRIX_CASES: ReadonlyArray<readonly [string, Cell]> = MATRIX.map((cell) => [label(cell), cell] as const);

const INIT_FAILURE_CASES: ReadonlyArray<readonly [string, Emitter, 'full' | 'minimal']> = EMITTERS.flatMap((emitter) =>
  (['full', 'minimal'] as const).map((profile) => [`${emitter} ${profile}`, emitter, profile] as const),
);

/**
 * A parent with a transient and a seedless world, a child of it, and a container with a `useValue` seed.
 * The async variant adds an async singleton, so the containers are on the async life path.
 */
function source(variant: Variant): string {
  const asyncPart = variant.timing === 'async'
    ? `
export class Ready { disposed = 0; dispose(): void { this.disposed += 1; } }
const ready = useInterface<Ready>();
`
    : '';
  const asyncInjection = variant.timing === 'async'
    ? "{ token: ready, useFactory: true, dependencies: [], provider: async () => ({ disposed: 0, dispose() { this.disposed += 1; } }) },"
    : '';
  return `${HEAD}
interface Tick { n: number }
interface Seed { n: number }
const tick = useInterface<Tick>();
const seed = useInterface<Seed>();${asyncPart}
export const parentBox = defineBuilderConfig({
  name: 'parent',
  runtime: { profile: '${variant.profile}' },
  injections: [
    { token: tick, useFactory: true, lifecycle: 'transient', dependencies: [], provider: () => ({ n: 1 }) },
    ${asyncInjection}
  ],
});
export const childBox = defineBuilderConfig({
  name: 'child',
  useContainer: parentBox,
  runtime: { profile: '${variant.profile}' },
  injections: [
    ${asyncInjection}
  ],
});
export const seededBox = defineBuilderConfig({
  name: 'seeded',
  runtime: { profile: '${variant.profile}' },
  injections: [
    { token: seed, useValue: { n: 3 } },
    ${asyncInjection}
  ],
});
`;
}

function own(instance: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(instance, key);
}

function scopeOf(box: object): object {
  const made: unknown = Reflect.apply(Reflect.get(box, 'createScope'), box, []);
  if (typeof made !== 'object' || made === null) throw new Error('createScope did not answer a container');
  return made;
}

/** A child of an async parent is initialized before it resolves; a sync one resolves at once. */
async function ready(variant: Variant, box: object): Promise<void> {
  if (variant.timing === 'async') await call(box, 'initialize');
}

async function withVariant(variant: Variant, scenario: (built: Built) => Promise<void> | void): Promise<void> {
  const built = build(source(variant), { emitter: variant.emitter, shared: true });
  try {
    await scenario(built);
  } finally {
    await built.close();
  }
}

/** Collects unhandled rejections raised while `scenario` runs and the next macrotask. */
async function unhandled(scenario: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const listener = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', listener);
  try {
    await scenario();
    await new Promise<void>((done) => setTimeout(done, 0));
  } finally {
    process.off('unhandledRejection', listener);
  }
  return seen;
}

describe('L4 _borrowed is created on the first borrow', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it.each(VARIANT_CASES)('L4 a fresh container and scope own _borrowed and hold undefined (%s)', async (_name, variant) => {
    await withVariant(variant, (built) => {
      for (const name of ['parentBox', 'childBox']) {
        const box = built.box(name);
        for (const [what, instance] of [['container', box], ['scope', scopeOf(box)]] as const) {
          expect(own(instance, '_borrowed'), `${tag(variant)} ${name} ${what} owns the key`).toBe(true);
          expect(Reflect.get(instance, '_borrowed'), `${tag(variant)} ${name} ${what}`).toBeUndefined();
        }
      }
    });
  });

  it.each(VARIANT_CASES)('L4 a child holds undefined, then a set with the parent transient it resolved (%s)', async (_name, variant) => {
    await withVariant(variant, async (built) => {
      const child = built.box('childBox');
      expect(Reflect.get(child, '_borrowed'), `${tag(variant)} before`).toBeUndefined();
      await ready(variant, child);
      expect(Reflect.get(child, '_borrowed'), `${tag(variant)} after initialize`).toBeUndefined();
      const taken: unknown = use(child, 'resolve', built.id('Tick'));
      const borrowed = Reflect.get(child, '_borrowed');
      expect(borrowed instanceof WeakSet, `${tag(variant)} a WeakSet`).toBe(true);
      expect(borrowed instanceof WeakSet && borrowed.has(taken as object), `${tag(variant)} holds the transient`).toBe(true);
      expect(Reflect.get(built.box('parentBox'), '_borrowed'), `${tag(variant)} the parent borrowed nothing`).toBeUndefined();
    });
  });

  it.each(VARIANT_CASES)('L4 a seed creates the set at construction, a seedless container holds undefined (%s)', async (_name, variant) => {
    await withVariant(variant, async (built) => {
      const seeded = built.box('seededBox');
      const plain = built.box('parentBox');
      await ready(variant, seeded);
      const seedValue: unknown = use(seeded, 'resolve', built.id('Seed'));
      for (const [what, instance] of [['container', seeded], ['scope', scopeOf(seeded)]] as const) {
        const borrowed = Reflect.get(instance, '_borrowed');
        expect(borrowed instanceof WeakSet, `${tag(variant)} seeded ${what} holds a WeakSet`).toBe(true);
        expect(borrowed instanceof WeakSet && borrowed.has(seedValue as object), `${tag(variant)} seeded ${what} holds the seed`).toBe(true);
      }
      expect(Reflect.get(plain, '_borrowed'), `${tag(variant)} seedless`).toBeUndefined();
      expect(Reflect.get(scopeOf(plain), '_borrowed'), `${tag(variant)} seedless scope`).toBeUndefined();
    });
  });

  it.each(VARIANT_CASES)('L4 a borrow in one scope leaves another scope at undefined (%s)', async (_name, variant) => {
    await withVariant(variant, async (built) => {
      const child = built.box('childBox');
      await ready(variant, child);
      const first = scopeOf(child);
      const second = scopeOf(child);
      await ready(variant, first);
      await ready(variant, second);
      expect(Reflect.get(first, '_borrowed'), `${tag(variant)} first before`).toBeUndefined();
      expect(Reflect.get(second, '_borrowed'), `${tag(variant)} second before`).toBeUndefined();
      const taken: unknown = use(first, 'resolve', built.id('Tick'));
      const borrowed = Reflect.get(first, '_borrowed');
      expect(borrowed instanceof WeakSet && borrowed.has(taken as object), `${tag(variant)} first holds it`).toBe(true);
      expect(Reflect.get(second, '_borrowed'), `${tag(variant)} second`).toBeUndefined();
      expect(Reflect.get(child, '_borrowed'), `${tag(variant)} the child`).toBeUndefined();
    });
  });

  it.each(MATRIX_CASES)('L4 destroy of a scope with object or primitive inputs and no resolve clears _inputs, no rejection (%s)', async (name, cell) => {
    await withEnv(cell, {}, async (env) => {
      const given = { id: 'r1', user: 'ann' };
      const cases: Array<[string, unknown[]]> = [
        ['object', [{ token: env.req, useValue: given }, { token: env.retries, useValue: 3 }]],
        ['primitive', [{ token: env.req, useValue: 'text' }, { token: env.retries, useValue: 3 }]],
      ];
      for (const [what, values] of cases) {
        const scope = env.scope(values);
        expect(Reflect.get(scope, '_borrowed'), `${name} ${what} inputs: nothing borrowed yet`).toBeUndefined();
        expect(readKey(scope, '_inputs'), `${name} ${what} inputs: the scope holds them`).toBeDefined();
        const rejections = await unhandled(async () => {
          expect(await failure(() => call(scope, 'destroy')), `${name} ${what} inputs: destroy resolves`).toEqual({ code: '', message: '' });
        });
        expect(rejections, `${name} ${what} inputs: no unhandled rejection`).toEqual([]);
        expect(readKey(scope, '_inputs'), `${name} ${what} inputs: released`).toBeUndefined();
        expect(Reflect.get(scope, '_borrowed'), `${name} ${what} inputs: still nothing borrowed`).toBeUndefined();
      }
    });
  });

  it.each(EMITTERS.map((emitter) => [emitter] as const))('L4 clearOverrides after a primitive or null mock resolves with no borrow (%s)', async (emitter) => {
    const built = build(`${HEAD}
interface Port { n: number }
const port = useInterface<Port>();
export const box = defineBuilderConfig({
  name: 'Overridden',
  injections: [{ token: port, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) }],
});
`, { emitter, testOverrides: true });
    try {
      const box = built.box();
      const id = built.id('Port');
      expect(Reflect.get(box, '_borrowed'), `${emitter} fresh`).toBeUndefined();
      for (const mock of [null, 7]) {
        await call(box, 'override', [id, () => mock]);
        expect(use(box, 'resolve', id), `${emitter} the mock ${String(mock)} is what resolves`).toBe(mock);
        expect(Reflect.get(box, '_borrowed'), `${emitter} a primitive is not borrowed`).toBeUndefined();
        expect(await failure(() => call(box, 'clearOverrides')), `${emitter} clearOverrides after ${String(mock)}`).toEqual({ code: '', message: '' });
        expect(Reflect.get(box, '_borrowed'), `${emitter} still nothing borrowed`).toBeUndefined();
      }
      expect(readKey(use(box, 'resolve', id), 'n'), `${emitter} the real service is back`).toBe(1);
    } finally {
      await built.close();
    }
  });

  it.each(INIT_FAILURE_CASES)('L4 an async init failure in a container that never borrowed disposes the owned instance once (%s)', async (_name, emitter, profile) => {
    const built = build(`${HEAD}
interface Boom { n: number }
const boom = useInterface<Boom>();
export class Owned { dispose(): void { probe.counts['disposeOwned'] = (probe.counts['disposeOwned'] ?? 0) + 1; } }
export const box = defineBuilderConfig({
  name: 'Rollback',
  runtime: { profile: '${profile}' },
  injections: [
    { token: Owned },
    { token: boom, useFactory: true, dependencies: [Owned], provider: async () => { throw new Error('boom'); } },
  ],
});
`, { emitter });
    try {
      const box = built.box();
      expect(Reflect.get(box, '_borrowed'), `${emitter} ${profile} fresh`).toBeUndefined();
      const outcome = await failure(() => call(box, 'initialize'));
      expect(outcome.message, `${emitter} ${profile} initialize rejects with the failure`).toContain('boom');
      expect(built.probe.counts['disposeOwned'], `${emitter} ${profile} the owned instance is disposed once`).toBe(1);
      expect(Reflect.get(box, '_borrowed'), `${emitter} ${profile} nothing was borrowed`).toBeUndefined();
    } finally {
      await built.close();
    }
  });
});
