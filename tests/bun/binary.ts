import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** The Bun binary of the suite. A missing or wrong Bun throws: the suite fails, it never skips. */
export interface Bun {
  readonly path: string;
  readonly version: string;
}

/** `NEOSYRINGE_BUN`, else the `bun` of the `PATH`. */
function binaryIn(env: Readonly<Record<string, string | undefined>>): string {
  const named = env.NEOSYRINGE_BUN;
  if (named !== undefined && named !== '') {
    if (!existsSync(named)) throw new Error(`Bun not found: NEOSYRINGE_BUN is ${named}, no file is there.`);
    return named;
  }
  const file = process.platform === 'win32' ? 'bun.exe' : 'bun';
  const found = (env.PATH ?? '').split(path.delimiter).filter(Boolean).map((directory) => path.join(directory, file)).find((candidate) => existsSync(candidate));
  if (found === undefined) throw new Error('Bun not found: set NEOSYRINGE_BUN or put bun in the PATH.');
  return found;
}

export function findBun(env: Readonly<Record<string, string | undefined>> = process.env): Bun {
  const binary = binaryIn(env);
  const asked = spawnSync(binary, ['--version'], { encoding: 'utf8', timeout: 60_000 });
  if (asked.status !== 0) throw new Error(`Bun not found: \`${binary} --version\` failed. ${asked.error?.message ?? asked.stderr}`);
  const version = asked.stdout.trim();
  const expected = env.NEOSYRINGE_EXPECT_BUN;
  if (expected !== undefined && expected !== '' && expected !== version) {
    throw new Error(`NEOSYRINGE_EXPECT_BUN is ${expected}, ${binary} is Bun ${version}.`);
  }
  return { path: binary, version };
}
