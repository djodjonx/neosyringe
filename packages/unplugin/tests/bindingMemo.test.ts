import { describe, expect, it, vi } from 'vitest';
import * as compilerBinding from '../src/compilerBinding';
import { neoSyringePlugin } from '../src/index';

// Acceptance line -> test (`describe::test`):
// A4 plugin binding memo::buildStart, the transform and the session read one selection, the verdict included
// A4 plugin binding memo::a version that changes is selected again
// A4 plugin binding memo::buildStart warns for the pre-release the selection carries

const typescriptVersion = vi.hoisted(() => ({ current: '5.9.3' }));

vi.mock('typescript', async () => {
  const actual = await vi.importActual<typeof import('typescript')>('typescript');
  return {
    ...actual,
    get version() {
      return typescriptVersion.current;
    },
  };
});

// The base has no `selectedBinding`: this loose type stands in until the commit of the change, which gives the real one.
interface Selection {
  binding: { version: string };
  unknown?: true;
}
const selectedBinding = (compilerBinding as unknown as { selectedBinding: () => Selection | { unsupported: string } }).selectedBinding;

const MESSAGE = (version: string): string =>
  `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3; found ${version}. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3".`;

function buildStart(warn: (message: string) => void): void {
  const hook: unknown = Reflect.get(neoSyringePlugin.vite(), 'buildStart');
  if (typeof hook !== 'function') throw new Error('buildStart is missing');
  Reflect.apply(hook, { warn }, []);
}

describe('plugin binding memo', () => {
  it('buildStart, the transform and the session read one selection, the verdict included', () => {
    typescriptVersion.current = '6.1.0-beta';
    const first = selectedBinding();
    expect(selectedBinding()).toBe(first);
    expect(first).toMatchObject({ unknown: true });
    // The binding the transform and the session read is the one of that selection.
    expect(compilerBinding.bindingOf()).toBe((first as Selection).binding);
  });

  it('a version that changes is selected again', () => {
    typescriptVersion.current = '5.9.3';
    expect(compilerBinding.bindingOf().version).toBe('5.9.3');
    typescriptVersion.current = '7.0.2';
    expect(() => compilerBinding.bindingOf()).toThrow(MESSAGE('7.0.2'));
  });

  it('buildStart warns for the pre-release the selection carries', () => {
    typescriptVersion.current = '6.1.0-beta';
    const warnings: string[] = [];
    buildStart((message) => warnings.push(message));
    expect(warnings).toEqual([
      '[neosyringe-plugin] typescript 6.1.0-beta is a pre-release: NeoSyringe cannot compare it with the supported range ~5.9.3 || ~6.0.3.',
    ]);
    expect(selectedBinding()).toMatchObject({ unknown: true });
  });
});
