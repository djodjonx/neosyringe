import { beforeAll, describe, expect, it } from 'vitest';
import { EMITTERS, HEAD, build, method, rejectionOf, type Built, type Emitter } from '../helpers/e17-build';
import { warmLibCache } from '../fastProgram';

/**
 * #575: a class and its `useInterface<T>()` key are one token for `override` and `overrideMany`. Every case runs the
 * built container and reads the mock IN the service that takes the clock, not only by `resolve`.
 */

const PREFIX = `${HEAD}
import { definePartialConfig } from '@djodjonx/neosyringe';
function definePartialConfig(config: any) { return config; }
`;

const METHODS = ['override', 'overrideMany'] as const;
type Method = (typeof METHODS)[number];

interface Cell {
  emitter: Emitter;
  closed: boolean;
  async: boolean;
}

const CELLS: readonly Cell[] = EMITTERS.flatMap((emitter) =>
  [false, true].flatMap((closed) => [false, true].map((async) => ({ emitter, closed, async }))));

const nameOf = (cell: Cell, via: string): string =>
  `${cell.emitter} ${cell.closed ? 'closed' : 'open'} ${cell.async ? 'async' : 'sync'} ${via}`;

/** How `Clock` is registered. */
type Registered = 'class' | 'interface';

function source(cell: Cell, registered: Registered): string {
  const clock = registered === 'class' ? '{ token: Clock }' : '{ token: useInterface<Clock>(), provider: Clock }';
  const start = cell.async ? '{ token: Start, useFactory: true, dependencies: [], provider: async () => new Start() },' : '';
  return `${PREFIX}
class Clock { readonly name: string = 'real'; }
class Service { constructor(readonly clock: Clock) {} }
class Start {}
export const K = { Clock, Service };
export const box = defineBuilderConfig({
  name: 'Spelled',
  optimization: ${cell.closed ? "{ mode: 'closed', roots: [Service] }" : "{ mode: 'open' }"},
  injections: [${clock}, { token: Service }, ${start}],
});
`;
}

function classOf(built: Built, name: string): unknown {
  return (built.exports.K as Record<string, unknown>)[name];
}

/** The spelling of `name` that the registration does not write. */
function otherKey(built: Built, registered: Registered, name: string): unknown {
  return registered === 'class' ? built.id(name) : classOf(built, name);
}

/** The spelling the registration writes. */
function ownKey(built: Built, registered: Registered, name: string): unknown {
  return registered === 'class' ? classOf(built, name) : built.id(name);
}

async function install(box: object, via: Method, entries: readonly (readonly [unknown, unknown])[]): Promise<void> {
  if (via === 'overrideMany') {
    await method(box, 'overrideMany', [entries.map(([token, value]) => [token, () => value])]);
    return;
  }
  for (const [token, value] of entries) await method(box, 'override', [token, () => value]);
}

async function ready(box: object, async: boolean): Promise<void> {
  if (async) await method(box, 'initialize');
}

const read = (box: object, token: unknown): any => method(box, 'resolve', [token]);

async function withBoxes<T>(text: string, emitter: Emitter, scenario: (built: Built) => Promise<T>): Promise<T> {
  const built = build(text, { emitter, testOverrides: true });
  try {
    return await scenario(built);
  } finally {
    await built.close();
  }
}

/** The mock that the service of each cell holds after the clock is overridden in its other spelling. */
async function seenByConsumer(registered: Registered): Promise<Record<string, string>> {
  const seen: Record<string, string> = {};
  for (const cell of CELLS) {
    for (const via of METHODS) {
      await withBoxes(source(cell, registered), cell.emitter, async (built) => {
        const box = built.box();
        await ready(box, cell.async);
        // A cached singleton before the override: the transition drops it.
        read(box, classOf(built, 'Service'));
        await install(box, via, [[otherKey(built, registered, 'Clock'), { name: 'mock' }]]);
        await ready(box, cell.async);
        seen[nameOf(cell, via)] = read(box, classOf(built, 'Service')).clock.name;
      });
    }
  }
  return seen;
}

const everyCell = (value: string): Record<string, string> =>
  Object.fromEntries(CELLS.flatMap((cell) => METHODS.map((via) => [nameOf(cell, via), value])));

const PARTIAL_AND_PARENT = `${PREFIX}
class Clock { readonly name: string = 'clock'; }
class Rng { readonly name: string = 'rng'; }
class Disk { readonly name: string = 'disk'; }
class Net { readonly name: string = 'net'; }
class Timer {}
class Service { constructor(readonly clock: Clock, readonly rng: Rng, readonly disk: Disk, readonly net: Net) {} }
export const K = { Clock, Rng, Disk, Net, Timer, Service };
const part = definePartialConfig({ injections: [{ token: Clock }, { token: useInterface<Rng>(), provider: Rng }] });
export const parent = defineBuilderConfig({
  name: 'Parent',
  injections: [{ token: Disk }, { token: useInterface<Net>(), provider: Net }],
});
export const box = defineBuilderConfig({
  name: 'Child',
  useContainer: parent,
  extends: [part],
  injections: [{ token: Service }, { token: Timer, useExisting: Disk }],
});
`;

/** `Clock` is declared after the container: its class is not bound when the container is built. */
const LATE = `${PREFIX}
class Service { constructor(readonly clock: Clock) {} }
export const box = defineBuilderConfig({
  name: 'Late',
  injections: [{ token: useInterface<Clock>(), provider: Clock }, { token: Service }],
});
class Clock { readonly name: string = 'real'; }
export const K = { Clock, Service };
`;

/** More rows than the linear cases hold: the shared table. */
const FILLERS = Array.from({ length: 130 }, (_, index) => `S${index}`);
const TABLE = `${PREFIX}
class Clock { readonly name: string = 'real'; }
class Rng { readonly name: string = 'real'; }
class Service { constructor(readonly clock: Clock, readonly rng: Rng) {} }
${FILLERS.map((name) => `class ${name} {}`).join('\n')}
export const K = { Clock, Rng, Service };
export const box = defineBuilderConfig({
  name: 'Table',
  injections: [
    { token: Clock },
    { token: useInterface<Rng>(), provider: Rng },
    { token: Service },
    ${FILLERS.map((name) => `{ token: ${name} },`).join('\n    ')}
  ],
});
`;

const MULTI_AND_ALIAS = `${PREFIX}
class Plugin { readonly name: string = 'plugin'; }
class Step { readonly name: string = 'step'; }
class Clock { disposed = 0; dispose(): void { this.disposed += 1; } }
class Timer {}
export const K = { Plugin, Step, Clock, Timer };
export const box = defineBuilderConfig({
  name: 'Spelled',
  injections: [
    { token: Clock },
    { token: Plugin, multi: true },
    { token: useInterface<Step>(), provider: Step, multi: true },
    { token: Timer, useExisting: Clock },
  ],
});
`;

describe('an override in the other spelling of a token', () => {
  beforeAll(() => {
    warmLibCache();
  });

  it('interface token over a class registration', async () => {
    expect(await seenByConsumer('class')).toEqual(everyCell('mock'));
  }, 240_000);

  it('class over an interface registration', async () => {
    expect(await seenByConsumer('interface')).toEqual(everyCell('mock'));
  }, 240_000);

  it('clearOverrides restores both spellings', async () => {
    const text = `${PREFIX}
class Clock { readonly name: string = 'real'; }
class Service { constructor(readonly clock: Clock) {} }
export const K = { Clock, Service };
export const byClass = defineBuilderConfig({ name: 'ByClass', injections: [{ token: Clock }, { token: Service }] });
export const byInterface = defineBuilderConfig({
  name: 'ByInterface',
  injections: [{ token: useInterface<Clock>(), provider: Clock }, { token: Service }],
});
`;
    for (const emitter of EMITTERS) {
      await withBoxes(text, emitter, async (built) => {
        const boxes: readonly (readonly [object, Registered])[] = [[built.box('byClass'), 'class'], [built.box('byInterface'), 'interface']];
        const service = classOf(built, 'Service');
        const names = (): string[] => boxes.map(([box]) => read(box, service).clock.name);
        for (const [box, registered] of boxes) await install(box, 'override', [[otherKey(built, registered, 'Clock'), { name: registered }]]);
        const mocked = names();
        for (const [box] of boxes) await method(box, 'clearOverrides');

        expect([mocked, names()], emitter).toEqual([['class', 'interface'], ['real', 'real']]);
      });
    }
  }, 120_000);

  it('partial, parent, late, table', async () => {
    const mock = (name: string): { name: string } => ({ name: `mock ${name}` });
    for (const emitter of EMITTERS) {
      for (const via of METHODS) {
        const label = `${emitter} ${via}`;
        await withBoxes(PARTIAL_AND_PARENT, emitter, async (built) => {
          const box = built.box();
          const parent = built.box('parent');
          // `Clock` and `Rng` come from the partial, `Disk` and `Net` from the parent.
          await install(box, via, [
            [built.id('Clock'), mock('clock')],
            [classOf(built, 'Rng'), mock('rng')],
            [built.id('Disk'), mock('disk')],
            [classOf(built, 'Net'), mock('net')],
          ]);
          const service = read(box, classOf(built, 'Service'));

          expect([service.clock.name, service.rng.name, service.disk.name, service.net.name], label)
            .toEqual(['mock clock', 'mock rng', 'mock disk', 'mock net']);
          expect([read(box, classOf(built, 'Disk')).name, read(box, built.id('Net')).name, read(box, classOf(built, 'Timer')).name], label)
            .toEqual(['mock disk', 'mock net', 'mock disk']);
          expect([read(parent, classOf(built, 'Disk')).name, read(parent, built.id('Net')).name], `${label}: the parent`)
            .toEqual(['disk', 'net']);
        });
        await withBoxes(LATE, emitter, async (built) => {
          const box = built.box();
          await install(box, via, [[classOf(built, 'Clock'), mock('late')]]);

          expect(read(box, classOf(built, 'Service')).clock.name, `${label}: late`).toBe('mock late');
        });
        await withBoxes(TABLE, emitter, async (built) => {
          const box = built.box();
          await install(box, via, [[built.id('Clock'), mock('clock')], [classOf(built, 'Rng'), mock('rng')]]);
          const service = read(box, classOf(built, 'Service'));

          expect([service.clock.name, service.rng.name], `${label}: table`).toEqual(['mock clock', 'mock rng']);
        });
      }
    }
  }, 240_000);

  it('multi and alias in the other spelling', async () => {
    for (const emitter of EMITTERS) {
      await withBoxes(MULTI_AND_ALIAS, emitter, async (built) => {
        const box = built.box();
        const clock = read(box, classOf(built, 'Clock'));
        let calls = 0;
        const factory = (): object => {
          calls += 1;
          return {};
        };
        const spellings: readonly (readonly [string, unknown])[] = [
          ['multi by class', otherKey(built, 'class', 'Plugin')],
          ['multi by interface', otherKey(built, 'interface', 'Step')],
          ['alias', otherKey(built, 'class', 'Timer')],
        ];
        const codes: Record<string, unknown> = {};
        for (const [name, token] of spellings) {
          codes[name] = [
            (await rejectionOf(method(box, 'override', [token, factory]) as Promise<unknown>))?.code,
            (await rejectionOf(method(box, 'overrideMany', [[[token, factory]]]) as Promise<unknown>))?.code,
          ];
        }

        const multi = 'NEO_OVERRIDE_MULTI_UNSUPPORTED';
        const alias = 'NEO_OVERRIDE_ALIAS_UNSUPPORTED';
        expect(codes, emitter).toEqual({ 'multi by class': [multi, multi], 'multi by interface': [multi, multi], alias: [alias, alias] });
        expect([calls, clock.disposed], emitter).toEqual([0, 0]);
        expect(read(box, classOf(built, 'Clock')), emitter).toBe(clock);
      });
    }
  }, 120_000);

  it('both spellings in one batch', async () => {
    const text = `${PREFIX}
class Clock { disposed = 0; dispose(): void { this.disposed += 1; } }
export const K = { Clock };
export const box = defineBuilderConfig({ name: 'Spelled', injections: [{ token: Clock }] });
`;
    for (const emitter of EMITTERS) {
      await withBoxes(text, emitter, async (built) => {
        const box = built.box();
        const clock = read(box, classOf(built, 'Clock'));
        let calls = 0;
        const factory = (): object => {
          calls += 1;
          return {};
        };
        const entries = [[ownKey(built, 'class', 'Clock'), factory], [otherKey(built, 'class', 'Clock'), factory]];
        const refused = await rejectionOf(method(box, 'overrideMany', [entries]) as Promise<unknown>);

        expect(refused?.code, emitter).toBe('NEO_OVERRIDE_DUPLICATE');
        expect([calls, clock.disposed], emitter).toEqual([0, 0]);
        expect(read(box, classOf(built, 'Clock')), emitter).toBe(clock);
      });
    }
  }, 120_000);
});
