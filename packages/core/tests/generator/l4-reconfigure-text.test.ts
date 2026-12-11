import { describe, expect, it } from 'vitest';
import { EMITTERS, errorCode, loadSource } from '../helpers/t06-run';

/**
 * The word `reconfiguring` is emitted only when test overrides are on and the profile is full.
 * A full container without that option, a minimal container, and an observed container must not carry it.
 */

const STUB = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
`;

function syncSource(profile: 'full' | 'minimal'): string {
  const runtime = profile === 'minimal' ? "runtime: { profile: 'minimal' }," : '';
  return `${STUB}
export class ReconfigSvc { tag = 'original'; }
export const box = defineBuilderConfig({
  name: 'Reconfig',
  ${runtime}
  injections: [{ token: ReconfigSvc }],
});
`;
}

function asyncSource(profile: 'full' | 'minimal'): string {
  const runtime = profile === 'minimal' ? "runtime: { profile: 'minimal' }," : '';
  return `${STUB}
interface Port { tag: string }
const port = useInterface<Port>();
export const box = defineBuilderConfig({
  name: 'ReconfigAsync',
  ${runtime}
  injections: [{
    token: port,
    useFactory: true,
    dependencies: [],
    provider: async () => ({ tag: 'original' }),
  }],
});
`;
}

const SHAPES = [
  { name: 'sync full', source: syncSource('full'), observation: false },
  { name: 'sync minimal', source: syncSource('minimal'), observation: false },
  { name: 'async full', source: asyncSource('full'), observation: false },
  { name: 'async minimal', source: asyncSource('minimal'), observation: false },
  { name: 'sync full observed', source: syncSource('full'), observation: true },
  { name: 'async full observed', source: asyncSource('full'), observation: true },
] as const;

const loadedByShape = new Map<string, ReturnType<typeof loadSource>>();

/** One load per distinct source: the 6 shapes share 4 sources. */
function loadOnce(source: string): ReturnType<typeof loadSource> {
  let loaded = loadedByShape.get(source);
  if (!loaded) {
    loaded = loadSource(source);
    loadedByShape.set(source, loaded);
  }
  return loaded;
}

describe('reconfiguring text', () => {
  describe('R1 a container without testOverrides does not emit reconfiguring', () => {
    for (const emitter of EMITTERS) {
      for (const shape of SHAPES) {
        it(`${emitter} ${shape.name}`, async () => {
          const opened = loadOnce(shape.source).open('box', {
            emitter,
            observation: shape.observation,
          });
          try {
            expect(opened.source, `${emitter} ${shape.name}`).not.toMatch(/reconfiguring/);
          } finally {
            await opened.container.destroy();
          }
        });
      }
    }
  });

  // The qualification ledger names this exact title (contributing/release/qualification-ledger.json, topic-09).
  // It sweeps the same 12 pairs as the cases above and reuses their loaded sources.
  it('R1 a container without testOverrides does not emit reconfiguring', async () => {
    let checked = 0;
    for (const emitter of EMITTERS) {
      for (const shape of SHAPES) {
        const opened = loadOnce(shape.source).open('box', {
          emitter,
          observation: shape.observation,
        });
        try {
          expect(opened.source, `${emitter} ${shape.name}`).not.toMatch(/reconfiguring/);
          checked += 1;
        } finally {
          await opened.container.destroy();
        }
      }
    }
    expect(checked).toBe(EMITTERS.length * SHAPES.length);
  });

  it('R2 testOverrides on a full container emits reconfiguring and override swaps the factory', async () => {
    for (const emitter of EMITTERS) {
      const loaded = loadSource(syncSource('full'));
      const opened = loaded.open('box', { emitter, testOverrides: true });
      try {
        expect(opened.source, emitter).toMatch(/reconfiguring/);
        await opened.container.initialize();
        const token = loaded.token(opened.graph, 'ReconfigSvc');
        await opened.container.override(token, () => ({ tag: 'swapped' }));
        expect(opened.container.resolve(token), emitter).toEqual({ tag: 'swapped' });
      } finally {
        await opened.container.destroy();
      }
    }
  });
});

/**
 * The reference emitter writes `override()` for every profile when test overrides are on.
 * The guards and the field must be there too, or `destroy()` during the awaited disposer is not refused.
 */
function minimalDisposable(kind: 'sync' | 'async'): string {
  const asyncFactory = kind === 'async' ? 'async ' : '';
  const name = kind === 'async' ? 'ReconfigAsync' : 'ReconfigSync';
  return `${STUB}
interface Port { tag: string }
const port = useInterface<Port>();
export const box = defineBuilderConfig({
  name: '${name}',
  runtime: { profile: 'minimal' },
  injections: [{
    token: port,
    useFactory: true,
    dependencies: [],
    provider: ${asyncFactory}() => ({
      tag: 'original',
      async dispose(): Promise<void> {
        await (globalThis as { __r2Gate: Promise<void> }).__r2Gate;
      },
    }),
  }],
});
`;
}

async function destroyDuringOverride(kind: 'sync' | 'async'): Promise<void> {
  let release = (): void => {};
  const gate = new Promise<void>((done) => {
    release = done;
  });
  Reflect.set(globalThis, '__r2Gate', gate);
  const loaded = loadSource(minimalDisposable(kind));
  const opened = loaded.open('box', { emitter: 'reference', testOverrides: true });
  try {
    if (kind === 'async') await opened.container.initialize();
    const token = loaded.token(opened.graph, 'Port');
    opened.container.resolve(token);
    const pending = opened.container.override(token, () => ({ tag: 'next' }));
    const stopped = opened.container.destroy().then(() => undefined, (error: unknown) => error);
    release();
    release = () => {};
    expect(errorCode(await stopped), kind).toBe('NEO_CONTAINER_BUSY');
    await pending;
    const marker = kind === 'sync' ? 'private _reconfiguring = false' : "'reconfiguring'";
    expect(opened.source.includes(marker), kind).toBe(true);
  } finally {
    release();
    Reflect.deleteProperty(globalThis, '__r2Gate');
    await opened.container.destroy().catch(() => undefined);
  }
}

describe('reference minimal reconfigure', () => {
  it('R3 reference minimal async with testOverrides refuses destroy during an override', async () => {
    await destroyDuringOverride('async');
  });

  it('R3 reference minimal sync with testOverrides refuses destroy during an override', async () => {
    await destroyDuringOverride('sync');
  });
});
