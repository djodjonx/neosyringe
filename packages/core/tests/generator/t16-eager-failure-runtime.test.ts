import { describe, expect, it } from 'vitest';
import {
  EMITTERS,
  HEAD,
  failureOf,
  method,
  one,
  readKey,
  rejectionOf,
  thrownBy,
  withBuilt,
  type Built,
} from '../helpers/e17-build';

/**
 * A synchronous closed container whose eager service throws. `initialize()` must reject, keep that error, and leave
 * what it already built until `destroy()`. Both emitters, full and minimal. Every container is closed in `finally`.
 * `Worker` is transient: its eager line runs the constructor on every pass, so the once-guard is what the counters see.
 */

const FAILED = 'NEO_CONTAINER_FAILED';
const DESTROYED = 'NEO_CONTAINER_DESTROYED';
const PROFILES = ['full', 'minimal'] as const;

function source(profile: (typeof PROFILES)[number]): string {
  return `${HEAD}
export const state: { fail: boolean; error: Error } = { fail: true, error: new Error('eager failed') };
export class Api {}
export class Kept {
  constructor() { probe.counts.Kept = (probe.counts.Kept ?? 0) + 1; }
  dispose(): void { probe.log.push('dispose:Kept'); }
}
export class Worker {
  constructor() {
    probe.counts.Worker = (probe.counts.Worker ?? 0) + 1;
    if (state.fail) throw state.error;
  }
}
export const box = defineBuilderConfig({
  name: 'T16Eager',
  runtime: { profile: '${profile}' },
  optimization: { mode: 'closed', roots: [Api], eager: [Kept, Worker] },
  injections: [
    { token: Api },
    { token: Kept },
    { token: Worker, lifecycle: 'transient' },
  ],
});
`;
}

interface Flag {
  fail: boolean;
  error: Error;
}

function flag(built: Built): Flag {
  const state = built.exports.state;
  if (typeof state !== 'object' || state === null) throw new Error('missing state');
  const fail = Reflect.get(state, 'fail');
  const error = Reflect.get(state, 'error');
  if (typeof fail !== 'boolean' || !(error instanceof Error)) throw new Error('bad state');
  return state as Flag;
}

function ctor(built: Built, name: string): new () => object {
  const value = built.exports[name];
  if (typeof value !== 'function') throw new Error(`missing ${name}`);
  return value as new () => object;
}

function asObject(value: unknown, label: string): object {
  if (typeof value !== 'object' || value === null) throw new Error(`${label} is not an object`);
  return value;
}

/** The promise `initialize()` returned. A synchronous throw is turned into a rejection so the caller can await it. */
function start(box: object): Promise<unknown> {
  try {
    const value = method(box, 'initialize');
    return value instanceof Promise ? value : Promise.reject(new Error('initialize() did not return a promise'));
  } catch (error) {
    return Promise.reject(error);
  }
}

async function each(run: (built: Built, label: string) => Promise<void>): Promise<void> {
  for (const emitter of EMITTERS) {
    for (const profile of PROFILES) {
      await withBuilt(source(profile), { emitter }, (built) => run(built, `${emitter} ${profile}`));
    }
  }
}

describe('T16 sync eager failure', () => {
  it('T16-F1 a throwing eager service makes initialize() reject, not throw', async () => {
    await each(async (built, label) => {
      const box = built.box();
      const p = method(box, 'initialize');
      expect(p, label).toBeInstanceOf(Promise);
      await expect(p).rejects.toBe(flag(built).error);
    });
  });

  it('T16-F2 a second initialize() rejects with the same error and starts nothing', async () => {
    await each(async (built) => {
      const box = built.box();
      const state = flag(built);
      await expect(start(box)).rejects.toBe(state.error);
      state.fail = false;
      const second = method(box, 'initialize');
      await expect(second).rejects.toBe(state.error);
      expect(built.probe.counts.Worker).toBe(1);
    });
  });

  it('T16-F3 after the failure resolve() and createScope() throw NEO_CONTAINER_FAILED', async () => {
    await each(async (built) => {
      const box = built.box();
      const api = ctor(built, 'Api');
      const scope = asObject(method(box, 'createScope'), 'scope');
      await expect(start(box)).rejects.toBe(flag(built).error);
      expect(failureOf(() => one(box, api))?.code).toBe(FAILED);
      expect(readKey(thrownBy(() => one(box, api)), 'cause')).toBe(flag(built).error);
      expect(failureOf(() => method(box, 'createScope'))?.code).toBe(FAILED);
      expect(one(scope, api)).toBeInstanceOf(api);
    });
  });

  it('T16-F4 destroy() after the failure disposes what was built, once', async () => {
    await each(async (built) => {
      const box = built.box();
      await expect(start(box)).rejects.toBe(flag(built).error);
      await expect(method(box, 'destroy')).resolves.toBeUndefined();
      expect(built.probe.log.filter((line) => line === 'dispose:Kept')).toHaveLength(1);
    });
  });

  it('T16-F5 initialize() after destroy() rejects with NEO_CONTAINER_DESTROYED', async () => {
    await each(async (built) => {
      const box = built.box();
      flag(built).fail = false;
      await expect(method(box, 'initialize')).resolves.toBeUndefined();
      await expect(method(box, 'destroy')).resolves.toBeUndefined();
      const again = method(box, 'initialize');
      expect(again).toBeInstanceOf(Promise);
      expect((await rejectionOf(again as Promise<unknown>))?.code).toBe(DESTROYED);
    });
  });

  it('T16-F6 a healthy container starts each eager service once over two initialize()', async () => {
    await each(async (built) => {
      const box = built.box();
      flag(built).fail = false;
      await expect(method(box, 'initialize')).resolves.toBeUndefined();
      await expect(method(box, 'initialize')).resolves.toBeUndefined();
      expect(built.probe.counts.Kept).toBe(1);
      expect(built.probe.counts.Worker).toBe(1);
    });
  });
});
