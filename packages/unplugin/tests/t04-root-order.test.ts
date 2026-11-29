import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NEO, Workspace, outcome } from './helpers/session-harness';

/**
 * Topic 04, step 1: the session reads every root of the tsconfig, whatever the file that opens it. The output of a
 * transform does not depend on which file of the project the bundler transformed first.
 */

const workspace = new Workspace();
afterEach(() => workspace.release());

function project(prefix: string): string {
  const dir = workspace.tempDir(prefix);
  workspace.chdir(dir);
  // listed.ts and decls.d.ts are roots; app.ts is not listed by the tsconfig.
  workspace.writeTsconfig(dir, {}, { include: ['listed.ts', 'decls.d.ts'] });
  workspace.writeFiles(dir, {
    'decls.d.ts': "declare module 'ambient-x' { export class Ambient { constructor(); } }\n",
    'listed.ts': `${NEO}\nclass Listed {}\nexport const c = defineBuilderConfig({ injections: [{ token: Listed }] });\n`,
    'app.ts': `${NEO}\nimport { Ambient } from 'ambient-x';\nexport const c = defineBuilderConfig({ injections: [{ token: Ambient }] });\n`,
  });
  return dir;
}

describe('T04 order of the transforms', () => {
  it('T04-O1 transforming an unlisted file before or after a listed one gives one output', () => {
    const dirA = project('t04-o1-a-');
    const unlistedFirst = workspace.vite(path.join(dirA, 'tsconfig.json'));
    const first = outcome(() => unlistedFirst.transform(path.join(dirA, 'app.ts')));
    const dirB = project('t04-o1-b-');
    const listedFirst = workspace.vite(path.join(dirB, 'tsconfig.json'));
    outcome(() => listedFirst.transform(path.join(dirB, 'listed.ts')));
    const second = outcome(() => listedFirst.transform(path.join(dirB, 'app.ts')));
    expect(second).toContain('new Ambient()');
    expect(first).toBe(second);
  });
});
