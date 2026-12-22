import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findBun } from './binary';

const made: string[] = [];

afterEach(() => {
  for (const directory of made.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function folder(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'bun-binary-'));
  made.push(directory);
  return directory;
}

/** A script that answers `--version` with `version`, as Bun does. */
function fakeBun(version: string): string {
  const file = path.join(folder(), 'bun');
  writeFileSync(file, `#!/bin/sh\necho ${version}\n`);
  chmodSync(file, 0o755);
  return file;
}

describe('the Bun binary of the suite', () => {
  it('NEOSYRINGE_BUN on a missing file throws naming Bun', () => {
    const missing = path.join(folder(), 'no-bun');

    expect(() => findBun({ NEOSYRINGE_BUN: missing, PATH: path.dirname(fakeBun('1.5.0')) })).toThrow(`Bun not found: NEOSYRINGE_BUN is ${missing}`);
  });

  it('no NEOSYRINGE_BUN and no bun in PATH throws', () => {
    expect(() => findBun({ PATH: folder() })).toThrow('Bun not found: set NEOSYRINGE_BUN or put bun in the PATH');
  });

  it('another version than NEOSYRINGE_EXPECT_BUN throws with both', () => {
    const bun = fakeBun('1.2.22');

    expect(() => findBun({ NEOSYRINGE_BUN: bun, NEOSYRINGE_EXPECT_BUN: '1.5.0' })).toThrow(`NEOSYRINGE_EXPECT_BUN is 1.5.0, ${bun} is Bun 1.2.22`);
  });
});
