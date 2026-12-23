import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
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

const NOPE = '{ "imports": { "pick": "./nope.ts" } }';
const PICKED = '{ "imports": { "pick": "./picked.ts" } }';
const DENO_JSON = '{ "importMap": "./imports.json" }';

/** A project of a `deno.json` whose container takes a class through the import map. `deno` answers from that map. */
function watchedProject(imports: string) {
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
  write('deno.json', DENO_JSON);
  const map = write('imports.json', imports);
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
  return { write, map, source, container };
}

/** A Vite plugin over that project, whose hooks are called as a watch build calls them. */
function vitePlugin() {
  const plugin = neoSyringePlugin.vite({ project: `${scratch}/deno.json` });
  const watched: string[] = [];
  const hook = (name: string, context: object, args: unknown[]): unknown => {
    const found: unknown = Reflect.get(plugin, name);
    return typeof found === 'function' ? Reflect.apply(found, context, args) : undefined;
  };
  const watching = { meta: { watchMode: true }, addWatchFile: (file: string) => void watched.push(file) };
  return { hook, watching, watched };
}

it('an edit of the import map applies in a watch build', () => {
  const { write, map, source, container } = watchedProject(NOPE);
  const { hook, watching } = vitePlugin();

  try {
    hook('buildStart', watching, [{}]);
    expect(() => hook('transform', watching, [source, container])).toThrow('unresolved-import "pick"');
    write('imports.json', PICKED);
    hook('watchChange', {}, [map, { event: 'update' }]);

    expect(() => hook('transform', watching, [source, container])).not.toThrow();
  } finally {
    hook('closeWatcher', watching, []);
  }
});

it('a failed transform still watches the configuration', () => {
  const { source, container } = watchedProject(NOPE);
  const { hook, watching, watched } = vitePlugin();

  try {
    hook('buildStart', watching, [{}]);
    expect(() => hook('transform', watching, [source, container])).toThrow('unresolved-import "pick"');

    expect(watched).toEqual([`${scratch}/deno.json`, `${scratch}/imports.json`, `${scratch}/deno.lock`]);
  } finally {
    hook('closeWatcher', watching, []);
  }
});

it('a deno.json that cannot be parsed is still watched', () => {
  const { write, source, container } = watchedProject(PICKED);
  write('deno.json', '{ "importMap": ');
  const { hook, watching, watched } = vitePlugin();

  try {
    hook('buildStart', watching, [{}]);
    expect(() => hook('transform', watching, [source, container])).toThrow(`Could not read ${path.join(scratch, 'deno.json')}`);

    expect(watched).toEqual([`${scratch}/deno.json`]);
  } finally {
    hook('closeWatcher', watching, []);
  }
});

it('an esbuild watch leaves the error once the configuration is fixed', async () => {
  const { write, container } = watchedProject(PICKED);
  const builds: string[] = [];
  let ended = (): void => {};
  const context = await esbuild.context({
    entryPoints: [container],
    write: false,
    logLevel: 'silent',
    plugins: [
      neoSyringePlugin.esbuild({ project: `${scratch}/deno.json` }),
      { name: 'ends', setup: (build) => void build.onEnd((result) => { builds.push(result.errors.map((error) => error.text).join('\n')); ended(); }) },
    ],
  });
  /** The errors of the first build the watcher ends on its own that `wanted` accepts. */
  const next = (wanted: (errors: string) => boolean): Promise<string> => new Promise((resolve, reject) => {
    const limit = setTimeout(() => reject(new Error(`no such build, the last one: ${builds.at(-1) ?? 'none'}`)), 15_000);
    ended = () => {
      const last = builds.at(-1);
      if (last === undefined || !wanted(last)) return;
      clearTimeout(limit);
      ended = () => {};
      resolve(last);
    };
  });
  const clean = (errors: string): boolean => errors === '';
  const failed = (errors: string): boolean => errors !== '';

  try {
    let build = next(clean);
    await context.watch();
    await build;
    build = next(failed);
    write('imports.json', NOPE);
    expect(await build).toContain('unresolved-import "pick"');
    build = next(clean);
    write('imports.json', PICKED);
    await build;

    build = next(failed);
    write('deno.json', '{ "importMap": ');
    expect(await build).toContain(`Could not read ${path.join(scratch, 'deno.json')}`);
    build = next(clean);
    write('deno.json', DENO_JSON);

    expect(await build).toBe('');
  } finally {
    await context.dispose();
  }
}, 60_000);
