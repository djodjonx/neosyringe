import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, it } from 'vitest';
import type { NodeRef } from '../../src/compiler';
import { createNativeBinding, type NativeBinding, type NativeProgram } from '../../src/bindings/typescript-native';
import * as processModule from '../../src/bindings/typescript-native/process';
import * as viewModule from '../../src/bindings/typescript-native/view';
import { SUPPORTED_TYPESCRIPT } from '../../src/typescriptSupport';
import { exited } from '../compilerSession/open';
import { fileNamed, identifiersNamed } from './observe';
import { FIXTURE_ROOT, openNative } from './open';

// One test per private part of the installed 7.1 client that the binding reads by structure, and per error text it matches. The job
// of the newest 7.1 patch runs this folder: a test that fails names the part that patch lost.

const load = createRequire(import.meta.url);
const PACKAGE = path.dirname(load.resolve('typescript-native/package.json'));
const VERSION = (load('typescript-native/package.json') as { version: string }).version;

const { isProcessFailure } = processModule;
/** The texts the binding matches, as its modules export them: a missing export fails on the assertion of its test. */
const PROCESS_TEXTS = Reflect.get(processModule, 'PROCESS_TEXTS') as readonly string[] | undefined;
const SNAPSHOT_GONE = Reflect.get(viewModule, 'SNAPSHOT_GONE') as RegExp | undefined;

interface Channel {
  readonly child: ChildProcess;
  close(): void;
  requestSync(method: string, payload: string): string;
}

const channelOf = (api: object): Channel => Reflect.get(Reflect.get(api, 'client') as object, 'channel') as Channel;

/** What a test opened: released after it, whatever it did. */
const releases: (() => void)[] = [];

afterEach(() => {
  for (const release of releases.splice(0).reverse()) release();
});

/** Runs a release that may meet a process, or a client, that the test altered or ended. */
function quietly(release: () => void): void {
  try {
    release();
  } catch {
    // Nothing left to release.
  }
}

function project(): { dir: string; file: string } {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neosyringe-parts-'))).split(path.sep).join('/');
  releases.push(() => rmSync(dir, { recursive: true, force: true }));
  const file = `${dir}/a.ts`;
  writeFileSync(file, 'export const a = 1;\n');
  writeFileSync(`${dir}/tsconfig.json`, '{ "files": ["a.ts"] }\n');
  return { dir, file };
}

async function modules() {
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  return { version: VERSION, sync, ast, is, fs };
}

/** What `read` sees on the channel of the client as the package ships it. */
async function installed<T>(read: (channel: Channel) => T): Promise<T> {
  const { sync } = await modules();
  const api = new sync.API({ cwd: project().dir });
  try {
    return read(channelOf(api));
  } finally {
    api.close();
  }
}

interface Started {
  readonly pid: number;
  closes: number;
}

/** The binding over the real client, `remove` run on the channel of each process it starts. */
async function bindingWith(remove: (channel: Channel) => void): Promise<{ binding: NativeBinding; started: Started[] }> {
  const compiler = await modules();
  const started: Started[] = [];
  const Base = compiler.sync.API as unknown as new (options: object) => { close(): void };
  class Altered extends Base {
    constructor(options: object) {
      super(options);
      const channel = channelOf(this);
      const record = { pid: channel.child.pid as number, closes: 0 };
      started.push(record);
      // `close` is a getter that keeps itself on the instance at its first read: the count wraps what it kept.
      const close = this.close;
      Object.defineProperty(this, 'close', {
        configurable: true,
        value: () => {
          record.closes += 1;
          close.call(this);
        },
      });
      remove(channel);
    }
  }
  const binding = createNativeBinding({ ...compiler, sync: { ...compiler.sync, API: Altered } });
  releases.push(() => {
    quietly(() => binding.close());
    for (const { pid } of started) quietly(() => process.kill(pid, 'SIGKILL'));
  });
  return { binding, started };
}

function thrownBy(run: () => unknown): Error | undefined {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  return undefined;
}

function expectRefusal(error: Error | undefined, part: string, route: string): void {
  const message = error?.message ?? '';
  expect(message, route).toMatch(/^NEO_TYPESCRIPT_UNSUPPORTED: /);
  expect(message, `${route}: the part`).toContain(`\`${part}\``);
  expect(message, `${route}: the version`).toContain(`typescript ${VERSION} `);
  expect(message, `${route}: the range`).toContain(SUPPORTED_TYPESCRIPT);
  expect(message, `${route}: installing the range is no remedy`).not.toContain('Install a supported version');
}

/** A session and a read of the shared process, on a client without `part`: each is refused, its process closed once and gone. */
async function refusesWithout(part: string, remove: (channel: Channel) => void): Promise<void> {
  const { binding, started } = await bindingWith(remove);
  const { dir, file } = project();
  const routes = {
    openSession: () => binding.openSession({ options: {}, fileNames: [], root: dir }),
    parseFile: () => binding.parseFile(file, 'export const a = 1;\n'),
  };
  for (const [route, run] of Object.entries(routes)) {
    const before = started.length;
    expectRefusal(thrownBy(run), part, route);
    expect(started.length - before, `${route}: one process`).toBe(1);
    const last = started[started.length - 1] as Started;
    expect(last.closes, `${route}: closed once`).toBe(1);
    expect(await exited(last.pid), `${route}: the process is gone`).toBe(true);
  }
}

it('pid', { timeout: 60_000 }, async () => {
  expect(await installed((channel) => typeof channel.child.pid), `typescript ${VERSION} has child.pid`).toBe('number');
  await refusesWithout('child.pid', (channel) => Reflect.set(channel.child, 'pid', undefined));
});

it('child.once', { timeout: 60_000 }, async () => {
  expect(await installed((channel) => typeof channel.child.once), `typescript ${VERSION} has child.once`).toBe('function');
  await refusesWithout('child.once', (channel) => Reflect.set(channel.child, 'once', undefined));
});

it('channel.close', { timeout: 60_000 }, async () => {
  expect(await installed((channel) => typeof channel.close), `typescript ${VERSION} has channel.close`).toBe('function');
  // The client cannot close without it: `api.close()` throws, and the process is still to end.
  await refusesWithout('channel.close', (channel) => Reflect.set(channel, 'close', undefined));
});

it('contentHash', { timeout: 60_000 }, async () => {
  const { dir, file } = project();
  const { binding, started } = await bindingWith(() => undefined);
  const options = { noLib: true, types: [] };
  const opened = { options, fileNames: [file] };

  const whole = binding.openView(opened);
  const source = whole.sourceFile(file) as object;
  expect(typeof Reflect.get(source, 'contentHash'), `typescript ${VERSION} has contentHash`).toBe('string');
  whole.close();

  // The getter sits on the class of the client's source files.
  let holder: object | null = Object.getPrototypeOf(source) as object | null;
  while (holder !== null && !Object.hasOwn(holder, 'contentHash')) holder = Object.getPrototypeOf(holder) as object | null;
  const owner = holder as object;
  const original = Object.getOwnPropertyDescriptor(owner, 'contentHash') as PropertyDescriptor;
  Object.defineProperty(owner, 'contentHash', { configurable: true, get: () => undefined });
  releases.push(() => Object.defineProperty(owner, 'contentHash', original));

  const view = binding.openView(opened);
  const shared = started[started.length - 1] as Started;
  expectRefusal(thrownBy(() => view.revision), 'contentHash', 'openView');
  expect(shared.closes, 'openView: the shared process is closed once').toBe(1);
  expect(binding.pid, 'openView: no shared process is left').toBeUndefined();
  expect(await exited(shared.pid), 'openView: the process is gone').toBe(true);

  // A view of a program the caller opened only throws: the processes are the caller's and the binding's own reads.
  const { sync } = await modules();
  const api = new sync.API({ cwd: dir });
  releases.push(() => api.close());
  const snapshot = api.createSnapshot({ createPrograms: [{ rootFiles: [file], compilerOptions: options }] });
  const program = snapshot.operation.createdPrograms[0] as unknown as NativeProgram;
  binding.parseFile(file, 'export const a = 1;\n');
  const pid = binding.pid;
  const own = started[started.length - 1] as Started;
  expectRefusal(thrownBy(() => binding.viewOf(program).revision), 'contentHash', 'viewOf');
  expect(binding.pid, 'viewOf: the shared process stays').toBe(pid);
  expect(own.closes, 'viewOf: nothing is closed').toBe(0);
});

/** The files of the installed package that hold `text`: for a text no test can provoke. */
function filesHolding(text: string): string[] {
  const dist = path.join(PACKAGE, 'dist');
  return readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.js') && readFileSync(path.join(dist, name), 'utf8').includes(text));
}

it('Unexpected EOF', async () => {
  const text = 'Unexpected EOF while reading from child process';
  expect(PROCESS_TEXTS, 'process.ts exports the texts it matches').toEqual(expect.arrayContaining([text]));
  if (process.platform === 'win32') {
    // The channel reads a named pipe there, which a stand-in child does not serve: the text is looked for in the package.
    expect(filesHolding(text), `typescript ${VERSION} throws "${text}"`).not.toEqual([]);
    return;
  }
  // The channel of the installed client, over a child that ends when it receives the request.
  const file = path.join(PACKAGE, 'dist', 'api', 'syncChannel.js');
  const { SyncRpcChannel } = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as {
    SyncRpcChannel: new (exe: string, args: string[]) => Channel;
  };
  const channel = new SyncRpcChannel(process.execPath, ['-e', "process.stdin.once('data', () => process.exit(0))"]);
  releases.push(() => channel.close());
  const error = thrownBy(() => channel.requestSync('echo', 'x'));
  expect(error?.message).toMatch(new RegExp(`^${text}`));
  expect(isProcessFailure(error)).toBe(true);
});

it('SyncRpcChannel is closed', async () => {
  const text = 'SyncRpcChannel is closed';
  expect(PROCESS_TEXTS, 'process.ts exports the texts it matches').toEqual(expect.arrayContaining([text]));
  const { sync } = await modules();
  const { dir } = project();
  const api = new sync.API({ cwd: dir });
  releases.push(() => api.close());
  channelOf(api).close();
  const error = thrownBy(() => api.parseConfigFile(`${dir}/tsconfig.json`));
  expect(error?.message).toMatch(new RegExp(`^${text}`));
  expect(isProcessFailure(error)).toBe(true);
});

it('Child process exited', () => {
  const text = 'Child process exited';
  expect(PROCESS_TEXTS, 'process.ts exports the texts it matches').toEqual(expect.arrayContaining([text]));
  // Thrown on Windows only, while the named pipe is awaited, in a loop that blocks the event loop which would report the exit of a
  // stand-in child: it is not provoked, it is looked for in the files of the installed package.
  expect(filesHolding(text), `typescript ${VERSION} throws "${text}"`).not.toEqual([]);
});

it('SNAPSHOT_GONE', { timeout: 60_000 }, async () => {
  expect(SNAPSHOT_GONE).toBeInstanceOf(RegExp);
  const native = await openNative();
  releases.push(() => native.close());
  const { view } = native;
  const node = identifiersNamed(view, fileNamed(view, FIXTURE_ROOT, 'types'), 'tGeneric')[0] as NodeRef;
  const type = view.semantics.typeAt(node);
  native.disposeSnapshot();
  expect(thrownBy(() => view.semantics.typeText(type))?.message, `typescript ${VERSION} says a snapshot is gone`).toMatch(SNAPSHOT_GONE as RegExp);
});
