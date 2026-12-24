import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import { SUPPORTED_TYPESCRIPT, unsupportedTypeScriptMessage } from '@djodjonx/neosyringe-core/context';
import { typescriptGuard } from '../src/tscGuard';

/** The guard with the folder of the compiler it reads. */
const guard: (version: string, typescriptDir?: string) => ReturnType<typeof typescriptGuard> = typescriptGuard;

/** What ts-patch 3 and 4 write at the top of a file they patched. */
const PATCHED = '/// tsp-module:\n';
const UNPATCHED = '/*! Copyright (c) Microsoft Corporation. */\n';

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A `typescript` folder that holds the given `lib` files; none of them when `files` is empty. */
function typescriptDir(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'tsc-guard-'));
  scratch.push(dir);
  if (Object.keys(files).length > 0) mkdirSync(path.join(dir, 'lib'));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, 'lib', name), text);
  return dir;
}

const patchedDir = (): string => typescriptDir({ '_tsc.js': PATCHED, 'typescript.js': PATCHED });
const unpatchedDir = (): string => typescriptDir({ '_tsc.js': UNPATCHED, 'typescript.js': UNPATCHED });
const warningOf = (version: string): string =>
  `[neosyringe-tsc-guard] typescript ${version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`;

describe('typescriptGuard', () => {
  it('stops TypeScript 7.0 with the NEO_TYPESCRIPT_UNSUPPORTED message', () => {
    const result = typescriptGuard('7.0.2');
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(unsupportedTypeScriptMessage('7.0.2'));
    expect(result.stderr).toContain('NEO_TYPESCRIPT_UNSUPPORTED');
  });

  it('lets the supported lines through, with no output', () => {
    expect(typescriptGuard('5.9.3')).toEqual({ exitCode: 0, stderr: '' });
    expect(typescriptGuard('6.0.3')).toEqual({ exitCode: 0, stderr: '' });
  });

  it('stops a version just outside each edge of the range', () => {
    expect(typescriptGuard('5.9.2').exitCode).toBe(1);
    expect(typescriptGuard('6.1.0').exitCode).toBe(1);
  });

  it('refuses 7.1.0-beta', () => {
    expect(typescriptGuard('7.1.0-beta')).toEqual({ exitCode: 1, stderr: unsupportedTypeScriptMessage('7.1.0-beta') });
  });

  it('warns on a pre-release and a version it cannot read, and continues', () => {
    for (const version of ['6.1.0-beta', '']) {
      expect(typescriptGuard(version), version).toEqual({
        exitCode: 0,
        stderr: `[neosyringe-tsc-guard] typescript ${version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`,
      });
    }
  });

  // Contract name: names neosyringe-check build on 7.1.2
  it('names neosyringe-check build on 7.1.2', () => {
    for (const version of ['7.1.2', '7.1.3']) {
      expect(typescriptGuard(version), version).toEqual({
        exitCode: 1,
        stderr: `NEO_TYPESCRIPT_UNSUPPORTED: typescript ${version} runs through the NeoSyringe bundler plugin or \`neosyringe-check build\` only: use @djodjonx/neosyringe-plugin with Vite, Rollup, webpack or esbuild, or run \`neosyringe-check build\` in a project that builds with tsc only.`,
      });
    }
  });

  it('stops an unpatched compiler', () => {
    for (const [version, major] of [['5.9.3', 3], ['6.0.3', 4]] as const) {
      expect(guard(version, patchedDir()), `${version} patched`).toEqual({ exitCode: 0, stderr: '' });
      for (const dir of [unpatchedDir(), typescriptDir({})]) {
        const result = guard(version, dir);
        expect(result.exitCode, `${version} unpatched`).toBe(1);
        expect(result.stderr).toContain(`typescript ${version} `);
        expect(result.stderr).toContain(`npm install -D ts-patch@${major} && npx ts-patch install`);
      }
    }

    // A pre-release and a version that cannot be read: today's warning, then the refusal.
    for (const version of ['6.1.0-beta', '']) {
      expect(guard(version, patchedDir()), `'${version}' patched`).toEqual({ exitCode: 0, stderr: warningOf(version) });
      const result = guard(version, unpatchedDir());
      expect(result.exitCode, `'${version}' unpatched`).toBe(1);
      expect(result.stderr.startsWith(`${warningOf(version)}\n`), result.stderr).toBe(true);
      expect(result.stderr).toContain('npm install -D ts-patch@4 && npx ts-patch install');
    }

    // A version outside the range is refused as before: the compiler files are not read.
    for (const version of ['7.1.2', '5.9.2', '6.1.0']) {
      for (const dir of [unpatchedDir(), typescriptDir({})]) {
        expect(guard(version, dir), version).toEqual(typescriptGuard(version));
      }
    }
  });

  it('stops a half patched compiler', () => {
    const halves: Record<string, string>[] = [
      { '_tsc.js': PATCHED, 'typescript.js': UNPATCHED },
      { '_tsc.js': UNPATCHED, 'typescript.js': PATCHED },
      { '_tsc.js': PATCHED },
      { 'typescript.js': PATCHED },
    ];
    for (const files of halves) {
      expect(guard('6.0.3', typescriptDir(files)).exitCode, JSON.stringify(files)).toBe(1);
    }
  });
});
