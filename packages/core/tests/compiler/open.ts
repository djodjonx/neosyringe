import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { expect } from 'vitest';
import type { ProgramView } from '../../src/compiler';
import type { createClassicBinding as ClassicFactory } from '../../src/bindings/typescript-classic';
import type { createNativeBinding as NativeFactory, NativeProgram } from '../../src/bindings/typescript-native';

const SRC = path.join(import.meta.dirname, '..', '..', 'src');

/** The module at `relative` under `packages/core/src`. The suite names a missing one before it fails on an import. */
async function loadModule(relative: string): Promise<Record<string, unknown>> {
  const file = path.join(SRC, relative, 'index.ts');
  expect(existsSync(file), `packages/core/src/${relative}/index.ts exists`).toBe(true);
  return (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
}

/** The error a closed view throws, from the port under test. */
export async function loadClosedError(): Promise<new (...args: never[]) => Error> {
  const port = await loadModule('compiler');
  return port['CompilerViewClosedError'] as new (...args: never[]) => Error;
}

/** The directory of the fixture project, with `/` on every platform: the native compiler wants it absolute. */
export const FIXTURE_ROOT = realpathSync(path.join(import.meta.dirname, 'fixture')).split(path.sep).join('/');

export interface OpenView {
  readonly view: ProgramView;
  /** Releases what the opener holds: the view, the snapshot, the compiler process. A second call does nothing. */
  close(): void;
}

export async function openClassic(): Promise<OpenView> {
  const createClassic = (await loadModule('bindings/typescript-classic'))['createClassicBinding'] as typeof ClassicFactory;
  const config = ts.getParsedCommandLineOfConfigFile(`${FIXTURE_ROOT}/tsconfig.json`, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  if (config === undefined) throw new Error('the fixture tsconfig did not parse');
  const program = ts.createProgram({ rootNames: config.fileNames, options: config.options });
  const view = createClassic(ts).viewOf(program);
  return { view, close: () => view.close() };
}

export interface OpenNative extends OpenView {
  /** The native program, to dispose its snapshot behind the view's back. */
  readonly disposeSnapshot: () => void;
}

export async function openNative(): Promise<OpenNative> {
  const createNative = (await loadModule('bindings/typescript-native'))['createNativeBinding'] as typeof NativeFactory;
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const api = new sync.API({ cwd: FIXTURE_ROOT });
  const config = `${FIXTURE_ROOT}/tsconfig.json`;
  let snapshotOpen = true;
  const snapshot = api.createSnapshot({ openProjects: [config] });
  const disposeSnapshot = (): void => {
    if (!snapshotOpen) return;
    snapshotOpen = false;
    snapshot.dispose();
  };
  let closed = false;
  try {
    const project = snapshot.getProjects()[0];
    if (project === undefined) throw new Error('the native fixture project did not open');
    const view = createNative({ sync, ast, is }).viewOf(project.program as unknown as NativeProgram);
    return {
      view,
      disposeSnapshot,
      close: () => {
        if (closed) return;
        closed = true;
        view.close();
        disposeSnapshot();
        api.close();
      },
    };
  } catch (error) {
    disposeSnapshot();
    api.close();
    throw error;
  }
}
