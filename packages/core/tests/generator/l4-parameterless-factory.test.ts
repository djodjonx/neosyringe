import { describe, expect, it } from 'vitest';
import { EMITTERS, errorCode, loadSource } from '../helpers/t06-run';

/**
 * A factory written with no parameter and no `arguments` emits no lease.
 * A factory that takes a context, mentions `arguments`, or is an opaque identifier keeps its lease.
 */

const STUB = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
`;

const LEASE_NAMES = [
  '__neoLease',
  '__neoSharedLease',
  '__neoSharedContext',
  '__neoSharedPolicyOf',
  '__neoPolicy_',
  '__neoRead_',
] as const;

const DISPOSE = '__l4ParameterlessDisposed';

function parameterlessSource(): string {
  return `${STUB}
interface Held { readonly tag: string; dispose(): void }
const held = useInterface<Held>();
export const box = defineBuilderConfig({
  name: 'Parameterless',
  injections: [{
    token: held,
    dependencies: [],
    provider: async () => ({
      tag: 'held',
      dispose(): void {
        const slot = globalThis as { ${DISPOSE}?: number };
        slot.${DISPOSE} = (slot.${DISPOSE} ?? 0) + 1;
      },
    }),
  }],
});
`;
}

function contextSource(): string {
  return `${STUB}
export class Kept { readonly n = 1; }
interface Made { readonly n: number }
const made = useInterface<Made>();
export const box = defineBuilderConfig({
  name: 'KeepsLease',
  injections: [
    { token: Kept },
    {
      token: made,
      dependencies: [],
      provider: (ctx): Made => ctx.resolve('Kept'),
    },
  ],
});
`;
}

function argumentsSource(): string {
  return `${STUB}
interface Arg { readonly tag: string }
const arg = useInterface<Arg>();
export const box = defineBuilderConfig({
  name: 'ArgumentsLease',
  injections: [{
    token: arg,
    dependencies: [],
    provider: function () { return arguments[0]; },
  }],
});
`;
}

function opaqueSource(): string {
  return `${STUB}
interface Opaque { readonly tag: string }
const opaque = useInterface<Opaque>();
const make = (): Opaque => ({ tag: 'opaque' });
export const box = defineBuilderConfig({
  name: 'OpaqueId',
  injections: [{
    token: opaque,
    useFactory: true,
    provider: make,
  }],
});
`;
}

describe('parameterless factory', () => {
  it('Z1 a parameterless async factory emits no lease', async () => {
    for (const emitter of EMITTERS) {
      const opened = loadSource(parameterlessSource()).open('box', { emitter });
      try {
        for (const name of LEASE_NAMES) {
          expect(opened.source, `${emitter} ${name}`).not.toContain(name);
        }
      } finally {
        await opened.container.destroy();
      }
    }
  });

  it('Z2 the parameterless module is smaller than its size before the lease was dropped', async () => {
    const lengths: number[] = [];
    for (const emitter of EMITTERS) {
      const opened = loadSource(parameterlessSource()).open('box', { emitter });
      try {
        lengths.push(opened.source.length);
      } finally {
        await opened.container.destroy();
      }
    }
    // Measured on this base while the lease is still emitted: reference 27307, optimized 26408.
    // 32500 was the 09f992c pin of another fixture and already sits above this module.
    expect(lengths[0], 'reference').toBeLessThan(27307);
    expect(lengths[1], 'optimized').toBeLessThan(26408);
  });

  it('Z3 the parameterless factory resolves and disposes once', async () => {
    const slot = globalThis as { [DISPOSE]?: number };
    for (const emitter of EMITTERS) {
      slot[DISPOSE] = 0;
      const loaded = loadSource(parameterlessSource());
      const opened = loaded.open('box', { emitter });
      try {
        await opened.container.initialize();
        const value = opened.container.resolve(loaded.token(opened.graph, 'Held')) as { tag: string };
        expect(value.tag, emitter).toBe('held');
        await opened.container.destroy();
        expect(slot[DISPOSE], emitter).toBe(1);
      } finally {
        slot[DISPOSE] = 0;
        await opened.container.destroy();
      }
    }
  });

  it('Z4 a factory that takes a context keeps the lease and refuses an undeclared token', async () => {
    for (const emitter of EMITTERS) {
      const loaded = loadSource(contextSource());
      const opened = loaded.open('box', { emitter });
      try {
        expect(opened.source, emitter).toContain('__neoLease');
        let caught: unknown;
        try {
          opened.container.resolve(loaded.token(opened.graph, 'Made'));
        } catch (error) {
          caught = error;
        }
        expect(errorCode(caught), emitter).toBe('NEO_UNDECLARED_FACTORY_DEP');
      } finally {
        await opened.container.destroy();
      }
    }
  });

  it('Z5 a factory that mentions arguments keeps the lease', async () => {
    for (const emitter of EMITTERS) {
      const opened = loadSource(argumentsSource()).open('box', { emitter });
      try {
        expect(opened.source, emitter).toContain('__neoLease');
      } finally {
        await opened.container.destroy();
      }
    }
  });

  it('Z6 an identifier provider stays opaque', async () => {
    for (const emitter of EMITTERS) {
      const opened = loadSource(opaqueSource(), { validation: 'compatible' }).open('box', { emitter });
      try {
        expect(opened.source, emitter).toContain('__neoContext');
        expect(opened.source, emitter).toContain('make');
      } finally {
        await opened.container.destroy();
      }
    }
  });
});
