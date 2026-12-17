import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ts from 'typescript';
import * as path from 'node:path';
import type { PluginConfig } from 'ts-patch';
import { neoSyringePlugin } from '../src/index';
import neoSyringeTransformer from '../src/transformer';

vi.mock('typescript', async (importOriginal) => {
  const actual = await importOriginal<typeof import('typescript')>();
  return {
    ...actual,
    findConfigFile: vi.fn().mockReturnValue('/project/tsconfig.json'),
    readConfigFile: vi.fn().mockReturnValue({ config: {} }),
    parseJsonConfigFileContent: vi.fn().mockReturnValue({ options: {}, fileNames: [], errors: [] }),
  };
});

/**
 * Issue #292, the two build routes. The member that builds `ConsoleLogger` is named after its token with `debug: true`, and has a
 * short name, without the token, with `debug` false, unset, or in production (which forces it off).
 */
describe('short member names, plugin and transformer', () => {
  const FILE = '/project/src/container.ts';
  const CODE = `
    import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
    interface ILogger { log(msg: string): void; }
    class ConsoleLogger implements ILogger { log(msg: string) {} }
    export const container = defineBuilderConfig({
      injections: [{ token: useInterface<ILogger>(), provider: ConsoleLogger }],
    });
  `;
  const FIXTURE = path.join(__dirname, '__fixtures__', 'debug-option', 'container.ts');
  const REAL_FS_PROGRAM_TIMEOUT = 30000;

  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.clearAllMocks();
  });

  /** The name of the member whose body builds `ConsoleLogger`. */
  function builderOf(text: string): string {
    const match = /private ([A-Za-z_$][\w$]*)\([^)]*\)[^{]*\{(?:(?!\n {2}\}).)*new ConsoleLogger\(\)/s.exec(text);
    if (match?.[1] === undefined) throw new Error(`no member builds ConsoleLogger in:\n${text}`);
    return match[1];
  }

  function viaPlugin(options?: { debug?: boolean }): string {
    const plugin = neoSyringePlugin.vite(options);
    // @ts-expect-error - testing specific method
    const transform = plugin.transform as (code: string, id: string) => unknown;
    const result = transform(CODE, FILE);
    if (typeof result === 'string') return result;
    if (result && typeof result === 'object' && 'code' in result && typeof (result as { code: unknown }).code === 'string') {
      return (result as { code: string }).code;
    }
    return CODE;
  }

  function viaTransformer(config: Partial<PluginConfig>): string {
    const program = ts.createProgram([FIXTURE], {});
    const result = neoSyringeTransformer(program, undefined, { transform: '@djodjonx/neosyringe-plugin/transformer', ...config } as PluginConfig, { ts });
    return result.getSourceFile(FIXTURE)!.text;
  }

  const ROUTES: readonly { label: string; run: (debug: boolean | undefined) => string }[] = [
    { label: 'plugin', run: (debug) => viaPlugin(debug === undefined ? undefined : { debug }) },
    { label: 'transformer', run: (debug) => viaTransformer(debug === undefined ? {} : { debug }) },
  ];

  it(
    'plugin and transformer: debug true, off, unset, production',
    () => {
      for (const route of ROUTES) {
        process.env.NODE_ENV = 'test';
        const on = route.run(true);
        expect(builderOf(on), `${route.label}: debug true keeps the token name`).toMatch(/ILogger/);
        for (const [label, debug] of [['debug false', false], ['debug unset', undefined]] as const) {
          const off = route.run(debug);
          const name = builderOf(off);
          expect(name, `${route.label} ${label}: a short member`).not.toMatch(/ILogger|ConsoleLogger/);
          expect(name.length, `${route.label} ${label}: ${name}`).toBeLessThanOrEqual(6);
          expect(off, `${route.label} ${label}: no member holds the token name`).not.toMatch(/(_get_|_direct_|create_)\w*ILogger/);
        }
        process.env.NODE_ENV = 'production';
        const production = route.run(true);
        const name = builderOf(production);
        expect(name, `${route.label} production with debug true: forced off`).not.toMatch(/ILogger|ConsoleLogger/);
        expect(name.length, `${route.label} production: ${name}`).toBeLessThanOrEqual(6);
      }
    },
    REAL_FS_PROGRAM_TIMEOUT,
  );
});
