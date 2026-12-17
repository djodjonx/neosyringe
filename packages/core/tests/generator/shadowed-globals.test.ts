import { describe, expect, it } from 'vitest';
import {
  FULL_CELLS,
  MATRIX,
  call,
  destroyFailure,
  errorsOf,
  label,
  messages,
  readKey,
  withCell,
  type Env,
  type Parts,
} from '../helpers/t21-build';

/**
 * #278: the generated container reads the realm's globals, never a binding of the same name that the file of the container
 * declares. Every test declares a class named like a global in the file of the container, then reads what the container
 * does at the site where the generated text reads that global. The containers are reached through `Reflect` on `unknown`.
 */

/** `box.resolve(token)` for a token the module exports under `name`. */
function resolveOf(env: Env, name: string, owner: object = env.box): unknown {
  return env.read(env.token(name), owner);
}

/** What `action` throws, `undefined` when it does not throw. */
function failureOf(action: () => unknown): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

function messageOf(failure: unknown): string {
  const message: unknown = readKey(failure, 'message');
  return typeof message === 'string' ? message : '';
}

function objectOf(value: unknown, what: string): object {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} is not an object`);
  return value;
}

/** One class named like the global, declared in the file and nothing else. */
function shadow(name: string): string {
  return `export class ${name} { tag = 'mine'; }`;
}

describe('#278 A1 a class named Map in the file of the container resolves to the user class', () => {
  const MAP: Parts = {
    declarations: shadow('Map').replace("'mine'", "'my-map'"),
    injections: '{ token: Map },',
    roots: '[Map]',
  };
  for (const cell of MATRIX) {
    it(`class Map resolves ${label(cell)}`, () =>
      withCell(cell, MAP, (env) => {
        const first = resolveOf(env, 'Map');
        expect(readKey(first, 'tag')).toBe('my-map');
        expect(first).toBeInstanceOf(env.token('Map'));
        expect(resolveOf(env, 'Map'), 'a second resolve returns the same instance').toBe(first);
      }));
  }
});

describe('#278 A4 a class named Set in the file of the container: on(resolve) still works', () => {
  const SET: Parts = {
    declarations: shadow('Set'),
    injections: '{ token: Set },',
    roots: '[Set]',
  };
  for (const cell of FULL_CELLS) {
    it(`class Set on resolve ${label(cell)}`, () =>
      withCell(cell, SET, (env) => {
        const calls: unknown[][] = [];
        const stop: unknown = call(env.box, 'on', ['resolve', (...args: unknown[]) => { calls.push(args); }]);
        return Promise.resolve(stop).then((unsubscribe) => {
          expect(typeof unsubscribe, 'on() answers the unsubscribe function').toBe('function');
          const instance = resolveOf(env, 'Set');
          expect(calls, 'the listener is called once, with the token and the instance').toEqual([[env.token('Set'), instance]]);
          if (typeof unsubscribe === 'function') Reflect.apply(unsubscribe, undefined, []);
          resolveOf(env, 'Set');
          expect(calls, 'after the unsubscribe the listener is not called').toHaveLength(1);
        });
      }));
  }
});

describe('#278 A5 a class named Promise in the file of the container: initialize() with an async factory', () => {
  const PROMISE: Parts = {
    declarations: `${shadow('Promise')}
interface Warm { name: string }
const warm = useInterface<Warm>();`,
    injections: `{ token: Promise },
    { token: warm, useFactory: true, dependencies: [], provider: async () => { bump('warm'); return { name: 'warm' }; } },`,
    roots: '[Promise, warm]',
  };
  for (const cell of MATRIX) {
    it(`class Promise initialize ${label(cell)}`, () =>
      withCell(cell, PROMISE, async (env) => {
        await call(env.box, 'initialize');
        const warm = env.read(env.built.id('Warm'));
        expect(readKey(warm, 'name')).toBe('warm');
        await call(env.box, 'initialize');
        expect(env.count('warm'), 'a second initialize() does not run the factory again').toBe(1);
        expect(env.read(env.built.id('Warm')), 'a second initialize() leaves the same instance').toBe(warm);
      }));
  }
});

describe('#278 A6 a class named Error in the file of the container: the not-found message is unchanged', () => {
  const ERROR: Parts = {
    declarations: `${shadow('Error')}
export class Missing {}`,
    injections: '{ token: Error },',
    roots: '[Error]',
  };
  for (const cell of MATRIX) {
    it(`class Error not found ${label(cell)}`, () =>
      withCell(cell, ERROR, (env) => {
        const refused = failureOf(() => resolveOf(env, 'Missing'));
        const message = messageOf(refused);
        if (cell.mode === 'open') {
          expect(message).toContain('Service not found');
          expect(message).toContain('Missing');
          expect(readKey(refused, 'name')).toBe('NeoServiceNotFoundError');
        } else {
          // A closed container refuses a token that is not an exported root, with an error of the realm and its own message.
          expect(refused).toBeInstanceOf(Error);
          expect(message).toContain('NEO_ROOT_NOT_EXPORTED');
        }
      }));
  }
});

/** A factory of the child answers the resource of its `useContainer` parent: the value is borrowed, the child keeps it in a `WeakSet`. */
const WITH_PARENT: Parts = {
  declarations: `${shadow('WeakSet')}
interface Shared { tag: string }
const shared = useInterface<Shared>();`,
  before: `export class ParentRes { tag = 'parent'; }
export const parent = defineBuilderConfig({ name: 'T21Parent', injections: [{ token: ParentRes }] });`,
  options: 'useContainer: parent,',
  injections: `{ token: shared, useFactory: true, dependencies: [ParentRes], provider: (ctx) => ctx.resolve(ParentRes) },`,
  roots: '[shared]',
};

const BROKEN: Parts = {
  declarations: `${shadow('TypeError')}
export class Sibling { [Symbol.dispose](): void { log('sibling'); } }
interface Broken { id: string }
const broken = useInterface<Broken>();`,
  injections: `{ token: Sibling },
    { token: broken, useFactory: true, dependencies: [], provider: () => ({ id: 'broken', [Symbol.dispose]: 42 }) },`,
  roots: '[Sibling, broken]',
};

const TWO_FAILING: Parts = {
  declarations: `${shadow('AggregateError')}
export class First { dispose(): void { throw new globalThis.Error('first'); } }
export class Second { dispose(): void { throw new globalThis.Error('second'); } }`,
  injections: '{ token: First }, { token: Second },',
  roots: '[First, Second]',
};

/** An async factory makes the disposal read `Reflect`: the value is released through its `dispose()`. */
const REFLECT: Parts = {
  declarations: `${shadow('Reflect')}
interface Warm { name: string }
const warm = useInterface<Warm>();`,
  injections: `{ token: warm, useFactory: true, dependencies: [], provider: async () => ({ name: 'warm', dispose: () => { log('warm:disposed'); } }) },`,
  roots: '[warm]',
};

/** The parent is a `declareContainerTokens` container: its `resolveAll` answers a list, and the child reads it with `Array.isArray`. */
const LEGACY_LIST: Parts = {
  declarations: `${shadow('Array')}
function declareContainerTokens<T>(container: unknown): T { return container as T; }
export class Listed { tag = 'listed'; }
export const listed = new Listed();
export const legacyParent = { resolve: (): unknown => undefined, resolveAll: (): unknown => [listed] };
const legacy = declareContainerTokens<{ Listed: Listed }>(legacyParent);
export class Local {}`,
  options: 'useContainer: legacy,',
  injections: '{ token: Local },',
  roots: '[Local]',
};

/** A service and a class named like the global. */
function plainWith(name: string): Parts {
  return { declarations: `${shadow(name)}\nexport class Plain {}`, injections: '{ token: Plain },', roots: '[Plain]' };
}

/** A clock that answers 0, 10, 20... */
function counting(): () => number {
  let at = -10;
  return () => {
    at += 10;
    return at;
  };
}

/** The events a sink hears while the container constructs `Plain`; `now` is the clock of the subscription. */
function heardWhileResolving(env: Env, now?: () => number): unknown[] {
  const events: unknown[] = [];
  const observe: unknown = Reflect.get(env.box, 'observe');
  if (typeof observe !== 'function') throw new Error('observe is not a function');
  const stop: unknown = Reflect.apply(observe, env.box, [(event: unknown) => { events.push(event); }, now === undefined ? undefined : { now }]);
  try {
    resolveOf(env, 'Plain');
  } finally {
    if (typeof stop === 'function') Reflect.apply(stop, undefined, []);
  }
  return events;
}

function durationsOf(events: readonly unknown[]): unknown[] {
  return events.filter((event) => readKey(event, 'kind') === 'end').map((event) => readKey(event, 'durationMs'));
}

/** Runs `scenario` with `globalThis.performance` removed, and puts it back. */
async function withoutPerformance<T>(scenario: () => Promise<T> | T): Promise<T> {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { value: undefined, configurable: true, writable: true });
  try {
    return await scenario();
  } finally {
    if (saved === undefined) Reflect.deleteProperty(globalThis, 'performance');
    else Object.defineProperty(globalThis, 'performance', saved);
  }
}

describe('#278 A7 a class named like a global read by the generated text keeps the realm value at its site', () => {
  for (const cell of MATRIX) {
    it(`class WeakSet keeps its site ${label(cell)}`, () =>
      withCell(cell, WITH_PARENT, (env) => {
        const answered = env.read(env.built.id('Shared'));
        const fromParent = env.read(env.token('ParentRes'), objectOf(env.built.exports['parent'], 'the parent'));
        expect(answered, 'the child answers the instance of its parent').toBe(fromParent);
        expect(readKey(answered, 'tag')).toBe('parent');
      }));

    it(`class TypeError keeps its site ${label(cell)}`, () =>
      withCell(cell, BROKEN, async (env) => {
        resolveOf(env, 'Sibling');
        env.read(env.built.id('Broken'));
        const first = errorsOf(await destroyFailure(env.box))[0];
        expect(first).toBeInstanceOf(TypeError);
        expect(messages([first])).toEqual(['disposal protocol must be callable']);
      }));

    it(`class AggregateError keeps its site ${label(cell)}`, () =>
      withCell(cell, TWO_FAILING, async (env) => {
        resolveOf(env, 'First');
        resolveOf(env, 'Second');
        const rejected = await destroyFailure(env.box);
        expect(rejected).toBeInstanceOf(AggregateError);
        expect(messages(errorsOf(rejected)).sort()).toEqual(['first', 'second']);
      }));

    it(`class Symbol keeps its site ${label(cell)}`, () =>
      withCell(cell, plainWith('Symbol'), (env) => {
        expect(typeof Reflect.get(env.box, Symbol.asyncDispose), 'the container exposes asyncDispose').toBe('function');
      }));

    it(`class Reflect keeps its site ${label(cell)}`, () =>
      withCell(cell, REFLECT, async (env) => {
        await call(env.box, 'initialize');
        env.read(env.built.id('Warm'));
        expect(await destroyFailure(env.box)).toBeUndefined();
        expect(env.log()).toEqual(['warm:disposed']);
      }));

    it(`class Object keeps its site ${label(cell)}`, () =>
      withCell(cell, plainWith('Object'), (env) => {
        expect(typeof Reflect.get(env.box, Symbol.asyncDispose), 'the container exposes asyncDispose').toBe('function');
      }));

    // A closed container refuses a token that is not an exported root before it reaches these two sites: only the open cells can.
    if (cell.mode === 'open') {
      it(`class Array keeps its site ${label(cell)}`, () =>
        withCell(cell, LEGACY_LIST, async (env) => {
          const listed = await call(env.box, 'resolveAll', ['any token']);
          expect(listed, 'resolveAll answers the list of the parent').toEqual([env.built.exports['listed']]);
          expect(Array.isArray(listed) ? listed[0] : undefined).toBe(env.built.exports['listed']);
        }));

      it(`class String keeps its site ${label(cell)}`, () =>
        withCell(cell, plainWith('String'), (env) => {
          const refused = failureOf(() => env.read({}));
          expect(messageOf(refused)).toContain('Service not found');
          expect(messageOf(refused)).toContain('[object Object]');
        }));
    }

    it(`class Number keeps its site ${label(cell)}`, () =>
      withCell(cell, plainWith('Number'), (env) => {
        const events = heardWhileResolving(env, counting());
        expect(durationsOf(events), 'the construction of Plain took one tick of the clock').toEqual([10]);
      }, { observation: true }));

    it(`class Math keeps its site ${label(cell)}`, () =>
      withCell(cell, plainWith('Math'), (env) => {
        const events = heardWhileResolving(env, counting());
        expect(durationsOf(events), 'the construction of Plain took one tick of the clock').toEqual([10]);
      }, { observation: true }));

    it(`class Date keeps its site ${label(cell)}`, () =>
      withoutPerformance(() =>
        withCell(cell, plainWith('Date'), (env) => {
          const events = heardWhileResolving(env);
          const [duration] = durationsOf(events);
          expect(typeof duration, 'the default clock falls back to Date.now() and the end has a duration').toBe('number');
        }, { observation: true })));
  }
});
