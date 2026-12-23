import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { neoSyringePlugin } from '../src/index';
import { classifyWatchChange, isEnvironmentFile } from '../src/invalidation';

/** The project of the test that asks `deno`: only `spawnSync` is replaced, it answers from the import map on disk. */
const deno = vi.hoisted(() => ({ answer: (): string => '' }));

vi.mock('node:child_process', async (actual) => {
  const real = await actual<typeof import('node:child_process')>();
  return {
    ...real,
    spawnSync: (_command: string, args: readonly string[]): SpawnSyncReturns<string> => {
      const stdout = args[0] === '--version' ? 'deno 2.9.9 (stable)\n' : deno.answer();
      return { pid: 1, status: 0, signal: null, stdout, stderr: '', output: [null, stdout, ''] };
    },
  };
});

let scratch = '';
afterEach(() => {
  if (scratch !== '') rmSync(scratch, { recursive: true, force: true });
  scratch = '';
});

/** The files of a Deno project whose edit changes how every import resolves. */
it('environment files', () => {
  const files = ['/app/deno.json', '/app/deno.jsonc', '/app/deno.lock', 'C:\\app\\deno.json'];

  expect(files.map((file) => isEnvironmentFile(file))).toEqual([true, true, true, true]);
  expect(['/app/deno.ts', '/app/mydeno.json', '/app/deno.json.bak'].map((file) => isEnvironmentFile(file))).toEqual([false, false, false]);
  expect(classifyWatchChange('/app/deno.lock', 'update', { known: () => true })).toEqual({ kind: 'environment', reason: 'config' });
});

it('an edit of the import map applies in a watch build', () => {
  // `.native` expands the 8.3 short names of a Windows runner.
  scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-deno-watch-'))).replace(/\\/g, '/');
  const write = (name: string, text: string): string => {
    mkdirSync(path.dirname(`${scratch}/${name}`), { recursive: true });
    writeFileSync(`${scratch}/${name}`, text);
    return `${scratch}/${name}`;
  };
  const neo = write('node_modules/@djodjonx/neosyringe/index.d.ts', 'export declare function defineBuilderConfig<T>(config: T): T;\n');
  write('node_modules/@djodjonx/neosyringe/package.json', JSON.stringify({ name: '@djodjonx/neosyringe', version: '1.0.0', types: 'index.d.ts' }));
  write('picked.ts', 'export class Picked {}\n');
  write('deno.json', '{ "importMap": "./imports.json" }');
  const map = write('imports.json', '{ "imports": { "pick": "./nope.ts" } }');
  const source = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nimport { Picked } from 'pick';\nexport const container = defineBuilderConfig({ name: 'App', injections: [{ token: Picked }] });\n";
  const container = write('container.ts', source);
  deno.answer = () => {
    const picked = (JSON.parse(readFileSync(map, 'utf8')) as { imports: { pick: string } }).imports.pick;
    const to = (file: string): { specifier: string } => ({ specifier: pathToFileURL(file).href });
    const dependencies = [
      { specifier: '@djodjonx/neosyringe', code: to(neo) },
      { specifier: 'pick', code: to(`${scratch}/${picked}`) },
    ];
    // Deno gives a module it cannot read an entry with the reason.
    const missing = existsSync(`${scratch}/${picked}`) ? [] : [{ ...to(`${scratch}/${picked}`), error: 'Module not found' }];
    return JSON.stringify({ version: 1, modules: [{ kind: 'esm', specifier: pathToFileURL(container).href, dependencies }, ...missing] });
  };
  const plugin = neoSyringePlugin.vite({ project: `${scratch}/deno.json` });
  const hook = (name: string, context: object, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, name);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  const watching = { meta: { watchMode: true }, addWatchFile: () => {} };

  try {
    hook('buildStart', watching, [{}]);
    expect(() => hook('transform', watching, [source, container])).toThrow('unresolved-import "pick"');
    write('imports.json', '{ "imports": { "pick": "./picked.ts" } }');
    hook('watchChange', {}, [map, { event: 'update' }]);

    expect(() => hook('transform', watching, [source, container])).not.toThrow();
  } finally {
    hook('closeWatcher', watching, []);
  }
});
