import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectWithoutTsconfig } from '../src/compilerBinding';

const scratch: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-tsconfig-reads-')));
  scratch.push(dir);
  return dir;
}

describe('the lone file probe', () => {
  it('a tsconfig is not read', () => {
    // A tsconfig the session reads later, one below its directory, and one the compiler cannot parse.
    const found = tempDir();
    writeFileSync(path.join(found, 'tsconfig.json'), '{ "include": ["src"] }');
    const below = path.join(found, 'src', 'deep');
    mkdirSync(below, { recursive: true });
    writeFileSync(path.join(found, 'src', 'file.ts'), 'export {};\n');
    const broken = tempDir();
    writeFileSync(path.join(broken, 'tsconfig.json'), '{ not json');
    const read = vi.spyOn(ts.sys, 'readFile');
    const listed = vi.spyOn(ts.sys, 'readDirectory');

    for (const cwd of [found, below, broken]) expect(projectWithoutTsconfig(cwd), cwd).toBeUndefined();
    expect(read.mock.calls).toEqual([]);
    expect(listed.mock.calls).toEqual([]);

    // With none, the options a lone file is read with.
    expect(projectWithoutTsconfig(tempDir())).toMatchObject({ configPath: '', fileNames: [], parseErrors: [] });
  });
});
