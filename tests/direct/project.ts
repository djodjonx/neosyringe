import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assertBuilt, buildSandbox, release, type Compiler, type Sandbox } from '../e2e/helpers/plugin-sandbox';
import type { DirectRuntime } from './binary';

/**
 * Projects run by the real Deno or Node with the built entry, in a temporary folder with its own `node_modules`. Each project
 * has a `package.json`: Deno then reads the `node_modules` as it is.
 */

export const REGISTER = '@djodjonx/neosyringe-plugin/register';

/** What Deno needs, and no prompt for more. */
export const PERMISSIONS = ['--allow-read', '--allow-env', '--no-prompt'];

export interface DirectSandbox {
  readonly sandbox: Sandbox;
  readonly runtime: DirectRuntime;
}

export interface Ran {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function directSandbox(runtime: DirectRuntime, compiler: Compiler = 'classic'): DirectSandbox {
  assertBuilt();
  return { sandbox: buildSandbox(compiler), runtime };
}

export function releaseDirect(made: DirectSandbox | undefined): void {
  release(made?.sandbox);
}

/** A project of the sandbox: a tsconfig, a package.json and the files, whose names may hold folders. */
export function project(made: DirectSandbox, name: string, files: Readonly<Record<string, string>>, compilerOptions: object = {}): string {
  const directory = path.join(made.sandbox.root, 'projects', name);
  const tsconfig = {
    compilerOptions: { target: 'ESNext', module: 'ESNext', moduleResolution: 'bundler', allowImportingTsExtensions: true, strict: true, skipLibCheck: true, noEmit: true, ...compilerOptions },
    include: ['**/*.ts', '**/*.tsx'],
  };
  const manifest = { type: 'module', dependencies: { '@djodjonx/neosyringe': '*', '@djodjonx/neosyringe-plugin': '*' } };
  const all = { 'tsconfig.json': JSON.stringify(tsconfig), 'package.json': JSON.stringify(manifest), ...files };
  for (const [file, text] of Object.entries(all)) {
    const target = path.join(directory, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return directory;
}

/** The environment of a child: plain output, nothing of the test runner, a Deno cache of its own. */
function environment(made: DirectSandbox): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_OPTIONS: '', NO_COLOR: '1', DENO_DIR: path.join(made.sandbox.root, '.deno'), DENO_NO_UPDATE_CHECK: '1' };
  // Deno forces colors when this is set, whatever its value.
  delete env.FORCE_COLOR;
  return env;
}

/** The runtime of the sandbox with these arguments, in `cwd`. */
export function launch(made: DirectSandbox, cwd: string, args: readonly string[]): Ran {
  const child = spawnSync(made.runtime.path, args, { cwd, encoding: 'utf8', timeout: 90_000, env: environment(made) });
  return { status: child.status, stdout: child.stdout ?? '', stderr: `${child.stderr ?? ''}${child.error?.message ?? ''}` };
}

/** The same, left running: the watcher. */
export function launchRunning(made: DirectSandbox, cwd: string, args: readonly string[]): ChildProcessWithoutNullStreams {
  return spawn(made.runtime.path, args, { cwd, env: environment(made) });
}

/** The arguments that run `file`, with the entry imported first or without it. */
export function runArgs(made: DirectSandbox, file: string, hook = true): string[] {
  if (made.runtime.name === 'node') return [...(hook ? ['--import', REGISTER] : []), file];
  return ['run', ...(hook ? ['--import', `npm:${REGISTER}`] : []), ...PERMISSIONS, file];
}

export function run(made: DirectSandbox, cwd: string, file: string, hook = true): Ran {
  return launch(made, cwd, runArgs(made, file, hook));
}
