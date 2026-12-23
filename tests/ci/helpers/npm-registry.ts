import { execFileSync, spawn, type ChildProcess, type ChildProcessByStdio } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import type { Readable } from 'node:stream';

/**
 * A local npm registry for the suites that install an example as a user does, with `bun install` or `deno install`. It serves the
 * archives of one folder as the only version of each of their packages and sends every other package to the public registry.
 *
 * The server runs in the test process, so a command that reads it is run with `execute` or `start`, never with `spawnSync`.
 */

const UPSTREAM = 'https://registry.npmjs.org';
const OWN = '/@djodjonx/';

export interface Registry {
  readonly url: string;
  /** The archive of each package served, by package name. */
  readonly archives: Readonly<Record<string, string>>;
  close(): Promise<void>;
}

interface Served {
  readonly file: string;
  readonly version: string;
  readonly manifest: Record<string, unknown>;
  readonly bytes: Buffer;
}

function served(file: string): [string, Served] {
  const text = execFileSync('tar', ['-xzOf', file, 'package/package.json'], { encoding: 'utf8' });
  const manifest = JSON.parse(text) as Record<string, unknown> & { name: string; version: string };
  return [manifest.name, { file, version: manifest.version, manifest, bytes: readFileSync(file) }];
}

/** What npm, Bun and Deno read of a package: one version, `latest`. */
function packument(url: string, name: string, { file, version, manifest, bytes }: Served): string {
  const dist = {
    tarball: `${url}/-/archives/${path.basename(file)}`,
    shasum: createHash('sha1').update(bytes).digest('hex'),
    integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
  };
  return JSON.stringify({ name, 'dist-tags': { latest: version }, versions: { [version]: { ...manifest, dist } } });
}

export async function startRegistry(folder: string): Promise<Registry> {
  const packages = new Map(readdirSync(folder).filter((file) => file.endsWith('.tgz')).map((file) => served(path.join(folder, file))));
  if (packages.size === 0) throw new Error(`no archive in ${folder}`);
  let url = '';
  const server = createServer((request, response) => {
    const asked = decodeURIComponent((request.url ?? '/').split('?')[0] ?? '/');
    const found = packages.get(asked.slice(1));
    const archive = [...packages.values()].find(({ file }) => asked === `/-/archives/${path.basename(file)}`);
    if (found !== undefined) response.writeHead(200, { 'content-type': 'application/json' }).end(packument(url, asked.slice(1), found));
    else if (archive !== undefined) response.writeHead(200, { 'content-type': 'application/octet-stream' }).end(archive.bytes);
    // A package of the product that no archive holds is missing: the published one must not take its place.
    else if (asked.startsWith(OWN)) response.writeHead(404).end();
    else response.writeHead(302, { location: `${UPSTREAM}${request.url ?? '/'}` }).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('the registry has no port');
  url = `http://127.0.0.1:${address.port}`;
  return {
    url,
    archives: Object.fromEntries([...packages].map(([name, { file }]) => [name, file])),
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

/** A command left running, with everything it has written on its two streams. */
export interface Running {
  output(): string;
  /** Resolves once `part` has been written `times` times, rejects when the command ends or after `timeout`. */
  printed(part: string, times?: number, timeout?: number): Promise<void>;
  /** Kills the command and waits for its end. */
  stop(): Promise<void>;
}

export interface Ran {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface Command {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

/** Its own process group on POSIX: killing the group also ends what a task runner started. */
function launch({ command, args, cwd, env }: Command): ChildProcessByStdio<null, Readable, Readable> {
  return spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
}

function kill(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' || child.pid === undefined) child.kill('SIGKILL');
  else process.kill(-child.pid, 'SIGKILL');
}

export function start(command: Command): Running {
  const child = launch(command);
  let output = '';
  const ended = new Promise<void>((resolve) => child.on('close', () => resolve()));
  const listeners = new Set<() => void>();
  const read = (chunk: Buffer): void => {
    output += chunk.toString();
    for (const listener of listeners) listener();
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  return {
    output: () => output,
    printed: (part, times = 1, timeout = 90_000) => new Promise((resolve, reject) => {
      const done = (error?: Error): void => {
        clearTimeout(timer);
        listeners.delete(look);
        child.off('close', failed);
        if (error === undefined) resolve();
        else reject(error);
      };
      const look = (): void => {
        if (output.split(part).length > times) done();
      };
      const failed = (): void => done(new Error(`the command never printed ${part} ${times} times:\n${output}`));
      const timer = setTimeout(failed, timeout);
      listeners.add(look);
      child.on('close', failed);
      look();
    }),
    stop: async () => {
      kill(child);
      await ended;
    },
  };
}

/** Runs a command to its end. One that is still running after `timeout` is killed and answers a `null` status. */
export function execute(command: Command, timeout = 120_000): Promise<Ran> {
  return new Promise((resolve) => {
    const child = launch(command);
    const timer = setTimeout(() => kill(child), timeout);
    let stdout = '';
    let stderr = '';
    const done = (status: number | null): void => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    };
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on('error', (error) => {
      stderr += error.message;
      done(null);
    });
    child.on('close', done);
  });
}

/** A copy of `example` of the repository in `dest`, which must be empty: without what a run of its own left in it. */
export function copyExample(example: string, dest: string): void {
  if (!existsSync(example)) return;
  mkdirSync(dest, { recursive: true });
  cpSync(example, dest, { recursive: true, filter: (source) => !['node_modules', 'dist'].includes(path.basename(source)) });
}

/** Each file under `dir`, relative to it, with its bytes. */
function contents(dir: string): Map<string, Buffer> {
  const found = new Map<string, Buffer>();
  if (!existsSync(dir)) return found;
  for (const entry of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const full = path.join(dir, entry);
    if (statSync(full).isFile()) found.set(entry.split(path.sep).join('/'), readFileSync(full));
  }
  return found;
}

/** The files of `installed` that are not those of `archive`, whose own files are extracted under `scratch`. */
export function installedProblems(installed: string, archive: string, scratch: string): string[] {
  mkdirSync(scratch, { recursive: true });
  execFileSync('tar', ['-xzf', archive, '-C', scratch]);
  const expected = contents(path.join(scratch, 'package'));
  const actual = contents(installed);
  const problems: string[] = [];
  for (const [file, bytes] of expected) {
    const found = actual.get(file);
    if (found === undefined) problems.push(`${file} is missing`);
    else if (!found.equals(bytes)) problems.push(`${file} differs`);
  }
  for (const file of actual.keys()) if (!expected.has(file)) problems.push(`${file} is not in the archive`);
  return problems;
}
