import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { createClassicBinding } from '../src/bindings/typescript-classic';
import { resolveProjectConfig } from '../src/resolveProjectConfig';

// Acceptance line -> test (`describe::test`):
// A2 resolveProject messages::no tsconfig, with the default hint and with a hint
// A2 resolveProject messages::a tsconfig with a syntax error names the file
// A2 resolveProject messages::references and an empty file keep today's values
// A2 resolveProject messages::fallback gives the probe options when no tsconfig is found
// A2 resolveProject messages::fallback does not hide a tsconfig that exists
//
// The expected texts were copied from a run of `resolveProjectConfig` on the base (ea8b09a4), not rebuilt here.

// The base has no `resolveProject`: this loose type stands in until the commit of the change, which gives the real one.
interface Resolved {
  configPath: string;
  root: string;
  options: unknown;
  fileNames: string[];
  parseErrors: { code: number; text: string }[];
  references: string[];
}
const binding = createClassicBinding(ts) as unknown as {
  resolveProject(input: { cwd: string; project?: string; hint?: string; fallback?: boolean }): Resolved;
};
const scratch: string[] = [];

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A real directory holding `files` (relative path -> text). Removed after the test. */
function directoryWith(files: Record<string, string>): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'compiler-binding-')));
  scratch.push(directory);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

function thrownBy(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'nothing was thrown';
}

describe('resolveProject messages', () => {
  it('no tsconfig, with the default hint and with a hint', () => {
    const cwd = directoryWith({ 'src/a.ts': 'export const a = 1;\n' });
    expect(thrownBy(() => binding.resolveProject({ cwd }))).toBe(
      `[NeoSyringe] Could not find tsconfig.json in ${cwd}. Pass project to select a tsconfig.`,
    );
    expect(thrownBy(() => binding.resolveProject({ cwd, hint: 'Use --project <path>.' }))).toBe(
      `[NeoSyringe] Could not find tsconfig.json in ${cwd}. Use --project <path>.`,
    );
  });

  it('a tsconfig with a syntax error names the file', () => {
    const cwd = directoryWith({ 'tsconfig.json': '{ "compilerOptions": ' });
    expect(thrownBy(() => binding.resolveProject({ cwd }))).toBe(
      `[NeoSyringe] Could not read ${path.join(cwd, 'tsconfig.json')}: Expression expected.`,
    );
  });

  it('references and an empty file keep today\'s values', () => {
    const withReferences = directoryWith({
      'tsconfig.json': '{ "files": [], "references": [{ "path": "./a" }] }',
      'a/tsconfig.json': '{"include":["x.ts"]}',
    });
    expect(binding.resolveProject({ cwd: withReferences })).toEqual({
      configPath: path.join(withReferences, 'tsconfig.json'),
      root: withReferences,
      options: {},
      fileNames: [],
      parseErrors: [],
      references: [path.join(withReferences, 'a', 'tsconfig.json')],
    });
    const empty = directoryWith({ 'tsconfig.json': '' });
    expect(binding.resolveProject({ cwd: empty })).toEqual({
      configPath: path.join(empty, 'tsconfig.json'),
      root: empty,
      options: {},
      fileNames: [],
      parseErrors: [
        {
          code: 18003,
          text: 'No inputs were found in config file \'tsconfig.json\'. Specified \'include\' paths were \'["**/*"]\' and \'exclude\' paths were \'[]\'.',
        },
      ],
      references: [],
    });
  });

  it('fallback gives the probe options when no tsconfig is found', () => {
    const cwd = directoryWith({ 'src/a.ts': 'export const a = 1;\n' });
    expect(binding.resolveProject({ cwd, fallback: true })).toEqual({
      configPath: '',
      root: cwd,
      options: { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2020 },
      fileNames: [],
      parseErrors: [],
      references: [],
    });
  });

  it('fallback does not hide a tsconfig that exists', () => {
    const cwd = directoryWith({ 'tsconfig.json': '{ "compilerOptions": ' });
    expect(thrownBy(() => binding.resolveProject({ cwd, fallback: true }))).toBe(
      `[NeoSyringe] Could not read ${path.join(cwd, 'tsconfig.json')}: Expression expected.`,
    );
    // The exported resolver is a thin call: same text.
    expect(thrownBy(() => resolveProjectConfig(cwd))).toBe(thrownBy(() => binding.resolveProject({ cwd })));
  });
});
