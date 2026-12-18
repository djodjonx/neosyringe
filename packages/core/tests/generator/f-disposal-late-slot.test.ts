import { describe, expect, it } from 'vitest';
import { Generator } from '../../src/generator/Generator';
import {
  HEAD,
  MATRIX,
  analyse,
  call,
  capabilitySymbol,
  destroyFailure,
  errorsOf,
  label,
  readKey,
  serviceOf,
  sourceFor,
  withCell,
  type Cell,
  type Env,
  type Parts,
} from '../helpers/t21-build';

/**
 * The shared disposal member of a generated class (`_neoDisposeSlot`, contributing/benchmarks/stage-f-compile-overhead.md) at
 * runtime, on the paths of it that the stage F change touched: a LATE slot (a slot disposed after an asynchronously
 * disposable consumer, which is awaited at once), a guarded slot whose value has no disposer, and a slot whose instance was
 * never built. Each test runs on both emitters, full and minimal, open and closed, and on a graph with and without an
 * async factory (a sync and an async container write the destroy differently). Containers are reached through `Reflect`.
 */

const SHAPES: ReadonlyArray<{ title: string; async: boolean }> = [
  { title: 'sync graph', async: false },
  { title: 'async graph', async: true },
];

/** `Warm` makes the container async: its factory is async, so the container must be initialized before it resolves. */
function parts(shape: { async: boolean }, declarations: string, injections: string, roots: string): Parts {
  const warm = shape.async
    ? {
        declarations: `interface IWarm { name: string }
const warm = useInterface<IWarm>();
`,
        injections: `{ token: warm, useFactory: true, dependencies: [], provider: async () => ({ name: 'warm' }) },`,
        roots: ', warm',
      }
    : { declarations: '', injections: '', roots: '' };
  return {
    declarations: `${warm.declarations}${declarations}`,
    injections: `${warm.injections}\n    ${injections}`,
    roots: `[${roots}${warm.roots}]`,
  };
}

async function ready(env: Env, shape: { async: boolean }): Promise<void> {
  if (shape.async) await call(env.box, 'initialize');
}

/** `Late` is disposed asynchronously and depends on `Dep`: the slot of `Dep` is late, it waits for the slot of `Late`. */
const CONSUMER = `
export class Dep { dispose(): void { log('dispose:Dep'); } }
export class Late {
  constructor(readonly dep: Dep) {}
  async [Symbol.asyncDispose](): Promise<void> { log('start:Late'); await Promise.resolve(); await Promise.resolve(); log('end:Late'); }
}
`;

const REJECTING_CONSUMER = `
export class Dep { dispose(): void { log('dispose:Dep'); } }
export class Late {
  constructor(readonly dep: Dep) {}
  async [Symbol.asyncDispose](): Promise<void> { await Promise.resolve(); log('refused:Late'); throw new Error('late refused'); }
}
`;

function expectLate(env: Env): void {
  capabilitySymbol(env.built, 'Late');
  expect(readKey(serviceOf(env.built, 'Late'), 'isAsyncDisposable'), 'Late is asynchronously disposable').toBe(true);
}

describe('L1 a dependency of an asynchronously disposable consumer is disposed after the consumer settles', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L1 destroy waits for the late slot before the next one runs (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, CONSUMER, '{ token: Late }, { token: Dep },', 'Late, Dep'), async (env) => {
          expectLate(env);
          await ready(env, shape);
          env.read(env.token('Late'));
          await call(env.box, 'destroy');
          expect(env.log(), 'Dep is disposed once Late has ended').toEqual(['start:Late', 'end:Late', 'dispose:Dep']);
        }));
    }
  }
});

describe('L2 the rejection of a late slot is gathered, and the slots after it still run', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L2 destroy rejects with the error of the late disposer and still disposes the dependency (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, REJECTING_CONSUMER, '{ token: Late }, { token: Dep },', 'Late, Dep'), async (env) => {
          expectLate(env);
          await ready(env, shape);
          env.read(env.token('Late'));
          const rejected = await destroyFailure(env.box);
          expect(rejected, 'destroy rejects').toBeInstanceOf(AggregateError);
          const errors: unknown = readKey(rejected, 'errors');
          expect(Array.isArray(errors) ? errors.map((error: unknown) => readKey(error, 'message')) : errors).toEqual(['late refused']);
          expect(env.log(), 'the dependency is released after the late disposer failed').toEqual(['refused:Late', 'dispose:Dep']);
        }));
    }
  }
});

const NO_DISPOSER = `
interface Plain { name: string }
const plain = useInterface<Plain>();
`;

describe('L3 a guarded slot whose value has no disposer is not a disposal', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L3 destroy resolves and reports nothing for a factory value with no disposer (${shape.title}, ${label(cell)})`, () =>
        withCell(
          cell,
          parts(shape, NO_DISPOSER, "{ token: plain, useFactory: true, dependencies: [], provider: () => ({ name: 'plain' }) },", 'plain'),
          async (env) => {
            await ready(env, shape);
            env.read(env.built.id('Plain'));
            expect(await destroyFailure(env.box), 'a value with nothing to call is not an error').toBeUndefined();
            expect(env.log()).toEqual([]);
          },
        ));
    }
  }
});

const NEVER_BUILT = `
export class Never { dispose(): void { log('dispose:Never'); } }
export class Built { dispose(): void { log('dispose:Built'); } }
`;

describe('L4 a slot whose instance was never built disposes nothing and fails nothing', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L4 destroy skips the registration nobody resolved (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, NEVER_BUILT, '{ token: Never }, { token: Built },', 'Never, Built'), async (env) => {
          await ready(env, shape);
          env.read(env.token('Built'));
          expect(await destroyFailure(env.box), 'a registration with no instance is not a failure').toBeUndefined();
          expect(env.log(), 'only what was built is disposed').toEqual(['dispose:Built']);
        }));
    }
  }
});

/** `Server` disposes asynchronously and reaches `Connection` only through `Repository`, which has no disposer. */
const THROUGH_PLAIN = `
export class Connection { dispose(): void { log('dispose:Connection'); } }
export class Repository { constructor(readonly connection: Connection) {} }
export class Server {
  constructor(readonly repository: Repository) {}
  async dispose(): Promise<void> { log('start:Server'); await Promise.resolve(); await Promise.resolve(); log('end:Server'); }
}
`;

const THROUGH_PLAIN_INJECTIONS = '{ token: Server }, { token: Repository }, { token: Connection },';

describe('L5 destroy disposes the server, waits, then the connection', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L5 destroy disposes the server, waits, then the connection (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, THROUGH_PLAIN, THROUGH_PLAIN_INJECTIONS, 'Server'), async (env) => {
          await ready(env, shape);
          env.read(env.token('Server'));
          await call(env.box, 'destroy');
          expect(env.log(), 'the connection stays until the server disposer has ended').toEqual([
            'start:Server',
            'end:Server',
            'dispose:Connection',
          ]);
        }));
    }
  }

  it('L5 a scope destroy keeps that order (sync graph, reference full open)', () =>
    withCell(MATRIX[0]!, parts(SHAPES[0]!, THROUGH_PLAIN, THROUGH_PLAIN_INJECTIONS, 'Server'), async (env) => {
      const scope = await call(env.box, 'createScope');
      if (typeof scope !== 'object' || scope === null) throw new Error('createScope returned nothing');
      try {
        env.read(env.token('Server'), scope);
        await call(scope, 'destroy');
        expect(env.log(), 'a scope disposes the server before the connection').toEqual([
          'start:Server',
          'end:Server',
          'dispose:Connection',
        ]);
      } finally {
        await call(scope, 'destroy');
      }
    }));
});

describe('L1b a second destroy logs nothing more', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L1b a second destroy logs nothing more (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, CONSUMER, '{ token: Late }, { token: Dep },', 'Late, Dep'), async (env) => {
          expectLate(env);
          await ready(env, shape);
          env.read(env.token('Late'));
          await call(env.box, 'destroy');
          const first = [...env.log()];
          expect(first, 'the direct dependency still waits for Late').toEqual(['start:Late', 'end:Late', 'dispose:Dep']);
          await call(env.box, 'destroy');
          expect(env.log(), 'a second destroy adds nothing').toEqual(first);
        }));
    }
  }
});

const GATEWAY = `
interface Middleware { name: string }
const middleware = useInterface<Middleware>();
export class One implements Middleware { name = 'one'; dispose(): void { log('dispose:Middleware:One'); } }
export class Two implements Middleware { name = 'two'; dispose(): void { log('dispose:Middleware:Two'); } }
export class Pipeline { constructor(readonly list: Middleware[]) {} }
export class Gateway {
  constructor(readonly pipeline: Pipeline) {}
  async dispose(): Promise<void> { log('start:Gateway'); await Promise.resolve(); await Promise.resolve(); log('end:Gateway'); }
}
`;

const GATEWAY_INJECTIONS = `{ token: middleware, provider: One, multi: true },
    { token: middleware, provider: Two, multi: true },
    { token: Pipeline, useFactory: true, dependencies: [{ all: middleware }], provider: () => new Pipeline([]) },
    { token: Gateway },`;

describe('L6 every middleware is disposed after the gateway settles', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L6 every middleware is disposed after the gateway settles (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, GATEWAY, GATEWAY_INJECTIONS, 'Gateway'), async (env) => {
          await ready(env, shape);
          env.read(env.token('Gateway'));
          await call(env.box, 'destroy');
          expect(env.log(), 'both contributions wait until the gateway has ended').toEqual([
            'start:Gateway',
            'end:Gateway',
            'dispose:Middleware:One',
            'dispose:Middleware:Two',
          ]);
        }));
    }
  }
});

const MULTI_PAIR = `
interface A { n: number }
interface B { n: number }
const a = useInterface<A>();
const b = useInterface<B>();
export class Consumer { constructor(readonly list: A[]) {} dispose(): void { log('dispose:Consumer'); } }
export class FromA { n = 1; dispose(): void { log('dispose:FromA'); } }
export class Quiet { n = 1; }
export class FromB {
  n = 1;
  constructor(readonly consumer: Consumer) {}
  async dispose(): Promise<void> { log('dispose:FromB'); await Promise.resolve(); }
}
`;

const MULTI_PAIR_INJECTIONS = `{ token: b, provider: FromB, multi: true },
    { token: a, provider: FromA, multi: true },
    { token: Consumer, useFactory: true, dependencies: [{ all: a }], provider: () => new Consumer([]) },`;

const MULTI_PAIR_EMPTY = `{ token: b, provider: FromB, multi: true },
    { token: a, provider: Quiet, multi: true },
    { token: Consumer, useFactory: true, dependencies: [{ all: a }], provider: () => new Consumer([]) },`;

describe('L7 a consumer of all a is disposed before a and after b', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L7 a consumer of all a is disposed before a and after b (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, MULTI_PAIR, MULTI_PAIR_INJECTIONS, '{ all: b }, Consumer'), async (env) => {
          await ready(env, shape);
          await call(env.box, 'resolveAll', [env.built.id('B')]);
          await call(env.box, 'destroy');
          expect(env.log(), 'b, then the consumer, then a').toEqual(['dispose:FromB', 'dispose:Consumer', 'dispose:FromA']);
        }));

      it(`L7 empty a contribution with no disposer logs b then the consumer (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, MULTI_PAIR, MULTI_PAIR_EMPTY, '{ all: b }, Consumer'), async (env) => {
          await ready(env, shape);
          await call(env.box, 'resolveAll', [env.built.id('B')]);
          await call(env.box, 'destroy');
          expect(env.log(), 'a contribution with no disposer is absent').toEqual(['dispose:FromB', 'dispose:Consumer']);
        }));
    }
  }
});

/** Two disposable classes and 4998 classes with no disposer between them: 5000 registrations. */
const CHAIN = 5000;

function chainParts(shape: { async: boolean }): Parts {
  const lines: string[] = ['export class Leaf { dispose(): void { log("dispose:Leaf"); } }'];
  for (let index = 0; index < CHAIN - 2; index += 1) {
    const next = index === 0 ? 'Leaf' : `N${index - 1}`;
    lines.push(`class N${index} { constructor(readonly d: ${next}) {} }`);
  }
  lines.push(
    `export class Dependent { constructor(readonly d: N${CHAIN - 3}) {} async dispose(): Promise<void> { log('start:Dependent'); await Promise.resolve(); log('end:Dependent'); } }`,
  );
  const tokens = ['Leaf', ...Array.from({ length: CHAIN - 2 }, (_, index) => `N${index}`), 'Dependent'];
  return parts(
    shape,
    lines.join('\n'),
    tokens.map((name) => `{ token: ${name} },`).join('\n    '),
    'Dependent',
  );
}

/** The destroy text of one cell. The container is not built and not run. */
function emittedDestroy(cell: Cell, shape: { async: boolean }): string {
  const graphs = analyse(sourceFor(cell, chainParts(shape)).slice(HEAD.length));
  const graph = graphs[0];
  if (!graph) throw new Error('missing chain graph');
  return new Generator(graph, true, undefined, false, false, cell.emitter).generate();
}

describe('L8 a chain of 5000 classes with no disposer between two disposable ones', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(
        `L8 the dependent slot is written before the dependency (${shape.title}, ${label(cell)})`,
        () => {
          const text = emittedDestroy(cell, shape);
          // A slot reads its instance through `_neoTake(<key>, ...)` or, for a sync class singleton, `_neoTakeSlot(<n>, ...)`: the key is
          // stored in `__neoK` first in both, and a failed disposal reports it.
          const dependent = text.search(/__neoK = Dependent|_neoTake\(Dependent/);
          const leaf = text.search(/__neoK = Leaf|_neoTake\(Leaf/);
          expect(dependent, 'the dependent slot is in the destroy text').toBeGreaterThanOrEqual(0);
          expect(leaf, 'the dependency slot is in the destroy text').toBeGreaterThanOrEqual(0);
          expect(dependent, 'Dependent is written before Leaf').toBeLessThan(leaf);
        },
        180_000,
      );
    }
  }
});

const REJECTING_SERVER = `
export class Connection { dispose(): void { log('dispose:Connection'); } }
export class Repository { constructor(readonly connection: Connection) {} }
export class Server {
  constructor(readonly repository: Repository) {}
  async dispose(): Promise<void> { await Promise.resolve(); log('refused:Server'); throw new Error('server refused'); }
}
`;

describe('L9 a rejecting server disposer still disposes the connection after it', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`L9 a rejecting server disposer still disposes the connection after it (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, REJECTING_SERVER, THROUGH_PLAIN_INJECTIONS, 'Server'), async (env) => {
          await ready(env, shape);
          env.read(env.token('Server'));
          const rejected = await destroyFailure(env.box);
          expect(rejected, 'destroy rejects').toBeInstanceOf(AggregateError);
          expect(errorsOf(rejected), 'one error is gathered').toHaveLength(1);
          expect(env.log(), 'the connection is disposed after the server refused').toEqual(['refused:Server', 'dispose:Connection']);
        }));
    }
  }
});

/**
 * A factory-built slot is awaited before the slots after it (F1–F4). `open` releases a disposer the test holds.
 * `flush` drains the microtasks already queued and does not wait on a clock.
 */
const GATES = `const held = new Map<string, () => void>();
const gate = (n: string) => new Promise<void>((r) => { held.set(n, r); });
export const open = (n: string): void => { held.get(n)?.(); };
`;

const POOL = `${GATES}
interface Pool { dispose(): Promise<void> }
const pool = useInterface<Pool>();
export class Socket { dispose(): void { log('dispose:Socket'); } }
`;

const POOL_INJECTIONS = `{ token: Socket }, { token: pool, useFactory: true, dependencies: [Socket], provider: (ctx) => { ctx.resolve(Socket); return { async dispose() { log('start:Pool'); await gate('Pool'); log('end:Pool'); } }; } },`;

const POOL_MULTI_INJECTIONS = `{ token: Socket }, { token: pool, multi: true, useFactory: true, dependencies: [Socket], provider: (ctx) => { ctx.resolve(Socket); return { async dispose() { log('start:Pool'); await gate('Pool'); log('end:Pool'); } }; } },`;

const REJECTING_POOL = `${GATES}
interface Pool { dispose(): Promise<void> }
const pool = useInterface<Pool>();
export class Socket { dispose(): void { log('dispose:Socket'); } }
`;

const REJECTING_POOL_INJECTIONS = `{ token: Socket }, { token: pool, useFactory: true, dependencies: [Socket], provider: (ctx) => { ctx.resolve(Socket); return { async dispose() { await Promise.resolve(); await Promise.resolve(); log('refused:Pool'); throw new Error('pool refused'); } }; } },`;

const PAIR = `${GATES}
interface A { name: string }
interface B { name: string }
const a = useInterface<A>();
const b = useInterface<B>();
`;

const PAIR_INJECTIONS = `{ token: a, useFactory: true, dependencies: [], provider: () => ({ async dispose() { log('start:A'); await gate('A'); log('end:A'); } }) },
    { token: b, useFactory: true, dependencies: [], provider: () => ({ async dispose() { log('start:B'); await gate('B'); log('end:B'); } }) },`;

const SYNC_POOL = `
interface Pool { dispose(): void }
const pool = useInterface<Pool>();
export class Socket { dispose(): void { log('dispose:Socket'); } }
`;

const SYNC_POOL_INJECTIONS = `{ token: Socket }, { token: pool, useFactory: true, dependencies: [Socket], provider: (ctx) => { ctx.resolve(Socket); return { dispose() { log('dispose:Pool'); } }; } },`;

const PLAIN_OVER_SOCKET = `
interface Plain { name: string }
const plain = useInterface<Plain>();
export class Socket { dispose(): void { log('dispose:Socket'); } }
`;

const PLAIN_OVER_SOCKET_INJECTIONS = `{ token: Socket }, { token: plain, useFactory: true, dependencies: [Socket], provider: (ctx) => { ctx.resolve(Socket); return { name: 'plain' }; } },`;

function flush(): Promise<void> {
  return new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
}

/** Opens one gate through the exported `open`. */
function openGate(env: Env, name: string): void {
  const open = env.token('open');
  if (typeof open !== 'function') throw new Error('open is not a function');
  Reflect.apply(open, undefined, [name]);
}

/** Releases every named gate. A missing `open` is ignored so a failed build is not hidden. */
function release(env: Env, names: readonly string[]): void {
  const open = env.token('open');
  if (typeof open !== 'function') return;
  for (const name of names) Reflect.apply(open, undefined, [name]);
}

describe('F1 a factory-built pool is disposed before its socket', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`F1 destroy waits for a factory-built pool before its socket (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, POOL, POOL_INJECTIONS, 'pool'), async (env) => {
          try {
            await ready(env, shape);
            env.read(env.built.id('Pool'));
            const done = call(env.box, 'destroy');
            await flush();
            expect(env.log(), 'the socket is still open while the pool disposer is pending').toEqual(['start:Pool']);
            openGate(env, 'Pool');
            await done;
            expect(env.log(), 'the socket is disposed once the pool disposer has ended').toEqual([
              'start:Pool',
              'end:Pool',
              'dispose:Socket',
            ]);
          } finally {
            release(env, ['Pool']);
          }
        }));
    }
  }

  it('F1 a scope destroy keeps that order (sync graph, reference full open)', () =>
    withCell(MATRIX[0]!, parts(SHAPES[0]!, POOL, POOL_INJECTIONS, 'pool'), async (env) => {
      const scope = await call(env.box, 'createScope');
      if (typeof scope !== 'object' || scope === null) throw new Error('createScope returned nothing');
      try {
        env.read(env.built.id('Pool'), scope);
        const done = call(scope, 'destroy');
        await flush();
        expect(env.log(), 'the socket is still open while the pool disposer is pending').toEqual(['start:Pool']);
        openGate(env, 'Pool');
        await done;
        expect(env.log(), 'a scope disposes the pool before the socket').toEqual(['start:Pool', 'end:Pool', 'dispose:Socket']);
      } finally {
        release(env, ['Pool']);
        await call(scope, 'destroy');
      }
    }));

  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`F1 a multi pool contribution waits too (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, POOL, POOL_MULTI_INJECTIONS, '{ all: pool }'), async (env) => {
          try {
            await ready(env, shape);
            await call(env.box, 'resolveAll', [env.built.id('Pool')]);
            const done = call(env.box, 'destroy');
            await flush();
            expect(env.log(), 'the socket is still open while the pool disposer is pending').toEqual(['start:Pool']);
            openGate(env, 'Pool');
            await done;
            expect(env.log(), 'the socket is disposed once the multi pool disposer has ended').toEqual([
              'start:Pool',
              'end:Pool',
              'dispose:Socket',
            ]);
          } finally {
            release(env, ['Pool']);
          }
        }));
    }
  }
});

describe('F2 a rejecting factory disposer is gathered and the dependency still runs', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`F2 a rejecting pool disposer is gathered and the socket still disposed (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, REJECTING_POOL, REJECTING_POOL_INJECTIONS, 'pool'), async (env) => {
          await ready(env, shape);
          env.read(env.built.id('Pool'));
          const rejected = await destroyFailure(env.box);
          expect(rejected, 'destroy rejects').toBeInstanceOf(AggregateError);
          const errors: unknown = readKey(rejected, 'errors');
          expect(Array.isArray(errors) ? errors.map((error: unknown) => readKey(error, 'message')) : errors).toEqual(['pool refused']);
          expect(env.log(), 'the socket is disposed after the pool disposer refused').toEqual(['refused:Pool', 'dispose:Socket']);
        }));
    }
  }
});

describe('F3 factory resources with no dependency stay concurrent', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`F3 two factory resources with no dependency stay concurrent (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, PAIR, PAIR_INJECTIONS, 'a, b'), async (env) => {
          try {
            await ready(env, shape);
            env.read(env.built.id('A'));
            env.read(env.built.id('B'));
            const done = call(env.box, 'destroy');
            await flush();
            expect(env.log(), 'both disposers have started').toEqual(expect.arrayContaining(['start:A', 'start:B']));
            expect(env.log(), 'neither disposer has ended').toHaveLength(2);
            openGate(env, 'A');
            openGate(env, 'B');
            await done;
          } finally {
            release(env, ['A', 'B']);
          }
        }));
    }
  }
});

describe('F4 a factory value that does not return a promise keeps the previous order', () => {
  for (const cell of MATRIX) {
    for (const shape of SHAPES) {
      it(`F4 a factory value with a sync disposer over a disposable class keeps the order (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, SYNC_POOL, SYNC_POOL_INJECTIONS, 'pool'), async (env) => {
          await ready(env, shape);
          env.read(env.built.id('Pool'));
          expect(await destroyFailure(env.box), 'a synchronous disposer is not a failure').toBeUndefined();
          expect(env.log(), 'the pool is disposed before the socket').toEqual(['dispose:Pool', 'dispose:Socket']);
        }));

      it(`F4 a factory value with no disposer over a disposable class (${shape.title}, ${label(cell)})`, () =>
        withCell(cell, parts(shape, PLAIN_OVER_SOCKET, PLAIN_OVER_SOCKET_INJECTIONS, 'plain'), async (env) => {
          await ready(env, shape);
          env.read(env.built.id('Plain'));
          expect(await destroyFailure(env.box), 'a value with nothing to call is not an error').toBeUndefined();
          expect(env.log(), 'only the socket is disposed').toEqual(['dispose:Socket']);
        }));
    }
  }
});
