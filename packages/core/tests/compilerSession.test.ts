import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analysisCounters } from '../src/app/testing';
import { CompilerSessionClosedError } from '../src/compiler';
import { analyse, BINDINGS, container, importing, openProject, registered, releaseProjects } from './compilerSession/open';

// Acceptance line -> test (`describe.each` names each one `CompilerSession [<binding id>]`; the native ones are):
// A1 CompilerSession [typescript-native] revision per call
// A1 CompilerSession [typescript-native] scoped revision and one analysis
// A1 CompilerSession [typescript-native] two sessions stay apart
// A1 CompilerSession [typescript-native] view entry scope
// A2 CompilerSession [typescript-native] overlay wins until forget
// A4 CompilerSession [typescript-native] closed session throws
// The same six run under `CompilerSession [typescript-classic]`.
// The opener is the only difference between the two: each binding reads the `tsconfig.json` written in the temp project.

afterEach(releaseProjects);

describe.each(BINDINGS)('CompilerSession [%s]', (id) => {
  const open = (files: Record<string, string>, dir?: string) => openProject(id, files, dir);

  it('revision per call', async () => {
    const project = await open({ 'a.ts': container('A'), 'b.ts': container('B') });
    const a = project.file('a.ts');
    const revision = (): string => project.session.view().revision;
    const first = revision();

    expect(revision(), 'view() twice').toBe(first);
    project.session.update(a, container('A'));
    expect(revision(), 'update with the text the file already has').toBe(first);
    project.session.forget(a);
    expect(revision(), 'forget of a file with no overlay').toBe(first);
    project.session.addRoot(a);
    expect(revision(), 'addRoot of a root the session knows').toBe(first);
    project.session.revalidate();
    expect(revision(), 'revalidate with no change on the disk').toBe(first);

    project.session.update(a, container('A2'));
    const second = revision();
    expect(second, 'a new text').not.toBe(first);
    project.session.update(a, container('A2'));
    expect(revision(), 'the same overlay text written again').toBe(second);

    project.session.forget(a);
    const third = revision();
    expect(third, 'forget of an overlay').not.toBe(second);

    writeFileSync(project.file('b.ts'), container('B2'));
    project.session.revalidate();
    const fourth = revision();
    expect(fourth, 'revalidate after a change on the disk').not.toBe(third);

    writeFileSync(project.file('late.ts'), container('Late'));
    project.session.addRoot(project.file('late.ts'));
    expect(revision(), 'a new root').not.toBe(fourth);
  });

  it('scoped revision and one analysis', async () => {
    const project = await open({
      'a.ts': container('A'),
      'b.ts': importing('B', 'a', 'A'),
      'c.ts': container('C'),
    });
    const [a, b, c] = ['a.ts', 'b.ts', 'c.ts'].map((name: string) => project.file(name));

    // Two views of one revision share one analysis; a changed update makes one more.
    const start = analysisCounters().collections;
    analyse(project);
    expect(analysisCounters().collections - start, 'the first analysis').toBe(1);
    analyse(project);
    expect(analysisCounters().collections - start, 'a second view of the same revision').toBe(1);
    project.session.update(a, container('A2'));
    analyse(project);
    expect(analysisCounters().collections - start, 'after a changed update').toBe(2);

    // A file the entry does not import leaves the revision of that entry alone.
    const before = { b: project.session.view({ entry: b }).revision, c: project.session.view({ entry: c }).revision };
    project.session.update(a, container('A3'));
    expect(project.session.view({ entry: c }).revision, 'c does not import a').toBe(before.c);
    expect(project.session.view({ entry: b }).revision, 'b imports a').not.toBe(before.b);
    expect(project.session.view({ entry: b }).revision, 'an entry has its own revision').not.toBe(project.session.view({ entry: c }).revision);

    // Two entries of one session revision: each analysis holds its own file, and each one is counted.
    const scoped = analysisCounters().collections;
    const ofC = analyse(project, { entry: c });
    const ofA = analyse(project, { entry: a });
    expect(analysisCounters().collections - scoped, 'one collection per entry').toBe(2);
    expect(registered(ofC)).toEqual(['C']);
    expect(registered(ofA)).toEqual(['A3']);
  });

  it('overlay wins until forget', async () => {
    const project = await open({ 'a.ts': container('OnDisk') });
    const a = project.file('a.ts');
    expect(registered(analyse(project))).toEqual(['OnDisk']);
    project.session.update(a, container('Overlay'));
    expect(registered(analyse(project))).toEqual(['Overlay']);
    project.session.forget(a);
    expect(registered(analyse(project))).toEqual(['OnDisk']);
  });

  it('closed session throws', async () => {
    const project = await open({ 'a.ts': container('A') });
    project.session.close();
    expect(() => project.session.view()).toThrow(CompilerSessionClosedError);
    expect(() => project.session.view()).toThrow(/closed/);
    expect(() => project.session.update(project.file('a.ts'), container('B'))).toThrow(CompilerSessionClosedError);
    expect(() => project.session.close()).not.toThrow();
    expect(() => project.session.view(), 'a second close() leaves the session closed').toThrow(CompilerSessionClosedError);
  });

  it('two sessions stay apart', async () => {
    const left = await open({ 'a.ts': container('A') });
    const right = await open({ 'a.ts': container('A') });
    const seen = right.session.view().revision;
    left.session.update(left.file('a.ts'), container('Changed'));
    expect(right.session.view().revision, 'an update in one session').toBe(seen);
    expect(left.session.view().revision).not.toBe(right.session.view().revision);

    // One root, two sessions, two overlays: each analysis holds the text of its own session.
    const shared = await open({ 'a.ts': container('OnDisk') });
    const other = await open({ 'a.ts': container('OnDisk') }, shared.dir);
    shared.session.update(shared.file('a.ts'), container('First'));
    other.session.update(other.file('a.ts'), container('Second'));
    expect(registered(analyse(shared))).toEqual(['First']);
    expect(registered(analyse(other))).toEqual(['Second']);
  });

  it('view entry scope', async () => {
    const project = await open({
      'a.ts': container('A'),
      'b.ts': importing('B', 'a', 'A'),
      'c.ts': container('C'),
    });
    const names = (scope?: { entry: string }): string[] => {
      const view = project.session.view(scope);
      return view.sourceFiles().map((file) => path.basename(view.syntax.fileNameOf(file))).filter((name) => /^[abc]\.ts$/.test(name)).sort();
    };
    expect(names({ entry: project.file('b.ts') })).toEqual(['a.ts', 'b.ts']);
    expect(names({ entry: project.file('c.ts') })).toEqual(['c.ts']);
    expect(names()).toEqual(['a.ts', 'b.ts', 'c.ts']);
  });
});
