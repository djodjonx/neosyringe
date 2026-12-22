import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { NativeCompiler } from '../src/bindings/typescript-native';
import { selectBinding } from '../src/TSContext';

/** The 7.1 modules from the `typescript-native` alias: the root `typescript` of this package is 5.9. */
async function nativeCompiler(): Promise<NativeCompiler> {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  return { sync, ast, is, fs };
}

// Acceptance line -> test (`describe::test`):
// A2 selectBinding by version::each version bound picks its binding
// A2 selectBinding by version::7.1.2-beta is native and unknown
// A3 selectBinding by version::the loader runs on 7.1.2 only
// A4 selectBinding by version::5.9.3 and 6.0.3 give the classic binding
// A4 selectBinding by version::a pre-release gives the binding and unknown
// A4 selectBinding by version::no argument reads the installed compiler
// A4 selectBinding by version::the binding reads with the module it was given

const RANGE = '~5.9.3 || ~6.0.3 || ~7.1.2';
const message = (version: string): string =>
  `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${RANGE}; found ${version}. Install a supported version: npm install -D "typescript@${RANGE}".`;

describe('selectBinding by version', () => {
  it.each(['7.1.1', '7.0.9', '7.2.0', '5.9.2', '6.0.2', '5.8.0', '6.1.0'])('%s is unsupported with the exact message and no binding', (version) => {
    expect(selectBinding({ version })).toEqual({ unsupported: message(version) });
  });

  it('version table', () => {
    for (const version of ['7.2.0-dev.20261217.1', '7.0.0-dev.1', '8.0.0-beta', '7.1.0-beta', '7.1.1-rc']) {
      expect(selectBinding({ version }), version).toEqual({ unsupported: message(version) });
    }
    for (const [version, id] of [
      ['7.1.2-beta', 'typescript-native'],
      ['7.1.3-dev.1', 'typescript-native'],
      ['6.1.0-beta', 'typescript-classic'],
      ['6.0.3-beta.1', 'typescript-classic'],
    ] as const) {
      const picked = selectBinding({ version });
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      expect(picked.unknown, version).toBe(true);
      expect(picked.binding.id, version).toBe(id);
    }
  });

  it.each(['5.9.3', '6.0.3'])('%s gives the classic binding', (version) => {
    const picked = selectBinding({ version });
    expect(picked).not.toHaveProperty('unsupported');
    expect(picked).not.toHaveProperty('unknown');
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.binding.id).toBe('typescript-classic');
    expect(picked.binding.version).toBe(version);
  });

  it('a pre-release gives the binding and unknown', () => {
    const picked = selectBinding({ version: '6.0.3-beta.1' });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.unknown).toBe(true);
    expect(picked.binding.version).toBe('6.0.3-beta.1');
  });

  it('no argument reads the installed compiler', () => {
    const picked = selectBinding();
    expect(picked).not.toHaveProperty('unsupported');
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.binding.version).toBe(ts.version);
    // The version only is enough: the compiler is loaded at the first read.
    const only = selectBinding({ version: ts.version });
    if ('unsupported' in only) throw new Error(only.unsupported);
    const parsed = only.binding.parseFile('a.ts', 'export const a = 1;\n');
    expect(parsed.syntax.kindOf(parsed.root)).toBe('SourceFile');
  });

  it('the binding reads with the module it was given', () => {
    const created: string[] = [];
    const module: typeof ts = { ...ts, createSourceFile: (name, ...rest) => (created.push(name), ts.createSourceFile(name, ...rest)) };
    const picked = selectBinding({ version: ts.version, module });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    picked.binding.parseFile('given.ts', 'export const a = 1;\n');
    expect(created).toEqual(['given.ts']);
  });

  it('each version bound picks its binding', async () => {
    const compiler = await nativeCompiler();
    const native = (): NativeCompiler => compiler;
    for (const version of ['7.1.2', '7.1.3']) {
      const picked = selectBinding({ version, native });
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      expect(picked.unknown, `${version} is not a pre-release`).toBeUndefined();
      expect(picked.binding.id, version).toBe('typescript-native');
      expect(picked.binding.version, version).toBe(version);
    }
    for (const version of ['5.9.3', '6.0.3']) {
      const picked = selectBinding({ version, native });
      if ('unsupported' in picked) throw new Error(picked.unsupported);
      expect(picked.binding.id, version).toBe('typescript-classic');
    }
  });

  it('7.1.2-beta is native and unknown', async () => {
    const compiler = await nativeCompiler();
    const picked = selectBinding({ version: '7.1.2-beta', native: () => compiler });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    expect(picked.unknown).toBe(true);
    expect(picked.binding.id).toBe('typescript-native');
    expect(picked.binding.version).toBe('7.1.2-beta');
  });

  it('the loader runs on 7.1.2 only', async () => {
    const compiler = await nativeCompiler();
    let loads = 0;
    const native = (): NativeCompiler => {
      loads += 1;
      return compiler;
    };
    const classic = selectBinding({ version: '6.0.3', module: ts, native });
    if ('unsupported' in classic) throw new Error(classic.unsupported);
    classic.binding.parseFile('a.ts', 'export const a = 1;\n');
    expect(loads, 'a 6.0.3 read never loads the 7.1 modules').toBe(0);

    const picked = selectBinding({ version: '7.1.2', native });
    if ('unsupported' in picked) throw new Error(picked.unsupported);
    try {
      expect(loads, 'choosing 7.1.2 loads nothing yet').toBe(0);
      const parsed = picked.binding.parseFile('a.ts', 'export const a = 1;\n');
      expect(parsed.syntax.kindOf(parsed.root)).toBe('SourceFile');
      expect(loads, 'the first read loads the 7.1 modules once').toBe(1);
      picked.binding.parseFile('b.ts', 'export const b = 2;\n');
      expect(loads, 'a second read does not load them again').toBe(1);
    } finally {
      picked.binding.close?.();
    }
  });
});
