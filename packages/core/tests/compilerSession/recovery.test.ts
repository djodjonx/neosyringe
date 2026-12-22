import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { diskFiles } from '../../src/app/diskFiles';
import { createNativeBinding } from '../../src/bindings/typescript-native';
import type { EmittingSession } from '../../src/compiler';
import { aliveNow, container, exited, importing, mkdtempProject, pidOf, releaseProjects, trackSession, writeProject } from './open';

// Acceptance line -> test (the compiler process is really killed, SIGKILL):
// A1 a death seen by a view closes the session
// A2 a death seen by revalidate, emit or dependenciesOf closes the session
// A2 a death during the opening is a process error
// A3 emit has its diagnostics before the first file
// A4 a dead session closes its client once

afterEach(releaseProjects);

const SLOW = 60_000;
const PROCESS_ERROR = /^CompilerProcessError: The compiler process failed in /;

/** What the test sees of one client: its process, and how often it was closed. */
interface Client {
  readonly pid: number;
  closes: number;
}

/** What a test does to the clients of its binding. */
interface Faults {
  /** Runs after each snapshot a client built. */
  afterSnapshot?: (client: Client) => void;
  /** Disposing a snapshot throws this. */
  disposeError?: Error;
}

/** The native binding over the 7.1 modules, with an API subclass that counts the closes of each client. */
async function watchedBinding(faults: Faults = {}) {
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  const clients: Client[] = [];
  class Watched extends sync.API {
    constructor(options?: ConstructorParameters<typeof sync.API>[0]) {
      super(options);
      const client: Client = { pid: (Reflect.get(this, 'client') as { channel: { child: { pid: number } } }).channel.child.pid, closes: 0 };
      clients.push(client);
      // Each method is a getter that keeps itself on the instance at its first read: the wrappers replace what it kept.
      // Its overloads hide the parameter: the wrapper hands on what it was given.
      const create = this.createSnapshot as (params: object) => object;
      const close = this.close;
      Object.defineProperty(this, 'createSnapshot', {
        configurable: true,
        value: (params: object) => {
          const snapshot = create.call(this, params);
          if (faults.disposeError) {
            Object.defineProperty(snapshot, 'dispose', {
              configurable: true,
              value: () => {
                throw faults.disposeError;
              },
            });
          }
          faults.afterSnapshot?.(client);
          return snapshot;
        },
      });
      Object.defineProperty(this, 'close', {
        configurable: true,
        value: () => {
          client.closes += 1;
          close.call(this);
        },
      });
    }
  }
  const binding = createNativeBinding({ sync: { ...sync, API: Watched }, ast, is, fs });
  return { binding, clientOf: (pid: number): Client | undefined => clients.find((client) => client.pid === pid), clients };
}

const TWO_FILES = { 'a.ts': container('A'), 'b.ts': importing('B', 'a', 'A') };

/** One session on a project of its own. */
async function opened(files: Record<string, string> = TWO_FILES, faults: Faults = {}) {
  const watched = await watchedBinding(faults);
  const dir = writeProject(files, mkdtempProject());
  const file = (name: string): string => path.join(dir, name).replace(/\\/g, '/');
  const session = trackSession(watched.binding.openSession(watched.binding.readProject(file('tsconfig.json')), diskFiles));
  return { ...watched, file, session, pid: pidOf(session) };
}

async function kill(pid: number): Promise<void> {
  process.kill(pid, 'SIGKILL');
  expect(await exited(pid), 'the killed compiler process is gone').toBe(true);
}

/** `name: message` of what the call throws. */
function thrown(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  }
  return 'nothing thrown';
}

/** What the session shows of a death: the error of the call, whether it reads closed, and its process id. */
function seen(session: EmittingSession & { readonly pid: number }, call: () => unknown) {
  return { error: thrown(call), closed: session.closed, pid: session.pid };
}

const dead = (pid: number) => ({ error: expect.stringMatching(PROCESS_ERROR), closed: true, pid });

it('a death seen by a view closes the session', { timeout: SLOW }, async () => {
  const dirty = await opened();
  dirty.session.update(dirty.file('a.ts'), container('Other'));
  await kill(dirty.pid);
  expect(seen(dirty.session, () => dirty.session.view()), 'view() that builds a program').toEqual(dead(dirty.pid));
  expect(seen(dirty.session, () => dirty.session.view()), 'view() again').toEqual(dead(dirty.pid));
  expect(seen(dirty.session, () => dirty.session.view({ entry: dirty.file('b.ts') })), 'view({ entry }) after it').toEqual(dead(dirty.pid));

  const scoped = await opened();
  scoped.session.view();
  await kill(scoped.pid);
  expect(seen(scoped.session, () => scoped.session.view({ entry: scoped.file('b.ts') })), 'view({ entry }) on a built program').toEqual(
    dead(scoped.pid),
  );

  const read = await opened();
  const view = read.session.view();
  await kill(read.pid);
  expect(seen(read.session, () => view.sourceFile(read.file('a.ts'))), 'a read of a view').toEqual(dead(read.pid));
  expect(thrown(() => view.sourceFile(read.file('b.ts'))), 'a second read of that view').toMatch(PROCESS_ERROR);
  expect(seen(read.session, () => read.session.view()), 'view() after a read saw the death').toEqual(dead(read.pid));
});

it('a death seen by revalidate, emit or dependenciesOf closes the session', { timeout: SLOW }, async () => {
  const calls: Record<string, (project: Awaited<ReturnType<typeof opened>>) => unknown> = {
    revalidate: ({ session, file }) => session.revalidate(file('b.ts')),
    emit: ({ session }) => session.emit({ writeFile: () => undefined }),
    dependenciesOf: ({ session, file }) => session.dependenciesOf(file('b.ts')),
  };
  for (const [name, call] of Object.entries(calls)) {
    const project = await opened();
    project.session.view();
    await kill(project.pid);
    expect(seen(project.session, () => call(project)), name).toEqual(dead(project.pid));
    expect(seen(project.session, () => call(project)), `${name} again`).toEqual(dead(project.pid));
  }
});

it('a death during the opening is a process error', { timeout: SLOW }, async () => {
  const killed: Client[] = [];
  const faults: Faults = {};
  const watched = await watchedBinding(faults);
  const dir = writeProject(TWO_FILES, mkdtempProject());
  const project = watched.binding.readProject(path.join(dir, 'tsconfig.json'));
  faults.afterSnapshot = (client) => {
    killed.push(client);
    process.kill(client.pid, 'SIGKILL');
  };
  expect(thrown(() => trackSession(watched.binding.openSession(project, diskFiles)))).toMatch(PROCESS_ERROR);
  expect(killed.map((client) => client.closes), 'the client of the session that never opened is closed once').toEqual([1]);
  await watched.binding.ended();
  expect(killed.map((client) => aliveNow(client.pid))).toEqual([false]);
});

it('emit has its diagnostics before the first file', { timeout: SLOW }, async () => {
  const project = await opened({ 'a.ts': "export const wrong: number = 'no';\n", 'b.ts': 'export const b = 1;\n' });
  const written: string[] = [];
  let outcome: ReturnType<EmittingSession['emit']> | undefined;
  const error = thrown(() => {
    outcome = project.session.emit({
      writeFile: (fileName) => {
        if (written.length === 0) process.kill(project.pid, 'SIGKILL');
        written.push(path.basename(fileName));
      },
    });
  });
  expect(error, 'a death while the sink writes does not reach emit').toBe('nothing thrown');
  expect(written.sort()).toEqual(['a.js', 'b.js']);
  expect(outcome?.diagnostics.map((diagnostic) => diagnostic.code)).toContain(2322);
});

it('a dead session closes its client once', { timeout: SLOW }, async () => {
  for (const death of ['seen', 'not seen'] as const) {
    const project = await opened();
    project.session.update(project.file('a.ts'), container('Other'));
    await kill(project.pid);
    if (death === 'seen') {
      expect(thrown(() => project.session.view()), 'the death is seen').toMatch(PROCESS_ERROR);
      expect(project.session.carry().overlays, 'a dead session still gives its texts').toEqual([[project.file('a.ts'), container('Other')]]);
    }
    expect(thrown(() => project.session.close()), `close(), death ${death}`).toBe('nothing thrown');
    expect(thrown(() => project.session.close()), `close() twice, death ${death}`).toBe('nothing thrown');
    expect(project.clientOf(project.pid)?.closes, `client closes, death ${death}`).toBe(1);
    expect(thrown(() => project.session.carry()), `carry() after close(), death ${death}`).toMatch(/^CompilerSessionClosedError: /);
    await project.binding.ended();
  }

  const faults: Faults = {};
  const project = await opened(TWO_FILES, faults);
  project.session.close();
  faults.disposeError = new Error('dispose boom');
  const broken = trackSession(project.binding.openSession(project.binding.readProject(project.file('tsconfig.json')), diskFiles));
  const pid = pidOf(broken);
  expect(thrown(() => broken.close()), 'a dispose error that is no process failure comes out').toBe('Error: dispose boom');
  expect(project.clientOf(pid)?.closes, 'its client is closed all the same').toBe(1);
  await project.binding.ended();
});
