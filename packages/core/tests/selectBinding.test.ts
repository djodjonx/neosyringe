import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as context from '../src/TSContext';

// The base has no `selectBinding`: these loose types stand in until the commit of the change, which gives the real ones.
interface Binding {
  id: string;
  version: string;
  parseFile(fileName: string, text: string): { syntax: { kindOf(node: unknown): string }; root: unknown };
}
type Picked = { unsupported: string } | { binding: Binding; unknown?: true };
const selectBinding = (context as unknown as { selectBinding: (installed?: { version: string; module?: typeof ts }) => Picked }).selectBinding;

// Acceptance line -> test (`describe::test`):
// A4 selectBinding by version::7.1.2, 5.8.0, 5.9.2 and 6.1.0 are unsupported with the exact message and no binding
// A4 selectBinding by version::5.9.3 and 6.0.3 give the classic binding
// A4 selectBinding by version::a pre-release gives the binding and unknown
// A4 selectBinding by version::no argument reads the installed compiler
// A4 selectBinding by version::the binding reads with the module it was given

const RANGE = '~5.9.3 || ~6.0.3';
const message = (version: string): string =>
  `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${RANGE}; found ${version}. Install a supported version: npm install -D "typescript@${RANGE}".`;

describe('selectBinding by version', () => {
  it.each(['7.1.2', '5.8.0', '5.9.2', '6.1.0'])('%s is unsupported with the exact message and no binding', (version) => {
    expect(selectBinding({ version })).toEqual({ unsupported: message(version) });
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
});
