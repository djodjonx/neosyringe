import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyseProject as analyseOnBase } from '../src/analysis';

// The base has no hook: these loose types stand in until the commit of the change, which gives the real signature.
interface ProgramView {
  close(): void;
}
const analyseProject = analyseOnBase as unknown as (
  tsconfigPath: string,
  workspaceRoot: string,
  hooks?: { viewOpened(view: ProgramView): void },
) => ReturnType<typeof analyseOnBase>;

// Acceptance line -> test (`describe::test`):
// A6 analyseProject closes view once::the view is closed once when the analysis succeeds
// A6 analyseProject closes view once::the view is closed once when the hook throws, and the failure is the result
// A6 analyseProject closes view once::a project with no input opens no view

const scratch: string[] = [];

afterEach(() => {
  for (const directory of scratch.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function projectWith(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'vscode-view-closed-')));
  scratch.push(root);
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], noEmit: true, lib: ['ES2022'] },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, 'src', name), text);
  return root;
}

/** Counts the real `close` of each view the hook sees. `failure` is thrown after the wrap. */
function counting(failure?: Error): { hooks: { viewOpened(view: ProgramView): void }; opened: number; closed: () => number } {
  const probe = { opened: 0, closed: 0 };
  return {
    get opened() {
      return probe.opened;
    },
    closed: () => probe.closed,
    hooks: {
      viewOpened(view) {
        probe.opened += 1;
        const close = view.close.bind(view);
        view.close = () => {
          probe.closed += 1;
          close();
        };
        if (failure) throw failure;
      },
    },
  };
}

describe('analyseProject closes view once', () => {
  it('the view is closed once when the analysis succeeds', () => {
    const root = projectWith({ 'a.ts': 'export const a = 1;\n' });
    const probe = counting();
    const result = analyseProject(path.join(root, 'tsconfig.json'), root, probe.hooks);
    expect(result).toMatchObject({ graphs: [] });
    expect(probe.opened).toBe(1);
    expect(probe.closed()).toBe(1);
  });

  it('the view is closed once when the hook throws, and the failure is the result', () => {
    const root = projectWith({ 'a.ts': 'export const a = 1;\n' });
    const probe = counting(new Error('hook failed'));
    const result = analyseProject(path.join(root, 'tsconfig.json'), root, probe.hooks);
    expect(result).toMatchObject({ error: 'hook failed' });
    expect(probe.closed()).toBe(1);
  });

  it('a project with no input opens no view', () => {
    const root = projectWith({});
    const probe = counting();
    expect(analyseProject(path.join(root, 'tsconfig.json'), root, probe.hooks)).toMatchObject({ fileNames: [], graphs: [] });
    expect(probe.opened).toBe(0);
  });
});
