import type { SpawnSyncOptionsWithStringEncoding, SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as ts from 'typescript';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClassicBinding } from '../src/bindings/typescript-classic';

/**
 * The bound of the commands that read a `deno.json`. The child is real: `spawnSync` is only given a script of this Node in place of
 * `deno`, which answers, or stays silent for longer than the shortened `timeout` of the command that stalls.
 */

interface Call {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: SpawnSyncOptionsWithStringEncoding;
  readonly result: SpawnSyncReturns<string>;
}

const deno = vi.hoisted(() => ({
  calls: [] as Call[],
  /** The call that never answers, counted from 0; none under 0. */
  stallAt: -1,
  /** What `deno info --json` answers. */
  info: '',
}));
// The setup file of the package loads the sources before the mock below: without this, they keep the real `spawnSync`.
vi.hoisted(() => {
  vi.resetModules();
});

const ECHO = 'process.stdin.pipe(process.stdout)';
/** Ends by itself: with no bound on the command, a test fails and does not hang. */
const SILENT = 'setTimeout(() => {}, 3000)';

vi.mock('node:child_process', async (actual) => {
  const real = await actual<typeof import('node:child_process')>();
  return {
    ...real,
    spawnSync: (command: string, args: readonly string[], options: SpawnSyncOptionsWithStringEncoding) => {
      const stalled = deno.calls.length === deno.stallAt;
      const input = args[0] === '--version' ? 'deno 2.9.9 (stable, release, x86_64-unknown-linux-gnu)\n' : deno.info;
      // Only the bound of the stalled command is shortened, and only when it has one.
      const shortened = options.timeout === undefined ? {} : { timeout: 500 };
      const result = real.spawnSync(process.execPath, ['-e', stalled ? SILENT : ECHO], { ...options, ...(stalled ? shortened : { input }) });
      deno.calls.push({ command, args, options, result });
      return result;
    },
  };
});

let scratch = '';
beforeEach(() => {
  // `.native` expands the 8.3 short names of a Windows runner.
  scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neo-deno-'))).replace(/\\/g, '/');
  deno.calls.length = 0;
  deno.stallAt = -1;
  deno.info = JSON.stringify({ version: 1, modules: [] });
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function write(folder: string, files: Readonly<Record<string, string>>): string {
  const directory = `${scratch}/${folder}`;
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(`${directory}/${name}`), { recursive: true });
    writeFileSync(`${directory}/${name}`, text);
  }
  return directory;
}

/** A project configured by `deno.json` alone, whose files import `one`. */
const app = (...names: readonly string[]): string =>
  write('app', { 'deno.json': '{}', ...Object.fromEntries(names.map((name) => [name, "import 'one';\n"])) });

/** Where `one` goes from a file of the project: the question that reads the `deno.json`. */
function resolveOne(root: string, from: string): string | undefined {
  const classic = createClassicBinding(ts);
  return classic.resolveModule('one', `${root}/${from}`, classic.resolveProject({ cwd: root }));
}

function thrownBy(run: () => unknown): Error | undefined {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  return undefined;
}

/** The stalled command was ended by `SIGKILL`, is gone, and is the cause of the error. */
function expectKilled(error: Error | undefined, call: number): void {
  const result = deno.calls[call]?.result;
  expect(result?.signal).toBe('SIGKILL');
  expect(() => process.kill(result?.pid ?? 0, 0)).toThrow('ESRCH');
  expect(result?.error).toMatchObject({ code: 'ETIMEDOUT' });
  expect(error?.cause).toBe(result?.error);
}

const wayOut = (file: string): string => `\`deno install --entrypoint ${file}\` fills the cache of Deno and shows what it waits for.`;

it('gives every command 60 seconds and SIGKILL and resolves the import', () => {
  const root = app('c.ts');
  const one = write('cache/npm/one/1.0.0', { 'package.json': '{ "name": "one", "version": "1.0.0", "types": "index.d.ts" }', 'index.d.ts': 'export declare class One {}\n' });
  const file = pathToFileURL(`${root}/c.ts`).href;
  deno.info = JSON.stringify({
    version: 1,
    modules: [
      { kind: 'esm', specifier: file, local: `${root}/c.ts`, dependencies: [{ specifier: 'one', code: { specifier: 'npm:one@1.0.0' } }] },
      { kind: 'npm', specifier: 'npm:/one@1.0.0', npmPackage: 'one@1.0.0' },
    ],
    redirects: { 'npm:one@1.0.0': 'npm:/one@1.0.0' },
    npmPackages: { 'one@1.0.0': { name: 'one', version: '1.0.0', dependencies: [], localPath: one } },
  });

  const resolved = resolveOne(root, 'c.ts');

  expect(resolved).toBe(`${root}/node_modules/.deno/one@1.0.0/node_modules/one/index.d.ts`);
  const bound = { timeout: 60_000, killSignal: 'SIGKILL' };
  expect(deno.calls.map(({ command, args, options }) => ({ command, args, timeout: options.timeout, killSignal: options.killSignal }))).toEqual([
    { command: 'deno', args: ['--version'], ...bound },
    { command: 'deno', args: ['info', '--json', expect.stringMatching(/^data:application\/typescript,/)], ...bound },
  ]);
});

it('a stalled version read fails and leaves no child', () => {
  const root = app('c.ts');
  deno.stallAt = 0;

  const error = thrownBy(() => resolveOne(root, 'c.ts'));
  const message = error?.message ?? 'no error';

  expect(message).toContain('[NeoSyringe] `deno --version` ');
  expect(message).toContain('60 seconds');
  expect(message).toContain(`${root}/c.ts`);
  expect(message).not.toContain(' more');
  expect(message).not.toContain('data:');
  expect(message).not.toContain('deno install');
  expectKilled(error, 0);
});

it('a stalled info fails and says how to fill the cache', () => {
  const root = app('c.ts');
  deno.stallAt = 1;

  const error = thrownBy(() => resolveOne(root, 'c.ts'));
  const message = error?.message ?? 'no error';

  expect(message).toContain('[NeoSyringe] `deno info` ');
  expect(message).toContain('60 seconds');
  expect(message.slice(-wayOut(`${root}/c.ts`).length)).toBe(wayOut(`${root}/c.ts`));
  expect(message).not.toContain(' more');
  expect(message).not.toContain('data:');
  expectKilled(error, 1);
});

it('a stalled version read of several files counts the others', () => {
  const root = app('a.ts', 'b.ts', 'c.ts');
  deno.stallAt = 0;

  const error = thrownBy(() => resolveOne(root, 'c.ts'));

  expect(error?.message ?? 'no error').toContain(`${root}/a.ts and 2 more`);
});

it('a later stalled info names its own first file and count', () => {
  // More long names than one argument of a process holds: Deno is asked in several calls.
  const argument = process.platform === 'win32' ? 32_000 : 131_072;
  const names = Array.from({ length: Math.ceil(argument / 100) }, (_, index) => `src/${'m'.repeat(80)}${index}.ts`);
  const root = app(...names);
  deno.stallAt = 2;

  const error = thrownBy(() => resolveOne(root, names[0] ?? ''));

  const module = decodeURIComponent(deno.calls[2]?.args.at(-1) ?? '');
  const files = [...module.matchAll(/import "([^"]+)";/g)].map((match) => fileURLToPath(match[1] ?? '').replace(/\\/g, '/'));
  expect(files.length).toBeGreaterThan(1);
  expect(error?.message ?? 'no error').toContain(`${files[0]} and ${files.length - 1} more`);
  expect(error?.message).toContain(wayOut(files[0] ?? ''));
}, 60_000);
