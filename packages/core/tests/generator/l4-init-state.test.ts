import { describe, expect, it } from 'vitest';
import { EMITTERS, loadSource, type Emitter } from '../helpers/t06-run';

/**
 * S5a. A fresh async minimal open container must not define the init/cancel fields
 * that only an initialize with a signal, or a cancel path, reads. Symbol.asyncDispose
 * is installed on the class prototype after the class, when the symbol exists.
 */

const SOURCE = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
interface Held { disposed: number; dispose(): void }
const held = useInterface<Held>();
export const box = defineBuilderConfig({
  name: 'InitState',
  runtime: { profile: 'minimal' },
  injections: [{
    token: held,
    useFactory: true,
    dependencies: [],
    provider: async () => ({ disposed: 0, dispose() { this.disposed += 1; } }),
  }],
});
`;

/** Own fields today, minus the five folded ones (`_initEarly`, `_initController`, `_initSignal`, `_initCancel`, `_initAborted`). */
const MAX_OWN_KEYS: Readonly<Record<Emitter, number>> = {
  optimized: 13,
  reference: 15,
};

const FOLDED = ['_initEarly', '_initController', '_initSignal', '_initCancel', '_initAborted'] as const;

function freshKeys(value: object): string[] {
  return Object.keys(value);
}

function heldOf(value: unknown): { disposed: number } {
  if (typeof value !== 'object' || value === null) throw new Error('Held was not resolved');
  const disposed = Reflect.get(value, 'disposed');
  if (typeof disposed !== 'number') throw new Error('Held was not resolved');
  return value as { disposed: number };
}

describe('init state shape', () => {
  it('P1 a fresh async minimal open container defines no folded init field', async () => {
    for (const emitter of EMITTERS) {
      const loaded = loadSource(SOURCE);
      const opened = loaded.open('box', { emitter });
      const scope = opened.container.createScope();
      try {
        const containerKeys = freshKeys(opened.container);
        const scopeKeys = freshKeys(scope);
        const folded = FOLDED.filter((key) => containerKeys.includes(key) || scopeKeys.includes(key));
        expect(folded, `${emitter} container keys ${containerKeys.length}: ${containerKeys.join(',')}`).toEqual([]);
        expect(containerKeys.length, emitter).toBeLessThanOrEqual(MAX_OWN_KEYS[emitter]);
        expect(scopeKeys.length, `${emitter} scope`).toBeLessThanOrEqual(MAX_OWN_KEYS[emitter]);
        expect(scopeKeys.length, emitter).toBe(containerKeys.length);
      } finally {
        await scope.destroy();
        await opened.container.destroy();
      }
    }
  });

  it('P2 Symbol.asyncDispose is on the class prototype and releases once', async () => {
    for (const emitter of EMITTERS) {
      const loaded = loadSource(SOURCE);
      const opened = loaded.open('box', { emitter });
      const scope = opened.container.createScope();
      try {
        const symbol = Symbol.asyncDispose;
        expect(typeof symbol, 'this runtime has Symbol.asyncDispose').toBe('symbol');
        expect(Object.hasOwn(Object.getPrototypeOf(opened.container), symbol), `${emitter} container`).toBe(true);
        expect(Object.hasOwn(Object.getPrototypeOf(scope), symbol), `${emitter} scope`).toBe(true);
        expect(opened.source, emitter).not.toMatch(/extends \/\* @__PURE__ \*\//);
        await opened.container.initialize();
        const held = heldOf(opened.container.resolve(loaded.token(opened.graph, 'Held')));
        const dispose = Reflect.get(opened.container, symbol);
        expect(typeof dispose).toBe('function');
        if (typeof dispose !== 'function') return;
        await Reflect.apply(dispose, opened.container, []);
        expect(held.disposed, emitter).toBe(1);
        await Reflect.apply(dispose, opened.container, []);
        expect(held.disposed, emitter).toBe(1);
        const scopeDispose = Reflect.get(scope, symbol);
        expect(typeof scopeDispose).toBe('function');
        if (typeof scopeDispose !== 'function') return;
        await Reflect.apply(scopeDispose, scope, []);
        expect(() => scope.resolve(loaded.token(opened.graph, 'Held'))).toThrow(/NEO_CONTAINER_DESTROYED/);
      } finally {
        await scope.destroy();
        await opened.container.destroy();
      }
    }
  });
});
