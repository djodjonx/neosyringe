import type { ChildProcess } from 'node:child_process';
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

/** The module of the compiler port under test. */
export function loadPort(): Promise<Record<string, unknown>> {
  return loadModule('compiler');
}

/** The error a closed view throws, from the port under test. */
export async function loadClosedError(): Promise<new (...args: never[]) => Error> {
  const port = await loadPort();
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
  /** SIGKILLs the compiler child process and resolves once it has exited. After it, `close()` swallows the pipe errors of the dead process. */
  readonly killProcess: () => Promise<void>;
}

/** The failures of a dead child process: a write to its closed pipe, or a read of its closed output. Nothing else is swallowed. */
function isDeadProcess(error: unknown): boolean {
  const code = error instanceof Error ? Reflect.get(error, 'code') : undefined;
  return code === 'EPIPE' || code === 'EBADF' || (error instanceof Error && /Unexpected EOF while reading from child process/.test(error.message));
}

export async function openNative(): Promise<OpenNative> {
  const createNative = (await loadModule('bindings/typescript-native'))['createNativeBinding'] as typeof NativeFactory;
  const sync = await import('typescript-native/sync');
  const ast = await import('typescript-native/ast');
  const is = await import('typescript-native/ast/is');
  const fs = await import('typescript-native/fs');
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
  let killed = false;
  // The child is private to the compiler package: the one way to it is the channel its client holds.
  const childOf = (): ChildProcess => Reflect.get(Reflect.get(Reflect.get(api, 'client') as object, 'channel') as object, 'child') as ChildProcess;
  const killProcess = async (): Promise<void> => {
    const child = childOf();
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
    killed = true;
    child.kill('SIGKILL');
    await exited;
  };
  /** After a kill, the calls that talk to the dead process throw; the release goes on to the next step. */
  const release = (step: () => void): void => {
    try {
      step();
    } catch (error) {
      if (!killed || !isDeadProcess(error)) throw error;
    }
  };
  try {
    const project = snapshot.getProjects()[0];
    if (project === undefined) throw new Error('the native fixture project did not open');
    const view = createNative({ sync, ast, is, fs }).viewOf(project.program as unknown as NativeProgram);
    return {
      view,
      disposeSnapshot,
      killProcess,
      close: () => {
        if (closed) return;
        closed = true;
        view.close();
        release(disposeSnapshot);
        release(() => api.close());
      },
    };
  } catch (error) {
    disposeSnapshot();
    api.close();
    throw error;
  }
}
