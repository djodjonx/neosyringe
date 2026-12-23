import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The preload of `bun run` and `bun test`, on a `Bun` that records what it registers. The real Bun runs it in `tests/bun`.
 * The module registers when it is evaluated, so each test evaluates it again.
 */

const root = vi.hoisted(() => ({ failure: '', searches: 0 }));

vi.mock('../src/bunRoot', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/bunRoot')>();
  return {
    bunRoot: (...args: Parameters<typeof actual.bunRoot>) => {
      root.searches += 1;
      if (root.failure !== '') throw new Error(root.failure);
      return actual.bunRoot(...args);
    },
  };
});

type Load = (args: { path: string }) => unknown;

interface Registration {
  readonly filter: RegExp;
  readonly load: Load;
}

function fakeBun(version: string) {
  const registered: Registration[] = [];
  return {
    version,
    registered,
    plugin: vi.fn((plugin: { setup(build: { onLoad(options: { filter: RegExp }, load: Load): void }): void }) => {
      plugin.setup({ onLoad: ({ filter }, load) => registered.push({ filter, load }) });
    }),
  };
}

const PRELOAD = '../src/bunPreload';

/** Evaluates the preload and answers the message it throws, `undefined` when it does not. */
async function preload(bun?: ReturnType<typeof fakeBun>): Promise<string | undefined> {
  vi.resetModules();
  if (bun !== undefined) vi.stubGlobal('Bun', bun);
  try {
    await import(/* @vite-ignore */ PRELOAD);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const made: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  root.failure = '';
  root.searches = 0;
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('the Bun preload', () => {
  it('the filter takes the four TypeScript extensions and no js', async () => {
    const bun = fakeBun('1.5.0');

    expect(await preload(bun)).toBeUndefined();
    const filter = bun.registered[0]?.filter;
    const names = ['a.ts', 'a.tsx', 'a.mts', 'a.cts', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'a.json'];
    expect(names.filter((name) => filter?.test(name))).toEqual(['a.ts', 'a.tsx', 'a.mts', 'a.cts']);
  });

  it('a start that threw runs again at the next file', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'bun-preload-'));
    made.push(directory);
    for (const file of ['a.ts', 'b.ts', 'c.ts']) writeFileSync(path.join(directory, file), 'export const said = 1;\n');
    writeFileSync(path.join(directory, 'tsconfig.json'), '{ "include": ["*.ts"] }\n');
    const bun = fakeBun('1.5.0');
    expect(await preload(bun)).toBeUndefined();
    const load = (file: string): unknown => bun.registered[0]?.load({ path: path.join(directory, file) });

    root.failure = 'no project';
    expect(() => load('a.ts')).toThrow('no project');
    expect(() => load('b.ts')).toThrow('no project');

    root.failure = '';
    expect(load('b.ts')).toBeUndefined();
    expect(load('c.ts')).toBeUndefined();
    expect(root.searches, 'a start that worked is not run again').toBe(3);
  });

  it('Bun 1.4.99 is refused before any registration', async () => {
    const bun = fakeBun('1.4.99');

    const message = await preload(bun);

    for (const part of ['1.4.99', '1.5.0', 'Bun.build works from 1.2.22']) expect(message).toContain(part);
    expect(bun.plugin).not.toHaveBeenCalled();
  });

  it('Bun 1.5.0, 1.10.0 and 2.0.0 register the preload', async () => {
    for (const version of ['1.5.0', '1.10.0', '2.0.0']) {
      const bun = fakeBun(version);

      expect(await preload(bun), version).toBeUndefined();
      expect(bun.registered, version).toHaveLength(1);
    }
  });

  it('outside Bun the message says it is a Bun preload', async () => {
    expect(await preload()).toContain('is a Bun preload');
  });
});
