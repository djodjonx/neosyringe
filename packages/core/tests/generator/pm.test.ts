import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { EMITTERS, HEAD, build, codeOf, method, one, readKey, rejectionOf, type Built, type Emitter } from '../helpers/e17-build';

// #584: a mock set or cleared on a parent container reaches its children. Every case runs a build with
// `testOverrides` and reads the mock IN the service of the child.

type Timing = 'sync' | 'async';
interface Cell { emitter: Emitter; timing: Timing }

const CELLS: readonly Cell[] = EMITTERS.flatMap((emitter) => (['sync', 'async'] as const).map((timing) => ({ emitter, timing })));
const ASYNC_CELLS = CELLS.filter((cell) => cell.timing === 'async');
const label = (cell: Cell): string => `${cell.emitter} ${cell.timing}`;

interface Options {
  /** `app` is built with the minimal profile. */
  minimalApp?: boolean;
}

/**
 * `kernel` owns Clock, `app` builds Rep around it, `leaf` builds Top around Rep, `side` is a second child of kernel.
 * `under` is a second child of `app`: its service reads nothing of `app`.
 * `probe.log` gets the name of each disposed instance; a disposer of `probe.saved[1]`'s name throws `probe.fail`.
 * The factory of Rep waits for `probe.saved[0]` in an async cell, then reads Clock.
 */
function sourceFor(cell: Cell, options: Options = {}): string {
  const isAsync = cell.timing === 'async';
  const a = isAsync ? 'async ' : '';
  const gate = isAsync ? 'await probe.saved[0]; ' : '';
  // In an async cell the disposer of a consumer ends a timer later: the order shows that it is awaited.
  const ended = isAsync
    ? "(name: string): void | Promise<void> => (name === 'Top' || name === 'Rep' ? new Promise((done) => setTimeout(done, 5)).then(() => end(name)) : end(name))"
    : '(name: string): void => end(name)';
  return `${HEAD}
const end = (name: string): void => { probe.log.push(name); if (String(probe.saved[1]).split(',').includes(name) && probe.fail !== undefined) throw probe.fail; };
const made = (key: string): number => { probe.counts[key] = (probe.counts[key] ?? 0) + 1; return probe.counts[key]; };
export class Clock { constructor(readonly id: string) {} dispose(): void { end('Clock'); } }
export class Rep { constructor(readonly clock: Clock, readonly owner: string) {} dispose(): void | Promise<void> { return ended(this.owner); } }
export class Top { constructor(readonly rep: Rep) {} dispose(): void | Promise<void> { return ended('Top'); } }
export class Other { constructor(readonly id: string) {} }
export class Own {}
const ended = ${ended};
interface Zone { id: string }
interface Tenant { id: string }
const zone = useInterface<Zone>();
const tenant = useInterface<Tenant>();
export const kernel = defineBuilderConfig({
  name: 'Kernel',
  injections: [{ token: Clock, useFactory: true, dependencies: [], provider: ${a}() => new Clock('real-' + made('clock')) }],
});
export const zones = defineBuilderConfig({
  name: 'Zones',
  injections: [{ token: zone, useFactory: true, dependencies: [], provider: ${a}() => ({ id: 'real-zone' }) }],
});
export const app = defineBuilderConfig({
  name: 'App',
  useContainer: kernel,
  runtime: { profile: '${options.minimalApp === true ? 'minimal' : 'full'}' },
  injections: [
    { token: Rep, useFactory: true, dependencies: [Clock], provider: ${a}(context) => { ${gate}return new Rep(context.resolve(Clock), 'Rep'); } },
    { token: Other, useFactory: true, dependencies: [], provider: ${a}() => new Other('other-' + made('other')) },
  ],
});
export const leaf = defineBuilderConfig({
  name: 'Leaf',
  useContainer: app,
  injections: [{ token: Top, useFactory: true, dependencies: [Rep], provider: ${a}(context) => new Top(context.resolve(Rep)) }],
});
export const under = defineBuilderConfig({
  name: 'Under',
  useContainer: app,
  injections: [{ token: Own, useFactory: true, dependencies: [], provider: ${a}() => new Own() }],
});
export const side = defineBuilderConfig({
  name: 'Side',
  useContainer: kernel,
  injections: [{ token: Rep, useFactory: true, dependencies: [Clock], provider: ${a}(context) => new Rep(context.resolve(Clock), 'SideRep') }],
});
export const closed = defineBuilderConfig({
  name: 'Closed',
  useContainer: kernel,
  optimization: { mode: 'closed', roots: [Rep] },
  injections: [{ token: Rep, useFactory: true, dependencies: [Clock], provider: ${a}(context) => new Rep(context.resolve(Clock), 'ClosedRep') }],
});
export const inputs = defineBuilderConfig({
  name: 'Inputs',
  useContainer: kernel,
  scopeInputs: [tenant],
  injections: [{ token: Rep, useFactory: true, dependencies: [Clock, tenant], lifecycle: 'singleton', provider: ${a}(context) => new Rep(context.resolve(Clock), 'InputRep') }],
});
`;
}

interface Env {
  built: Built;
  cell: Cell;
  kernel: object;
  app: object;
  leaf: object;
  side: object;
  token: (name: string) => unknown;
  /** `initialize()` in an async cell, nothing in a sync one. */
  ready: (...boxes: object[]) => Promise<void>;
  /** The id of the clock inside the service `rep` of `box` (`top.rep` for the leaf). */
  seen: (box: object) => unknown;
}

async function withEnv(cell: Cell, options: Options, scenario: (env: Env) => Promise<void>): Promise<void> {
  const built = build(sourceFor(cell, options), { emitter: cell.emitter, testOverrides: true });
  try {
    const token = (name: string): unknown => built.exports[name] ?? built.id(name);
    const ready = async (...boxes: object[]): Promise<void> => {
      if (cell.timing !== 'async') return;
      for (const box of boxes) await method(box, 'initialize');
    };
    const leaf = built.box('leaf');
    const seen = (box: object): unknown => {
      const service = box === leaf ? readKey(one(box, token('Top')), 'rep') : one(box, token('Rep'));
      return readKey(readKey(service, 'clock'), 'id');
    };
    const env: Env = { built, cell, kernel: built.box('kernel'), app: built.box('app'), leaf, side: built.box('side'), token, ready, seen };
    await ready(env.kernel, env.app, env.leaf, env.side);
    await scenario(env);
  } finally {
    built.probe.fail = undefined;
    built.probe.saved.length = 0;
    await built.close();
  }
}

/** A second instance of the class of `box` with the parent list given: what `new` in the generated text does with two parents. */
function childOf(box: object, parents: readonly unknown[]): object {
  const built: unknown = Reflect.construct(box.constructor, [[...parents], 'Child']);
  if (typeof built !== 'object' || built === null) throw new Error('no child');
  return built;
}

const mock = (id: string, counter?: { disposals: number }): (() => unknown) => {
  const value = { id, dispose: (): void => { if (counter) counter.disposals += 1; } };
  return () => value;
};

const override = (box: object, token: unknown, factory: () => unknown): Promise<unknown> => Promise.resolve(method(box, 'override', [token, factory]));
const overrideMany = (box: object, entries: unknown): Promise<unknown> => Promise.resolve(method(box, 'overrideMany', [entries]));
const clear = (box: object): Promise<unknown> => Promise.resolve(method(box, 'clearOverrides'));
const scopeOf = (box: object, args: unknown[] = []): object => {
  const scope = method(box, 'createScope', args);
  if (typeof scope !== 'object' || scope === null) throw new Error('no scope');
  return scope;
};

function collector(): () => void {
  setFlagsFromString('--expose-gc');
  const collect: unknown = runInNewContext('gc');
  if (typeof collect !== 'function') throw new Error('no gc');
  return () => { Reflect.apply(collect, undefined, []); };
}

describe.each(CELLS.map((cell) => ({ cell, name: label(cell) })))('#584 $name', ({ cell }) => {
  it('override reaches the child', async () => {
    await withEnv(cell, {}, async ({ kernel, app, token, ready, seen }) => {
      expect(seen(app)).toBe('real-1');
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app);
      expect(seen(app)).toBe('fake');
      await overrideMany(kernel, [[token('Clock'), mock('fake-many')]]);
      await ready(kernel, app);
      const many = method(app, 'resolveMany', [[token('Rep')]]);
      expect(readKey(readKey(readKey(many, '0'), 'clock'), 'id')).toBe('fake-many');
    });
  });

  it('clear, then second mock', async () => {
    await withEnv(cell, {}, async ({ kernel, app, token, ready, seen }) => {
      expect(seen(app)).toBe('real-1');
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app);
      await clear(kernel);
      await ready(kernel, app);
      expect(seen(app)).toBe('real-2');
      await override(kernel, token('Clock'), mock('fake-2'));
      await ready(kernel, app);
      expect(seen(app)).toBe('fake-2');
    });
  });

  it('deeper child shapes', async () => {
    await withEnv(cell, {}, async ({ built, kernel, app, leaf, token, ready, seen }) => {
      const scope = scopeOf(app);
      const closed = built.box('closed');
      const zones = built.box('zones');
      const values = { values: [{ token: token('Tenant'), useValue: { id: 't' } }] };
      const bound = scopeOf(built.box('inputs'), [values]);
      const two = childOf(built.box('side'), [kernel, zones]);
      await ready(scope, closed, zones, two, bound);
      const read = (): unknown[] => [seen(leaf), seen(scope), seen(closed), seen(bound), seen(two)];
      expect(read()).toEqual(['real-1', 'real-1', 'real-1', 'real-1', 'real-1']);
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app, leaf, scope, closed, two, bound);
      expect(read()).toEqual(['fake', 'fake', 'fake', 'fake', 'fake']);
      // The other parent of `two` resets it too.
      const held = one(two, token('Rep'));
      await override(zones, token('Zone'), mock('fake-zone'));
      await ready(zones, two);
      expect(one(two, token('Rep'))).not.toBe(held);
    });
  });

  it.each([true, false])('minimal shapes (leaf resolved: %s)', async (withLeaf) => {
    await withEnv(cell, { minimalApp: true }, async ({ kernel, app, leaf, token, ready, seen }) => {
      if (cell.emitter === 'optimized') expect(readKey(app, 'override')).toBeUndefined();
      const target = withLeaf ? leaf : app;
      expect(seen(target)).toBe('real-1');
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app, leaf);
      expect(seen(target)).toBe('fake');
      await clear(kernel);
      await ready(kernel, app, leaf);
      expect(seen(target)).toBe('real-2');
    });
  });

  it('disposed once, consumer first', async () => {
    await withEnv(cell, {}, async ({ built, kernel, app, leaf, token, ready, seen }) => {
      seen(leaf);
      const counter = { disposals: 0 };
      // `side` is a sibling: an async cell built its service at `initialize()`, so its place is not asserted.
      const chain = (): string[] => built.probe.log.filter((name) => name !== 'SideRep');
      await override(kernel, token('Clock'), mock('fake', counter));
      expect(chain()).toEqual(['Top', 'Rep', 'Clock']);
      await ready(kernel, app, leaf);
      seen(leaf);
      built.probe.log.length = 0;
      await clear(kernel);
      expect(chain()).toEqual(['Top', 'Rep']);
      expect(counter.disposals).toBe(0);
    });
  });

  it('child disposer failure', async () => {
    await withEnv(cell, {}, async ({ built, kernel, app, leaf, side, token, ready, seen }) => {
      seen(leaf);
      seen(side);
      built.probe.saved[1] = 'Rep';
      built.probe.fail = new Error('rep boom');
      let caught: unknown;
      await override(kernel, token('Clock'), mock('fake')).catch((error: unknown) => { caught = error; });
      expect(caught instanceof AggregateError ? caught.errors : caught).toEqual([built.probe.fail]);
      built.probe.fail = undefined;
      expect(built.probe.log).toEqual(expect.arrayContaining(['Top', 'Rep', 'SideRep', 'Clock']));
      await ready(kernel, side);
      expect(readKey(one(kernel, token('Clock')), 'id')).toBe('fake');
      expect(seen(side)).toBe('fake');
      expect(codeOf(() => one(app, token('Rep')))).toBe('NEO_CONTAINER_FAILED');
      // The failed `app` is skipped by the next call, its child `under` is not. An async `under` cannot initialize
      // again (it initializes `app` first): only a sync cell can read it.
      const under = cell.timing === 'sync' ? built.box('under') : undefined;
      const held = under && one(under, token('Own'));
      expect(await rejectionOf(clear(kernel))).toBeUndefined();
      await ready(kernel, side);
      if (under) expect(one(under, token('Own'))).not.toBe(held);
      expect(seen(side)).toBe('real-2');
      expect(codeOf(() => one(app, token('Rep')))).toBe('NEO_CONTAINER_FAILED');
    });
  });

  it('two child failures are both kept', async () => {
    await withEnv(cell, {}, async ({ built, kernel, app, side, token, ready, seen }) => {
      seen(app);
      seen(side);
      built.probe.saved[1] = 'Rep,SideRep';
      built.probe.fail = new Error('rep boom');
      let caught: unknown;
      await override(kernel, token('Clock'), mock('fake')).catch((error: unknown) => { caught = error; });
      const flat = (error: unknown): unknown[] => (error instanceof AggregateError ? error.errors.flatMap(flat) : [error]);
      expect(flat(caught)).toEqual([built.probe.fail, built.probe.fail]);
      built.probe.fail = undefined;
      await ready(kernel);
      expect(readKey(one(kernel, token('Clock')), 'id')).toBe('fake');
    });
  });

  it('own mock and parent mock', async () => {
    await withEnv(cell, {}, async ({ kernel, app, token, ready, seen }) => {
      await override(app, token('Other'), mock('child-fake'));
      await ready(app);
      expect(seen(app)).toBe('real-1');
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app);
      expect(seen(app)).toBe('fake');
      expect(readKey(one(app, token('Other')), 'id')).toBe('child-fake');
    });
  });

  it('live reset, dropped collected', async () => {
    const gc = collector();
    await withEnv(cell, {}, async ({ kernel, app, token, ready, seen }) => {
      const make = async (destroy: boolean): Promise<WeakRef<object>> => {
        const scope = scopeOf(app);
        await ready(scope);
        seen(scope);
        if (destroy) await method(scope, 'destroy');
        return new WeakRef(scope);
      };
      const dropped = await make(false);
      const destroyed = await make(true);
      expect(seen(app)).toBe('real-1');
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app);
      expect(seen(app)).toBe('fake');
      for (let turn = 0; turn < 3; turn += 1) {
        await new Promise((done) => setTimeout(done, 0));
        gc();
      }
      expect([dropped.deref(), destroyed.deref()]).toEqual([undefined, undefined]);
    });
  });

  it('adapter beside a real parent', async () => {
    await withEnv(cell, {}, async ({ kernel, side, token, ready, seen }) => {
      // The adapter is first in the list: it answers no token, and takes no registration.
      const adapter = { resolve: (): never => { const missing = new Error('not here'); missing.name = 'NeoServiceNotFoundError'; throw missing; } };
      const mixed = childOf(side, [adapter, kernel]);
      await ready(mixed);
      expect(seen(mixed)).toBe('real-1');
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, mixed);
      expect(seen(mixed)).toBe('fake');
    });
  });

  it('refused, then accepted call', async () => {
    await withEnv(cell, {}, async ({ kernel, app, token, ready }) => {
      const before = one(app, token('Rep'));
      const refused = await rejectionOf(overrideMany(kernel, [[token('Clock'), mock('a')], [token('Clock'), mock('b')]]));
      expect(refused?.code).toBe('NEO_OVERRIDE_DUPLICATE');
      await overrideMany(kernel, []);
      expect(one(app, token('Rep'))).toBe(before);
      await override(kernel, token('Clock'), mock('fake'));
      await ready(kernel, app);
      expect(one(app, token('Rep'))).not.toBe(before);
    });
  });
});

describe.each(ASYNC_CELLS.map((cell) => ({ cell, name: label(cell) })))('#584 $name', ({ cell }) => {
  it('async child initializes again', async () => {
    await withEnv(cell, {}, async ({ kernel, app, token, ready, seen }) => {
      seen(app);
      await override(kernel, token('Clock'), mock('fake'));
      expect(codeOf(() => one(app, token('Rep')))).toBe('NEO_NOT_INITIALIZED');
      await ready(app);
      expect(seen(app)).toBe('fake');
    });
  });

  it.each(['override', 'destroy'])('waits for a child whose %s is in flight', async (busy) => {
    await withEnv(cell, {}, async ({ built, kernel, app, token }) => {
      one(app, token('Rep'));
      built.probe.log.length = 0;
      // The disposer of `Rep` ends a timer later, so the call of the child is still running when the parent's starts.
      const first = Promise.resolve(method(app, busy, busy === 'override' ? [token('Other'), mock('child-fake')] : []));
      await override(kernel, token('Clock'), mock('fake'));
      expect(built.probe.log.filter((name) => name === 'Rep' || name === 'Clock')).toEqual(['Rep', 'Clock']);
      await first;
    });
  });

  it('waits for an initializing child', async () => {
    await withEnv(cell, {}, async ({ built, kernel, app, token, ready, seen }) => {
      const fresh = scopeOf(app);
      let open = (): void => {};
      built.probe.saved[0] = new Promise<void>((done) => { open = done; });
      try {
        const initializing = Promise.resolve(method(fresh, 'initialize'));
        const early = rejectionOf(initializing);
        await new Promise((done) => setTimeout(done, 0));
        const call = override(kernel, token('Clock'), mock('fake'));
        expect(codeOf(() => one(kernel, token('Clock')))).toBe('');
        expect((await rejectionOf(clear(kernel)))?.code).toBe('NEO_CONTAINER_BUSY');
        expect((await rejectionOf(Promise.resolve(method(kernel, 'destroy'))))?.code).toBe('NEO_CONTAINER_BUSY');
        open();
        expect(await early).toBeUndefined();
        await call;
        expect(codeOf(() => one(fresh, token('Rep')))).toBe('NEO_NOT_INITIALIZED');
        await ready(kernel, app, fresh);
        expect(seen(fresh)).toBe('fake');
        // No child is busy: the parent is armed at once.
        const next = clear(kernel);
        expect(codeOf(() => one(kernel, token('Clock')))).toBe('NEO_CONTAINER_BUSY');
        await next;
      } finally {
        open();
      }
    });
  });
});
