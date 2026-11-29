import { describe, expect, it } from 'vitest';
import { EMITTERS, loadSource } from '../helpers/t06-run';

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

describe('reconfiguring text', () => {
  it('R1 a container without testOverrides does not emit reconfiguring', async () => {
    for (const emitter of EMITTERS) {
      for (const shape of SHAPES) {
        const opened = loadSource(shape.source).open('box', {
          emitter,
          observation: shape.observation,
        });
        try {
          expect(opened.source, `${emitter} ${shape.name}`).not.toMatch(/reconfiguring/);
        } finally {
          await opened.container.destroy();
        }
      }
    }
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
