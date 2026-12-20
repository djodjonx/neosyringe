import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { diskFiles } from '../../src/app/diskFiles';
import { container, loadNative, mkdtempProject, releaseProjects, trackSession, tsconfigOf, writeProject } from './open';

// Acceptance line -> test:
// A5 native session opens a files tsconfig and lists its files
// A5 native session refuses target es5 and names it

afterEach(releaseProjects);

it('native session opens a files tsconfig and lists its files', async () => {
  const dir = writeProject({ 'a.ts': container('A'), 'sub/b.ts': container('B') }, mkdtempProject());
  const native = await loadNative();
  expect(typeof native.readProject, 'the native binding reads a tsconfig').toBe('function');
  const project = native.readProject(path.join(dir, 'tsconfig.json'));
  // The compiler gives paths with `/` on every OS; `dir` is in the form of the OS.
  expect(project.root, 'the root is the directory of the tsconfig').toBe(dir.replace(/\\/g, '/'));
  expect([...project.fileNames].map((name) => path.relative(dir, name)).sort()).toEqual(['a.ts', path.join('sub', 'b.ts')]);

  const session = trackSession(native.openSession(project, diskFiles));
  const view = session.view();
  // Only the files under `dir`: on another drive `path.relative` gives an absolute path, which does not start with `..`.
  const listed = view
    .sourceFiles()
    .map((file) => path.relative(dir, view.syntax.fileNameOf(file)))
    .filter((name) => !name.startsWith('..') && !path.isAbsolute(name));
  expect(listed.sort(), 'the view lists the files of the tsconfig').toEqual(['a.ts', path.join('sub', 'b.ts')]);
});

it('native session refuses target es5 and names it', async () => {
  // 6.0 accepts `target: es5` with this flag and 7.1 removed it: only the program of 7.1 says so.
  const dir = mkdtempProject();
  writeProject({ 'a.ts': container('A') }, dir);
  writeFileSync(path.join(dir, 'tsconfig.json'), tsconfigOf(['a.ts'], { target: 'es5', ignoreDeprecations: '6.0' }));
  const native = await loadNative();
  expect(typeof native.openSession, 'the native binding opens a session').toBe('function');
  const project = native.readProject(path.join(dir, 'tsconfig.json'));
  let thrown: unknown;
  try {
    trackSession(native.openSession(project, diskFiles));
  } catch (error) {
    thrown = error;
  }
  expect(thrown, 'openSession refuses the option').toBeInstanceOf(Error);
  expect((thrown as Error).message).toMatch(/target/i);
  expect((thrown as Error).message, 'the text of the program error').toContain("Option 'target=ES5' has been removed");
});
