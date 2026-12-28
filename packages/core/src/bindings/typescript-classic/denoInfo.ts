import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

/** `deno info --json`: the module graph as Deno resolved it, asked of the running Deno or of the `deno` of the `PATH`. */

/** One side of an import, the code or the type it names: where it goes, or why it goes nowhere. */
export interface DenoSide {
  readonly specifier?: string;
  readonly error?: string;
}

export interface DenoModule {
  readonly specifier: string;
  readonly local?: string;
  readonly error?: string;
  readonly npmPackage?: string;
  readonly dependencies?: readonly { readonly specifier: string; readonly code?: DenoSide; readonly type?: DenoSide }[];
}

export interface DenoNpmPackage {
  readonly name: string;
  readonly version: string;
  readonly dependencies: readonly string[];
  readonly localPath?: string;
}

export interface DenoInfo {
  readonly version: number;
  readonly modules: readonly DenoModule[];
  readonly redirects?: Readonly<Record<string, string>>;
  readonly npmPackages?: Readonly<Record<string, DenoNpmPackage>>;
}

/** The first Deno whose answer says where each npm package is. */
const MINIMUM = '2.8.3';
/** What one argument holds: 128 KB with its end on Linux, and a whole command line of Windows holds less. */
const ARGUMENT = process.platform === 'win32' ? 30_000 : 128 * 1024 - 1;
const HEAD = 'data:application/typescript,';
const NEEDS = '[NeoSyringe] Reading a deno.json runs `deno info`';
/** How long each command may take, in milliseconds: a `deno` that never answers would hold the host for ever. */
const TIMEOUT = 60_000;

type Command = 'deno --version' | 'deno info';

interface Running {
  readonly path: string;
  readonly version: string;
  /** Whether this run may start the command. Asks no question. */
  mayRun(command: string): boolean;
}

/** The Deno this process runs on, read from `globalThis`: the package has no Deno types. */
function running(): Running | undefined {
  const deno: unknown = Reflect.get(globalThis, 'Deno');
  if (typeof deno !== 'object' || deno === null) return undefined;
  const { execPath, version, permissions } = deno as {
    execPath(): string;
    version: { deno: string };
    permissions: { querySync(asked: { name: 'run'; command: string }): { state: string } };
  };
  return { path: execPath(), version: version.deno, mayRun: (command) => permissions.querySync({ name: 'run', command }).state === 'granted' };
}

function run(command: string, args: readonly string[], cwd: string): SpawnSyncReturns<string> {
  // `SIGKILL`: `spawnSync` waits for the child to end, and one that ignores `SIGTERM` would still hold the host.
  return spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 29, env: { ...process.env, NO_COLOR: '1' }, timeout: TIMEOUT, killSignal: 'SIGKILL' });
}

/** A command that did not answer in time, and the files that waited for it. `deno info` also downloads: a cold cache can be slow. */
function timedOut(command: Command, [first = '', ...others]: readonly string[]): string {
  const files = others.length === 0 ? first : `${first} and ${others.length} more`;
  const wayOut = command === 'deno info' ? ` \`deno install --entrypoint ${first}\` fills the cache of Deno and shows what it waits for.` : '';
  return `[NeoSyringe] \`${command}\` did not answer in ${TIMEOUT / 1000} seconds, reading ${files}.${wayOut}`;
}

function refused(path: string): string {
  return `${NEEDS}, and this run may not start it. Add --allow-run=deno; when the \`deno\` of the PATH is not the running one, add --allow-run=${path}.`;
}

/** The output of a command that ran to the end, or the reason it did not. */
function outputOf(ran: SpawnSyncReturns<string>, command: Command, files: readonly string[]): string {
  if (ran.error !== undefined) {
    if ('code' in ran.error && ran.error.code === 'ETIMEDOUT') throw new Error(timedOut(command, files), { cause: ran.error });
    const missing = 'code' in ran.error && ran.error.code === 'ENOENT';
    throw new Error(
      missing ? `${NEEDS}, and no \`deno\` command is in the PATH. Install Deno ${MINIMUM} or newer.` : `[NeoSyringe] \`deno info\` could not run: ${ran.error.message}`,
      { cause: ran.error },
    );
  }
  // A Deno without the `run` permission gives an object with nothing in it, and no error.
  if (ran.status === undefined) throw new Error(refused(running()?.path ?? 'deno'));
  if (ran.status !== 0) throw new Error(`[NeoSyringe] \`deno info\` failed with status ${String(ran.status)}: ${ran.stderr}`);
  return ran.stdout;
}

/** The version a `deno --version` answer states. */
function versionIn(answer: string): string | undefined {
  return /^deno (\S+)/.exec(answer)?.[1];
}

/**
 * The command of the running Deno: its path, or else the `deno` of the `PATH` when that is the same version. A command that
 * is not granted is never spawned: in a terminal, Deno would stop on a prompt.
 */
function commandOf(own: Running, cwd: string): string {
  if (own.mayRun(own.path)) return own.path;
  if (own.mayRun('deno') && versionIn(run('deno', ['--version'], cwd).stdout ?? '') === own.version) return 'deno';
  throw new Error(refused(own.path));
}

/** The command to ask, once it is known to be new enough. */
function supportedCommand(cwd: string, files: readonly string[]): string {
  const own = running();
  const version = own?.version ?? versionIn(outputOf(run('deno', ['--version'], cwd), 'deno --version', files)) ?? 'of an unknown version';
  if (version.localeCompare(MINIMUM, 'en', { numeric: true }) < 0) {
    throw new Error(`[NeoSyringe] Reading a deno.json needs Deno ${MINIMUM} or newer, found Deno ${version}.`);
  }
  return own === undefined ? 'deno' : commandOf(own, cwd);
}

/** A `data:` module and the files it imports. */
interface Importer {
  module: string;
  readonly files: string[];
}

/** The `data:` modules that import every one of the files, each short enough for one argument. */
function importersOf(files: readonly string[]): Importer[] {
  const importers: Importer[] = [];
  let current: Importer = { module: HEAD, files: [] };
  for (const file of files) {
    const line = encodeURIComponent(`import ${JSON.stringify(pathToFileURL(path.resolve(file)).href)};`);
    if (current.module !== HEAD && current.module.length + line.length > ARGUMENT) {
      importers.push(current);
      current = { module: HEAD, files: [] };
    }
    current.module += line;
    current.files.push(file);
  }
  return [...importers, current];
}

function answerOf(stdout: string): DenoInfo {
  let answer: DenoInfo;
  try {
    answer = JSON.parse(stdout) as DenoInfo;
  } catch (error) {
    throw new Error(`[NeoSyringe] \`deno info\` did not answer JSON: ${stdout.slice(0, 200)}`, { cause: error });
  }
  if (answer.version !== 1) throw new Error(`[NeoSyringe] \`deno info\` answered version ${String(answer.version)}: NeoSyringe reads version 1.`);
  return answer;
}

/** What Deno answers about the files, in one call or in several. It reads and writes `deno.lock` as `deno run` does. */
export function createDenoInfo(cwd: string): (files: readonly string[]) => DenoInfo[] {
  let command: string | undefined;
  return (files) => {
    command ??= supportedCommand(cwd, files);
    const asked = command;
    return importersOf(files).map(({ module, files: held }) => answerOf(outputOf(run(asked, ['info', '--json', module], cwd), 'deno info', held)));
  };
}
