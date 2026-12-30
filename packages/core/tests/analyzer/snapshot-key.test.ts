import { createRequire } from 'node:module';
import * as ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Analyzer, snapshotFor } from '../../src/analyzer/index';
import { createClassicBinding } from '../../src/bindings/typescript-classic';
import { createNativeBinding, type NativeBinding } from '../../src/bindings/typescript-native';
import { CompilerViewClosedError, type ProgramView } from '../../src/compiler';
import { containerFile, LOGGER, removeProjects, writeProject } from '../helpers/unresolvedProject';

/** The key of a snapshot: an analysis of a view no session owns does not compute its revision. */

const TIMEOUT = 120_000;

let native: NativeBinding;
beforeAll(async () => {
  const [sync, ast, is, fs] = await Promise.all([
    import('typescript-native/sync'),
    import('typescript-native/ast'),
    import('typescript-native/ast/is'),
    import('typescript-native/fs'),
  ]);
  const { version } = createRequire(import.meta.url)('typescript-native/package.json') as { version: string };
  native = createNativeBinding({ sync, ast, is, fs, version });
});
afterAll(() => native.close());

const opened: ProgramView[] = [];
afterEach(() => {
  for (const view of opened.splice(0)) view.close();
  removeProjects();
});

/** A view of one container, its root, and how many times its real `revision` was read. */
function counted(kind: 'classic' | 'native'): { view: ProgramView; root: string; reads: () => number; reset: () => void } {
  const root = writeProject({
    'src/logger.ts': LOGGER,
    'src/container.ts': containerFile(["import { Logger } from './logger.js';"], ['{ token: Logger }']),
  });
  const binding = kind === 'classic' ? createClassicBinding(ts) : native;
  const view = binding.openView(binding.resolveProject({ cwd: root }));
  opened.push(view);
  const revision = Object.getOwnPropertyDescriptor(view, 'revision')!.get!;
  let reads = 0;
  Object.defineProperty(view, 'revision', {
    get() {
      reads += 1;
      return revision.call(view) as string;
    },
  });
  return { view, root, reads: () => reads, reset: () => { reads = 0; } };
}

/** Both public ways into the snapshot of a view, each asked twice: the second answer comes from the cache. */
function analyse(view: ProgramView, root: string): void {
  const context = { root, validation: 'strict' } as const;
  for (let turn = 0; turn < 2; turn += 1) {
    expect(new Analyzer(view, context).extractAll()).toHaveLength(1);
    expect(snapshotFor(view, context).graphs()).toHaveLength(1);
  }
}

describe('snapshot key', () => {
  it('an analysis of a classic view never reads its revision', () => {
    const { view, root, reads } = counted('classic');

    analyse(view, root);

    expect(reads()).toBe(0);
  }, TIMEOUT);

  it('an analysis of a native view never reads its revision', () => {
    const { view, root, reads } = counted('native');

    analyse(view, root);

    expect(reads()).toBe(0);
  }, TIMEOUT);

  it('a closed view is refused after a first analysis without a revision read', () => {
    for (const kind of ['classic', 'native'] as const) {
      const { view, root, reads, reset } = counted(kind);
      const context = { root, validation: 'strict' } as const;
      analyse(view, root);
      view.close();
      reset();

      expect(() => new Analyzer(view, context).extractAll(), kind).toThrow(CompilerViewClosedError);
      expect(() => snapshotFor(view, context), kind).toThrow(CompilerViewClosedError);
      expect(reads(), kind).toBe(0);
    }
  }, TIMEOUT);
});
