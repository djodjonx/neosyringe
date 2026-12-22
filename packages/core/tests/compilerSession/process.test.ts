import { afterEach, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { createNativeBinding } from '../../src/bindings/typescript-native';
import { CompilerSessionClosedError, CompilerViewClosedError } from '../../src/compiler';
import { analyse, aliveNow, container, exited, mkdtempProject, openProject, pidOf, registered, releaseProjects } from './open';

// Acceptance line -> test:
// A3 native session ends its process after a build
// A3 native session ends its process after a failed analysis
// A3 native session keeps one pid over three updates then ends it
// A3 native session ends its process when the client does not name it
// A4 native view after close is not a snapshot error
// A5 the exit of the host does not throw when the shared compiler process is already gone

afterEach(releaseProjects);

it('native session ends its process after a build', async () => {
  const project = await openProject('typescript-native', { 'a.ts': container('A') });
  const pid = pidOf(project.session);
  expect(project.session.view().sourceFiles().length, 'the build read the project').toBeGreaterThan(0);
  expect(aliveNow(pid), 'the process lives while the session is open').toBe(true);
  project.session.close();
  expect(await exited(pid), 'the process is gone after close()').toBe(true);
});

it('native session ends its process after a failed analysis', async () => {
  const project = await openProject('typescript-native', { 'a.ts': container('A') });
  const pid = pidOf(project.session);
  // A rebuild closes the views of the program it replaces: the analysis of a stale view fails half way, on the real path.
  const stale = project.session.view();
  project.session.update(project.file('a.ts'), container('B'));
  project.session.view();
  expect(() => new Analyzer(stale, { root: project.dir, validation: 'strict' }).extractAll(), 'the analysis of a stale view throws').toThrow(
    CompilerViewClosedError,
  );
  expect(aliveNow(pid), 'the session still holds its process after the throw').toBe(true);
  project.session.close();
  expect(await exited(pid), 'the process is gone after a throwing analysis').toBe(true);
});

it('native session keeps one pid over three updates then ends it', async () => {
  const project = await openProject('typescript-native', { 'a.ts': container('A') });
  const pid = pidOf(project.session);
  for (const name of ['A1', 'A2', 'A3']) {
    const built = project.session.stats().programsBuilt;
    project.session.update(project.file('a.ts'), container(name));
    expect(registered(analyse(project)), `the analysis reads the text of ${name}`).toEqual([name]);
    expect(project.session.stats().programsBuilt, `the update of ${name} built one program`).toBe(built + 1);
    expect(pidOf(project.session), `the pid after the update of ${name}`).toBe(pid);
    expect(aliveNow(pid), `the process after the update of ${name}`).toBe(true);
  }
  project.session.close();
  expect(await exited(pid), 'the process is gone after three updates').toBe(true);
});

it('native session ends its process when the client does not name it', async () => {
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  // A client of another shape: no `client.channel.child`. The session cannot name its process, and must not leave it running.
  let closes = 0;
  class UnnamedProcess {
    close(): void {
      closes += 1;
    }
  }
  const binding = createNativeBinding({ sync: { ...sync, API: UnnamedProcess }, ast, is, fs });
  const dir = mkdtempProject();
  expect(() => binding.openSession({ options: {}, fileNames: [], root: dir }), 'openSession refuses a client it cannot name').toThrow(
    /^NEO_TYPESCRIPT_UNSUPPORTED: .*has no `child\.pid`/,
  );
  expect(closes, 'the client was closed before the throw').toBe(1);
});

it('native view after close is not a snapshot error', async () => {
  const project = await openProject('typescript-native', { 'a.ts': container('A') });
  const pid = pidOf(project.session);
  const view = project.session.view();
  project.session.close();
  expect(await exited(pid), 'the process is gone after close()').toBe(true);

  const thrown = (call: () => unknown): Error => {
    try {
      call();
    } catch (error) {
      return error as Error;
    }
    throw new Error('the call did not throw');
  };
  const afterClose = thrown(() => project.session.view());
  expect(afterClose, 'view() after close()').toBeInstanceOf(CompilerSessionClosedError);
  expect(afterClose.message).not.toMatch(/snapshot \d+ not found/);
  expect(thrown(() => project.session.update(project.file('a.ts'), container('B'))), 'update() after close()').toBeInstanceOf(
    CompilerSessionClosedError,
  );
  const oldView = thrown(() => view.sourceFiles());
  expect(oldView, 'a view taken before close()').toBeInstanceOf(CompilerViewClosedError);
  expect(oldView.message).not.toMatch(/snapshot \d+ not found/);
  expect(() => project.session.close(), 'a second close() does nothing').not.toThrow();
});

it('the exit of the host does not throw when the shared compiler process is already gone', async () => {
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
  // A process that died before the host exits: its client throws what the 7.1 sync channel throws on a closed pipe.
  class GoneProcess {
    // The parts the binding reads where a process starts, or it refuses the client before the hook.
    readonly client = { channel: { child: { pid: 0, once: () => undefined }, close: () => undefined } };
    close(): void {
      throw new Error('Unexpected EOF while reading from child process (unknown reason)');
    }
  }
  const binding = createNativeBinding({ sync: { ...sync, API: GoneProcess }, ast, is, fs });
  const before = new Set(process.listeners('exit'));
  // The first read starts the shared process, which hooks the exit of the host; this client has no parser, so the read itself fails.
  expect(() => binding.configChain('/nowhere/tsconfig.json')).toThrow();
  const hooked = process.listeners('exit').filter((listener) => !before.has(listener));
  try {
    expect(hooked, 'the shared process hooks the exit of the host').toHaveLength(1);
    expect(() => hooked[0]?.(0), 'the exit hook ends a process that is gone without throwing').not.toThrow();
  } finally {
    for (const listener of hooked) process.off('exit', listener);
  }
});
