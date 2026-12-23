import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { assertDistFresh } from '../e2e/helpers/execute-fixture';
import { REPO, type Compiler, type Sandbox } from '../e2e/helpers/plugin-sandbox';

/**
 * What the suites of the TypeScript of each runtime (Bun here, Deno and Node in `tests/direct`) share: the TypeScript of a
 * sandbox of `plugin-sandbox`, and a copy of the built CLI in it. The shebang of the CLI starts Node, so each runtime is given
 * the `dist/index.mjs` of the copy.
 */

/** `5.9` is the TypeScript of the workspace, `7.1` the 7.1.2 package of core, `6.0` the folder of `NEOSYRINGE_TYPESCRIPT_6`. */
export type Line = '5.9' | '6.0' | '7.1';

const VERSIONS: Readonly<Record<Line, RegExp>> = { '5.9': /^5\.9\.\d+$/, '6.0': /^6\.0\.\d+$/, '7.1': /^7\.1\.2$/ };

function versionIn(folder: string): string {
  return (JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8')) as { version: string }).version;
}

/** The folder of the TypeScript 6.0 package, which is in no lockfile entry. A missing or another one throws: the suite fails. */
export function typescript6(env: Readonly<Record<string, string | undefined>> = process.env): string {
  const folder = env.NEOSYRINGE_TYPESCRIPT_6;
  if (folder === undefined || folder === '') throw new Error('NEOSYRINGE_TYPESCRIPT_6 is not set: give the folder of a typescript 6.0 package.');
  if (!existsSync(path.join(folder, 'package.json'))) throw new Error(`NEOSYRINGE_TYPESCRIPT_6: no package is at ${folder}.`);
  const version = versionIn(folder);
  if (!VERSIONS['6.0'].test(version)) throw new Error(`NEOSYRINGE_TYPESCRIPT_6 is TypeScript ${version}, 6.0.x is needed: ${folder}.`);
  return folder;
}

/** The sandbox a line starts from. */
export const compilerFor = (line: Line): Compiler => (line === '7.1' ? 'native' : 'classic');

/** Gives the sandbox the TypeScript of the line, and checks the version it then holds. */
export function installTypeScript(sandbox: Sandbox, line: Line): void {
  const installed = path.join(sandbox.root, 'node_modules/typescript');
  if (line === '6.0') {
    const folder = realpathSync(typescript6());
    rmSync(installed, { recursive: true, force: true });
    symlinkSync(folder, installed, 'dir');
  }
  const version = versionIn(installed);
  if (!VERSIONS[line].test(version)) throw new Error(`the sandbox of TypeScript ${line} holds typescript ${version}.`);
}

/** Copies the built CLI in the `node_modules` of the sandbox and answers its entry file. */
export function cliIn(sandbox: Sandbox): string {
  const source = path.join(REPO, 'packages/cli');
  assertDistFresh(path.join(source, 'dist/index.mjs'), path.join(source, 'src'));
  const target = path.join(sandbox.root, 'node_modules/@djodjonx/neosyringe-cli');
  mkdirSync(target, { recursive: true });
  cpSync(path.join(source, 'package.json'), path.join(target, 'package.json'));
  cpSync(path.join(source, 'dist'), path.join(target, 'dist'), { recursive: true });
  return path.join(target, 'dist/index.mjs');
}
