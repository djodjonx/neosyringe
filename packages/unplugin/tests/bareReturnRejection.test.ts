import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { neoSyringePlugin } from '../src/index';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

vi.mock('typescript', async (importOriginal) => {
  const actual = await importOriginal<typeof import('typescript')>();
  return {
    ...actual,
    findConfigFile: vi.fn().mockReturnValue('/project/tsconfig.json'),
    readConfigFile: vi.fn().mockReturnValue({ config: {} }),
    // No test of this file reads a type of the lib: parsing it was most of the cost of a program.
    parseJsonConfigFileContent: vi.fn().mockReturnValue({ options: { noLib: true, types: [] }, fileNames: [], errors: [] }),
  };
});

/**
 * Regression test: `return defineBuilderConfig({...})` with no intermediate
 * variable used to be silently left untransformed — no build error, the raw
 * defineBuilderConfig() call shipped as-is. The plugin must now fail the
 * build instead.
 */
describe('Plugin — rejects unsupported defineBuilderConfig() shapes', () => {
  const FILE = '/project/src/bare-return-container.ts';

  const BARE_RETURN_CODE = `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

    interface ILogger { log(msg: string): void; }
    class ConsoleLogger implements ILogger { log(msg: string) {} }

    export function buildContainer() {
      return defineBuilderConfig({
        injections: [
          { token: useInterface<ILogger>(), provider: ConsoleLogger },
        ],
      });
    }
  `;

  it('throws instead of silently leaving defineBuilderConfig() untransformed', () => {
    const plugin = neoSyringePlugin.vite();
    // @ts-expect-error - testing specific method
    const transform = plugin.transform as (code: string, id: string) => string | undefined;

    expect(() => transform(BARE_RETURN_CODE, FILE)).toThrow(/must be assigned to a variable/);
  });

  const JS_CONTAINER = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export const c = defineBuilderConfig({ injections: [] });',
    '',
  ].join('\n');

  it.each(['.js', '.jsx', '.mjs', '.cjs'])('refuses a container in a %s file', (ext) => {
    const plugin = neoSyringePlugin.vite();
    // @ts-expect-error - testing specific method
    const transformInclude = plugin.transformInclude as (id: string) => boolean;
    // @ts-expect-error - testing specific method
    const transform = plugin.transform as (code: string, id: string) => string | undefined;
    const id = `/project/src/container${ext}`;
    expect(transformInclude(id)).toBe(true);
    let caught: unknown;
    try {
      transform(JS_CONTAINER, id);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(
      `[NeoSyringe] ${ext} is not supported: ${id}. Supported extensions: .ts, .tsx.`,
    );
  });

  it('returns undefined for a JavaScript file without the package text', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bare-js-'));
    dirs.push(dir);
    writeFileSync(
      path.join(dir, 'own.js'),
      "export { defineBuilderConfig } from '@djodjonx/neosyringe';\n",
    );
    const plugin = neoSyringePlugin.vite();
    // @ts-expect-error - testing specific method
    const transform = plugin.transform as (code: string, id: string) => string | undefined;
    const local = "import { defineBuilderConfig } from './own.js';\ndefineBuilderConfig({});\n";
    expect(transform(local, path.join(dir, 'app.js'))).toBeUndefined();
    expect(transform('', path.join(dir, 'empty.js'))).toBeUndefined();
  });

  it('rejects two containers in one variable statement', () => {
    const two = [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'class Db {}',
      'export const a = defineBuilderConfig({ injections: [{ token: Db }] }),',
      '  b = defineBuilderConfig({ injections: [{ token: Db }] });',
      '',
    ].join('\n');
    const firstCall = two.indexOf('defineBuilderConfig(');
    const secondCall = two.indexOf('defineBuilderConfig(', firstCall + 1);
    const line = two.slice(0, secondCall).split('\n').length - 1;
    const lineStart = two.lastIndexOf('\n', secondCall - 1) + 1;
    const character = secondCall - lineStart;

    const plugin = neoSyringePlugin.vite();
    // @ts-expect-error - testing specific method
    const transform = plugin.transform as (code: string, id: string) => string | { code?: string } | undefined;
    let caught: unknown;
    try {
      transform(two, FILE);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const error = caught as Error & { name: string; line?: number; character?: number };
    expect(error.name).toBe('UnsupportedContainerShapeError');
    expect(error.message).toBe('defineBuilderConfig() calls must each have their own variable statement.');
    expect(error.line).toBe(line);
    expect(error.character).toBe(character);

    const beside = [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'class Db {}',
      'export const n = 1, c = defineBuilderConfig({ injections: [{ token: Db }] });',
      '',
    ].join('\n');
    const other = neoSyringePlugin.vite();
    // @ts-expect-error - testing specific method
    const otherTransform = other.transform as (code: string, id: string) => string | { code?: string } | undefined;
    const result = otherTransform(beside, '/project/src/beside.ts');
    const code = typeof result === 'string' ? result : result?.code ?? '';
    expect(code).toContain('class ');
    expect(code).not.toContain('defineBuilderConfig(');
  });
});
