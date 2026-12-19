import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { Analyzer } from '../src/analyzer/Analyzer';
import { analysisCounters } from '../src/app/testing';
import { diskFiles } from '../src/app/diskFiles';
import { createClassicBinding } from '../src/bindings/typescript-classic';
import * as port from '../src/compiler';
import type { ProgramView } from '../src/compiler';

// Acceptance line -> test (`describe::test`):
// A2 CompilerSession::revision per call
// A3 CompilerSession::scoped revision and one analysis
// A5 CompilerSession::overlay wins until forget
// A6 CompilerSession::closed session throws
// A7 CompilerSession::two sessions stay apart
// A8 CompilerSession::view entry scope

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const neosyringeEntry = path.join(repoRoot, 'packages/neosyringe/src/index.ts');
// The session API is read through these shapes until the port declares it (the seam is what this suite pins).
interface CompilerSession {
  update(file: string, text: string): void;
  forget(file: string): void;
  addRoot(file: string): void;
  revalidate(): void;
  view(scope?: { entry: string }): ProgramView;
  close(): void;
}
const CompilerSessionClosedError = Reflect.get(port, 'CompilerSessionClosedError') as new (...args: never[]) => Error;
const binding = createClassicBinding(ts) as unknown as {
  openSession?: (project: { root: string; options: ts.CompilerOptions; fileNames: string[] }, files: typeof diskFiles) => CompilerSession;
};

const NEO = "import { defineBuilderConfig } from '@djodjonx/neosyringe';";
const container = (name: string): string =>
  `${NEO}\nexport class ${name} {}\nexport const c = defineBuilderConfig({ injections: [{ token: ${name} }] });\n`;
const importing = (name: string, from: string, imported: string): string =>
  `${NEO}\nimport { ${imported} } from './${from}';\nexport class ${name} { constructor(public dep: ${imported}) {} }\n`
  + `export const c = defineBuilderConfig({ injections: [{ token: ${imported} }, { token: ${name} }] });\n`;

const sessions: CompilerSession[] = [];
const directories: string[] = [];

afterEach(() => {
  for (const session of sessions.splice(0)) session.close();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

interface Project {
  dir: string;
  file(name: string): string;
  session: CompilerSession;
}

const options: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  strict: true,
  noLib: true,
  types: [],
  skipLibCheck: true,
  paths: { '@djodjonx/neosyringe': [neosyringeEntry] },
};

/** A project on the disk, every file a root, one session opened on it through the binding. */
function open(files: Record<string, string>, dir = mkdtempProject()): Project {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  const file = (name: string): string => path.join(dir, name).replace(/\\/g, '/');
  expect(typeof binding.openSession, 'the classic binding opens a session').toBe('function');
  const session = binding.openSession!({ root: dir, options, fileNames: Object.keys(files).map(file) }, diskFiles);
  sessions.push(session);
  return { dir, file, session };
}

function mkdtempProject(): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'neosyringe-session-')));
  directories.push(dir);
  return dir;
}

function analyse(project: Project, scope?: { entry: string }) {
  const view = project.session.view(scope);
  return new Analyzer(view, { root: project.dir, validation: 'strict' }).extractAll();
}

/** The classes the registrations of these graphs name. */
function registered(graphs: ReturnType<typeof analyse>): string[] {
  return graphs.flatMap((graph) => [...graph.nodes.values()].map((node) => node.service.tokenClass?.name ?? '')).sort();
}

describe('CompilerSession', () => {
  it('revision per call', () => {
    const project = open({ 'a.ts': container('A'), 'b.ts': container('B') });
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

  it('scoped revision and one analysis', () => {
    const project = open({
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

  it('overlay wins until forget', () => {
    const project = open({ 'a.ts': container('OnDisk') });
    const a = project.file('a.ts');
    expect(registered(analyse(project))).toEqual(['OnDisk']);
    project.session.update(a, container('Overlay'));
    expect(registered(analyse(project))).toEqual(['Overlay']);
    project.session.forget(a);
    expect(registered(analyse(project))).toEqual(['OnDisk']);
  });

  it('closed session throws', () => {
    const project = open({ 'a.ts': container('A') });
    project.session.close();
    expect(() => project.session.view()).toThrow(CompilerSessionClosedError);
    expect(() => project.session.view()).toThrow(/closed/);
    expect(() => project.session.update(project.file('a.ts'), container('B'))).toThrow(CompilerSessionClosedError);
    expect(() => project.session.close()).not.toThrow();
    expect(() => project.session.view(), 'a second close() leaves the session closed').toThrow(CompilerSessionClosedError);
  });

  it('two sessions stay apart', () => {
    const left = open({ 'a.ts': container('A') });
    const right = open({ 'a.ts': container('A') });
    const seen = right.session.view().revision;
    left.session.update(left.file('a.ts'), container('Changed'));
    expect(right.session.view().revision, 'an update in one session').toBe(seen);
    expect(left.session.view().revision).not.toBe(right.session.view().revision);

    // One root, two sessions, two overlays: each analysis holds the text of its own session.
    const shared = open({ 'a.ts': container('OnDisk') });
    const other = open({ 'a.ts': container('OnDisk') }, shared.dir);
    shared.session.update(shared.file('a.ts'), container('First'));
    other.session.update(other.file('a.ts'), container('Second'));
    expect(registered(analyse(shared))).toEqual(['First']);
    expect(registered(analyse(other))).toEqual(['Second']);
  });

  it('view entry scope', () => {
    const project = open({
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
