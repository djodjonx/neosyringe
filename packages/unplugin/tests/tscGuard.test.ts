import { describe, expect, it, vi } from 'vitest';

vi.mock('@djodjonx/neosyringe-core/context', () => import('../../core/src/TSContext'));

import { SUPPORTED_TYPESCRIPT, unsupportedTypeScriptMessage } from '@djodjonx/neosyringe-core/context';
import { typescriptGuard } from '../src/tscGuard';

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

  // Contract name: names neosyringe-check build on 7.1.2 (renamed from `stops 7.1.2 and 7.1.0-beta`)
  it('names neosyringe-check build on 7.1.2', () => {
    for (const version of ['7.1.2', '7.1.3', '7.1.0-beta']) {
      expect(typescriptGuard(version), version).toEqual({
        exitCode: 1,
        stderr: `NEO_TYPESCRIPT_UNSUPPORTED: typescript ${version} runs through the NeoSyringe bundler plugin or \`neosyringe-check build\` only: use @djodjonx/neosyringe-plugin with Vite, Rollup, webpack or esbuild, or run \`neosyringe-check build\` in a project that builds with tsc only.`,
      });
    }
  });
});
