import { describe, expect, it } from 'vitest';
import { build } from '../helpers/e17-build';

/**
 * Parent shape, minimal, open. The two containers share one initialize, the pure
 * new installs asyncDispose on the first call only, and a fresh child has no
 * init counter of its own.
 */

const SOURCE = `
import { defineBuilderConfig } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
export class ParentSvc { readonly value = 1; disposed = 0; dispose(): void { this.disposed += 1; } }
export class ChildSvc { readonly value = 2; disposed = 0; constructor(public parent: ParentSvc) {} dispose(): void { this.disposed += 1; } }
export class Ready { ready = false; disposed = 0; dispose(): void { this.disposed += 1; } }
const ready = async () => { const instance = new Ready(); instance.ready = true; return instance; };
export const parentBox = defineBuilderConfig({
  name: 'parent',
  runtime: { profile: 'minimal' },
  injections: [
    { token: ParentSvc },
    { token: Ready, useFactory: true, dependencies: [], provider: ready },
  ],
});
export const childBox = defineBuilderConfig({
  name: 'child',
  useContainer: parentBox,
  runtime: { profile: 'minimal' },
  injections: [
    { token: ChildSvc, dependencies: [ParentSvc] },
    { token: Ready, useFactory: true, dependencies: [], provider: ready },
  ],
});
`;

describe('parent minimal cost', () => {
  it('P1 a parent module writes initialize once', async () => {
    const built = build(SOURCE, { emitter: 'optimized', shared: true });
    try {
      const found = built.code.match(/public initialize\(/g) ?? [];
      expect(found).toHaveLength(1);
    } finally {
      await built.close();
    }
  });

  it('P2 the pure new installs asyncDispose on the first call only', async () => {
    const built = build(SOURCE, { emitter: 'optimized', shared: true });
    try {
      const found = built.code.match(/__neoInstalled \?\?= \w*InstallAsyncDispose\(/g) ?? [];
      expect(found).toHaveLength(2);
    } finally {
      await built.close();
    }
  });

  it('P3 a fresh child defines no init counter', async () => {
    const built = build(SOURCE, { emitter: 'optimized', shared: true });
    try {
      const child = built.box('childBox');
      const keys = Object.keys(child);
      expect(keys).not.toContain('_syncInit');
      expect(keys).not.toContain('_initObserved');
    } finally {
      await built.close();
    }
  });
});
