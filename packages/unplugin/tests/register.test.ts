import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type * as nodeModule from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The entry Deno and Node import before the program, on a `registerHooks` that records what it is given. The real runtimes run
 * it in `tests/direct`. The module registers when it is evaluated, so each test evaluates it again.
 */

const hooks = vi.hoisted(() => ({ missing: false, loads: [] as unknown[] }));

vi.mock('node:module', async (importOriginal) => {
  const actual = await importOriginal<typeof nodeModule>();
  const registerHooks = (given: { load?: unknown }): void => {
    hooks.loads.push(given.load);
  };
  return {
    ...actual,
    get registerHooks() {
      return hooks.missing ? undefined : registerHooks;
    },
    // The source maps of this test process stay as they are.
    setSourceMapsSupport: () => undefined,
  };
});

const ENTRY = '../src/register';

/** Evaluates the entry and answers the message it throws, `undefined` when it does not. */
async function register(): Promise<string | undefined> {
  vi.resetModules();
  try {
    await import(/* @vite-ignore */ ENTRY);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const made: string[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  hooks.missing = false;
  hooks.loads.length = 0;
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const deno = (version: string): void => {
  vi.stubGlobal('Deno', { version: { deno: version } });
};

describe('the register entry', () => {
  it('an old runtime or Bun is refused', async () => {
    for (const version of ['2.6.3', '2.8.2']) {
      deno(version);
      const message = await register();
      for (const part of [`Deno ${version}`, '2.8.3']) expect(message).toContain(part);
    }
    vi.unstubAllGlobals();

    vi.stubGlobal('Bun', { version: '1.5.0' });
    const bun = await register();
    for (const part of ['Bun 1.5.0', '@djodjonx/neosyringe-plugin/bun-preload']) expect(bun).toContain(part);
    vi.unstubAllGlobals();

    hooks.missing = true;
    const without = await register();
    for (const part of [`Node ${process.versions.node}`, '22.18.0']) expect(without).toContain(part);
    hooks.missing = false;

    vi.spyOn(process.features, 'typescript', 'get').mockReturnValue(false);
    const stripless = await register();
    for (const part of [`Node ${process.versions.node}`, '22.18.0']) expect(stripless).toContain(part);

    expect(hooks.loads).toEqual([]);
  });

  it('a supported runtime registers', async () => {
    // Numbers, not strings: 2.10.0 is newer than 2.8.3.
    for (const version of ['2.8.3', '2.10.0', '3.0.0']) {
      deno(version);
      hooks.loads.length = 0;
      expect(await register(), version).toBeUndefined();
      expect(hooks.loads, version).toHaveLength(1);
    }
    vi.unstubAllGlobals();

    hooks.loads.length = 0;
    expect(await register()).toBeUndefined();
    expect(hooks.loads).toHaveLength(1);

    const directory = mkdtempSync(path.join(tmpdir(), 'register-'));
    made.push(directory);
    writeFileSync(path.join(directory, 'tsconfig.json'), '{ "include": ["*.ts"] }\n');
    writeFileSync(path.join(directory, 'plain.ts'), 'export const said = 1;\n');
    writeFileSync(path.join(directory, 'ids.ts'), "import { useInterface } from '@djodjonx/neosyringe';\nexport interface IThing { a: number }\nexport const id = useInterface<IThing>();\n");

    const load = hooks.loads[0] as nodeModule.LoadHookSync;
    const next = { format: 'module-typescript', source: 'from the runtime' };
    const loaded = (file: string): { source?: unknown; format?: unknown } =>
      load(pathToFileURL(path.join(directory, file)).href, { conditions: [], format: undefined, importAttributes: {} }, () => next);

    expect(loaded('plain.ts')).toBe(next);
    const source = String(loaded('ids.ts').source);
    expect(source).not.toContain('useInterface<IThing>()');
    const encoded = /sourceMappingURL=data:application\/json;charset=utf-8;base64,(\S+)/.exec(source)?.[1] ?? '';
    const map = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as { sources: string[] };
    expect(map.sources.map((one) => path.basename(fileURLToPath(one)))).toEqual(['ids.ts']);
  });
});
