import { afterEach, expect, it } from 'vitest';
import { Analyzer } from '../../src/analyzer/Analyzer';
import { CompilerSessionClosedError, CompilerViewClosedError } from '../../src/compiler';
import { aliveNow, container, exited, openProject, pidOf, releaseProjects } from './open';

// Acceptance line -> test:
// A3 native session ends its process after a build
// A3 native session ends its process after a failed analysis
// A3 native session keeps one pid over three updates then ends it
// A4 native view after close is not a snapshot error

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
  const revisions = new Set<string>();
  for (const name of ['A1', 'A2', 'A3']) {
    project.session.update(project.file('a.ts'), container(name));
    revisions.add(project.session.view().revision);
    expect(pidOf(project.session), `the pid after the update of ${name}`).toBe(pid);
    expect(aliveNow(pid), `the process after the update of ${name}`).toBe(true);
  }
  expect(revisions.size, 'each update forced a rebuild').toBe(3);
  project.session.close();
  expect(await exited(pid), 'the process is gone after three updates').toBe(true);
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
