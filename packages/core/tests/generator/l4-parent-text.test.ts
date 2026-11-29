import { describe, expect, it } from 'vitest';
import { EMITTERS, loadSource } from '../helpers/t06-run';

/**
 * S5b. A minimal open async container whose graph has no parent never runs the
 * parent helpers. Each test pins one of those texts. A graph that has a parent
 * still emits them; the parent runtime tests keep that path.
 */

const SOURCE = `
import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
declare function defineBuilderConfig<T>(config: T): T;
declare function useInterface<T>(): T;
interface Port { tag: string }
const port = useInterface<Port>();
export const box = defineBuilderConfig({
  name: 'ParentText',
  runtime: { profile: 'minimal' },
  injections: [{
    token: port,
    useFactory: true,
    dependencies: [],
    provider: async () => ({ tag: 'up' }),
  }],
});
`;

async function sources(): Promise<string[]> {
  const loaded = loadSource(SOURCE);
  const texts: string[] = [];
  for (const emitter of EMITTERS) {
    const opened = loaded.open('box', { emitter });
    try {
      texts.push(opened.source);
    } finally {
      await opened.container.destroy();
    }
  }
  return texts;
}

describe('parent text on a graph with no parent', () => {
  it('P3 emits no _assertParents', async () => {
    for (const source of await sources()) expect(source).not.toContain('_assertParents');
  });

  it('P4 emits no legacy field', async () => {
    for (const source of await sources()) expect(source).not.toContain('this.legacy');
  });

  it('P5 emits no legacy parent interface', async () => {
    for (const source of await sources()) expect(source).not.toContain('interface NeoLegacyParent');
  });

  it('P6 emits no legacy resolve loop', async () => {
    for (const source of await sources()) expect(source).not.toContain('legacyContainer');
  });

  it('P7 does not pass an empty parent list to new', async () => {
    for (const source of await sources()) expect(source).not.toContain('(undefined, "ParentText")');
  });

  it('P8 emits no legacy resolveAll loop', async () => {
    for (const source of await sources()) expect(source).not.toContain('__neoLegacy');
  });

  it('P9 emits no parent initialize cascade', async () => {
    for (const source of await sources()) expect(source).not.toContain('c?.initialize');
  });
});
