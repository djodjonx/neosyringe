import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { devFolders, type DevFolder, type DevFolders } from './helpers/dev-folder';

const dirs: string[] = [];
let before = '';
let folders: DevFolders;

beforeEach(() => {
  before = process.cwd();
  folders = devFolders();
});

afterEach(() => {
  // Back first: a failed test may leave the process inside a folder about to go.
  process.chdir(before);
  folders.cleanup();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 't06-folder-')));
  dirs.push(dir);
  return dir;
}

/** The working folder, or a mark when it was removed under the process. */
function workingFolder(): string {
  try {
    return process.cwd();
  } catch {
    return 'a removed folder';
  }
}

/** A test body shaped like the dev server tests: it enters its folder and leaves it when `work` settles. */
async function body(folder: DevFolder, work: Promise<void>): Promise<void> {
  folder.enter();
  try {
    await work;
  } finally {
    folder.leave();
  }
}

describe('T06 dev folder', () => {
  it('T06-DF1 cleanup after a body that never settles returns to the folder from before', () => {
    const first = project();
    const second = project();
    void body(folders.open(first), new Promise<void>(() => {}));
    void body(folders.open(second), new Promise<void>(() => {}));
    expect(workingFolder()).toBe(second);

    folders.cleanup();
    expect(workingFolder()).toBe(before);
    expect([existsSync(first), existsSync(second)]).toEqual([false, false]);
  });

  it('T06-DF2 a late settle of a timed out body does not move the working folder', async () => {
    let settle: () => void = () => {};
    const work = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const late = folders.open(project());
    const timedOut = body(late, work);

    // The test timed out. The next one starts from the folder from before and enters its own.
    folders.cleanup();
    process.chdir(before);
    const next = project();
    folders.open(next).enter();

    settle();
    await timedOut;
    expect(workingFolder()).toBe(next);
    late.enter();
    expect(workingFolder()).toBe(next);
  });
});
