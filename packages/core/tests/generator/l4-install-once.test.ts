import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { DependencyGraph } from '../../src/analyzer/types';
import { Generator } from '../../src/generator/Generator';
import { EMITTERS, loadSource, type Emitter } from '../helpers/t06-run';

/**
 * P1. An open container installs `[Symbol.asyncDispose]` once on the class prototype.
 * A later create of the same class keeps that function. `createScope` builds with
 * `new Class(...)` and does not name the installer.
 */

const SOURCE = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
interface Held { disposed: number; dispose(): void }
const held = useInterface<Held>();
export const box = defineBuilderConfig({
  name: 'InstallOnce',
  runtime: { profile: 'minimal' },
  injections: [{
    token: held,
    useFactory: true,
    dependencies: [],
    provider: async () => ({ disposed: 0, dispose() { this.disposed += 1; } }),
  }],
});
`;

interface Live {
  destroy(): Promise<void>;
  createScope(): Live;
}

interface Opened {
  readonly source: string;
  readonly root: unknown;
  readonly create: () => unknown;
}

function live(value: unknown, what: string): Live {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} is not a container`);
  const destroy = Reflect.get(value, 'destroy');
  const createScope = Reflect.get(value, 'createScope');
  if (typeof destroy !== 'function' || typeof createScope !== 'function') {
    throw new Error(`${what} is not a container`);
  }
  return {
    destroy: () => {
      const pending: unknown = Reflect.apply(destroy, value, []);
      if (!(pending instanceof Promise)) throw new Error(`${what} destroy did not return a promise`);
      return pending.then(() => undefined);
    },
    createScope: () => live(Reflect.apply(createScope, value, []), `${what} scope`),
  };
}

function prototypeDispose(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return undefined;
  const proto: unknown = Object.getPrototypeOf(value);
  if (typeof proto !== 'object' || proto === null) return undefined;
  return Object.getOwnPropertyDescriptor(proto, Symbol.asyncDispose)?.value;
}

function createScopeText(source: string): string {
  const start = source.indexOf('public createScope(');
  if (start < 0) throw new Error('missing createScope');
  let depth = 0;
  let seen = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') {
      depth += 1;
      seen = true;
    } else if (char === '}') {
      depth -= 1;
      if (seen && depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('createScope did not close');
}

function openCreates(graph: DependencyGraph, emitter: Emitter): Opened {
  const generator = new Generator(graph, { directSymbolNames: false, debugHelpers: false, testOverrides: false, emitter });
  const source = generator.generate();
  const expression = generator.generateInstantiation();
  const js = ts.transpileModule(`${source}\nexport function createMeasured() { return ${expression}; }\n`, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: false,
    },
  }).outputText;
  const record: { exports: Record<string, unknown> } = { exports: {} };
  const run = new Function('parent', 'module', 'exports', 'require', js) as (
    parent: undefined,
    module: { exports: Record<string, unknown> },
    exports: Record<string, unknown>,
    require: (id: string) => Record<string, never>,
  ) => void;
  run(undefined, record, record.exports, () => ({}));
  const createMeasured = record.exports['createMeasured'];
  if (typeof createMeasured !== 'function') throw new Error('createMeasured was not exported');
  return {
    source,
    root: record.exports['box'],
    create: () => Reflect.apply(createMeasured, undefined, []),
  };
}

describe('asyncDispose is installed once', () => {
  it('P1 an open container keeps one asyncDispose function across three creates', async () => {
    expect(typeof Symbol.asyncDispose, 'this runtime has Symbol.asyncDispose').toBe('symbol');
    const loaded = loadSource(SOURCE);
    const graph = loaded.graph('box');
    for (const emitter of EMITTERS) {
      const opened = openCreates(graph, emitter);
      const made: Live[] = [live(opened.root, `${emitter} root`)];
      try {
        const first = opened.create();
        made.push(live(first, `${emitter} first`));
        const firstDispose = prototypeDispose(first);
        made.push(live(opened.create(), `${emitter} second`));
        const third = opened.create();
        made.push(live(third, `${emitter} third`));
        const thirdDispose = prototypeDispose(third);
        expect(thirdDispose, emitter).toBe(firstDispose);
        expect(typeof thirdDispose, emitter).toBe('function');
        if (typeof first !== 'object' || first === null) throw new Error(`${emitter} first create is not an object`);
        const createScope = Reflect.get(first, 'createScope');
        if (typeof createScope !== 'function') throw new Error(`${emitter} has no createScope`);
        const scopes = [1, 2, 3].map(() => Reflect.apply(createScope, first, []));
        for (const scope of scopes) made.push(live(scope, `${emitter} scope`));
        const lastScope = scopes[2];
        expect(prototypeDispose(lastScope), `${emitter} scope`).toBe(firstDispose);
        const scopeText = createScopeText(opened.source);
        expect(scopeText, emitter).toContain('new ');
        expect(scopeText, emitter).not.toContain('InstallAsyncDispose');
      } finally {
        const pending = made.splice(0).reverse();
        for (const item of pending) {
          try {
            await item.destroy();
          } catch {
            // A create that already failed may leave a container destroyed.
          }
        }
      }
    }
  });
});
