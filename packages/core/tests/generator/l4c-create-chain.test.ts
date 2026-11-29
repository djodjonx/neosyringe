import { describe, expect, it } from 'vitest';
import { build } from '../helpers/e17-build';

/**
 * Chain, minimal, shared module. `create` is one constructor: the shared life
 * class holds methods only, and the instance fields are initialised on the
 * container. A second service does not add a statement to that constructor.
 */

function source(size: number, mode: 'open' | 'closed'): string {
  const lines = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'declare function defineBuilderConfig<T>(config: T): T;',
    'export class BenchReady { value = -1; disposed = 0; ready = false; dispose(): void { this.disposed += 1; } }',
  ];
  const names: string[] = [];
  for (let index = 0; index < size; index += 1) {
    const deps = index === 0 ? '' : `constructor(public d0: S${index - 1}) {}`;
    lines.push(`export class S${index} { value = ${index}; disposed = 0; ${deps} dispose(): void { this.disposed += 1; } }`);
    names.push(`S${index}`);
  }
  const injections = [
    ...names.map((name) => `{ token: ${name} }`),
    '{ token: BenchReady, useFactory: true, dependencies: [], provider: async () => { const instance = new BenchReady(); instance.ready = true; await Promise.resolve(); return instance; } }',
  ];
  const optimization = mode === 'closed'
    ? `optimization: { mode: 'closed', roots: [${[...names, 'BenchReady'].join(', ')}] },`
    : "optimization: { mode: 'open' },";
  lines.push(`export const box = defineBuilderConfig({
  name: 'box',
  ${optimization}
  runtime: { profile: 'minimal' },
  injections: [${injections.join(', ')}],
});`);
  return lines.join('\n');
}

function classText(code: string, header: string): string {
  const at = code.indexOf(header);
  if (at < 0) throw new Error(`missing ${header}`);
  const open = code.indexOf('{', at);
  let depth = 0;
  for (let index = open; index < code.length; index += 1) {
    const char = code[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(at, index + 1);
    }
  }
  throw new Error(`unclosed ${header}`);
}

function constructorText(classBody: string): string {
  const at = classBody.indexOf('constructor(');
  if (at < 0) throw new Error('missing constructor');
  const end = classBody.indexOf('}', at);
  return classBody.slice(at, end + 1);
}

describe('chain minimal create', () => {
  it('P1 a shared life class adds no constructor and create does not grow with the chain', async () => {
    for (const mode of ['open', 'closed'] as const) {
      const small = build(source(1, mode), { emitter: 'optimized', shared: true });
      const large = build(source(2, mode), { emitter: 'optimized', shared: true });
      try {
        const life = classText(large.code, 'abstract class ');
        const container = classText(large.code, 'class NeoContainer');
        expect(life, mode).not.toContain('constructor(');
        expect(life, mode).not.toMatch(/^\s*protected _state\b[^=]*=/m);
        expect(life, mode).not.toMatch(/^\s*protected _initRunning\b[^=]*=/m);
        expect(container, mode).toContain("constructor(name: string = 'NeoContainer') { super(); this.name = name; this._state = 'created'; this._initWork = undefined; this._failure = undefined; this._initRunning = false; this._closed = false; this._destroyWork = undefined; }");
        expect(constructorText(classText(small.code, 'class NeoContainer')), mode).toBe(constructorText(container));
        const smallKeys = Object.keys(small.box()).sort();
        const largeKeys = Object.keys(large.box()).sort();
        expect(largeKeys, mode).toEqual(smallKeys);
        expect(largeKeys, mode).toContain('name');
        expect(largeKeys, mode).toContain('_state');
        expect(largeKeys, mode).not.toContain('_syncInit');
        expect(largeKeys, mode).not.toContain('_ic');
      } finally {
        await small.close();
        await large.close();
      }
    }
  });
});
