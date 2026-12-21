import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { capture } from './helpers/hostOutput';

// Acceptance line -> test:
// A8 `neosyringe-check build` refuses on the workspace TypeScript (5.9 or 6.0): exit 1, NEO_TYPESCRIPT_UNSUPPORTED naming ts-patch, no file written
//
// The CLI of the workspace resolves the workspace `typescript`, which is 5.9.3 or 6.0.3: never the 7.1 line `build` runs on.

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A project with one file and an `outDir`; nothing in it needs the NeoSyringe packages. */
function project(): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'build-classic-')));
  directories.push(directory);
  write(path.join(directory, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, rootDir: 'src', outDir: 'dist', types: [] },
    include: ['src'],
  }));
  write(path.join(directory, 'src/app.ts'), 'export const value: number = 1;\n');
  return directory;
}

it('build refuses on the workspace TypeScript', async () => {
  const installed = (createRequire(import.meta.url)('typescript/package.json') as { version: string }).version;
  expect(installed, 'the workspace compiler is not the 7.1 line').toMatch(/^(5\.9|6\.0)\./);
  const directory = project();

  const refused = await capture(directory, ['build']);

  expect(refused.exitCode, 'exit code').toBe(1);
  expect(refused.stderr, 'the code').toContain('NEO_TYPESCRIPT_UNSUPPORTED');
  // `capture` writes every version as <semver>, as the stored outputs do.
  expect(refused.stderr, 'the version found').toContain('found typescript <semver>');
  expect(refused.stderr, 'the path that stays: ts-patch').toContain('ts-patch');
  expect(refused.stdout, 'stdout').not.toContain('✅');
  expect(existsSync(path.join(directory, 'dist')), 'no outDir').toBe(false);
  expect(readdirSync(directory).sort(), 'nothing was written beside the sources').toEqual(['src', 'tsconfig.json']);
});
