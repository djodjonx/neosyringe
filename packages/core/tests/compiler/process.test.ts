import { describe, expect, it } from 'vitest';
import type { NodeRef, TypeRef } from '../../src/compiler';
import { fileNamed, identifiersNamed } from './observe';
import { FIXTURE_ROOT, loadClosedError, openNative, type OpenNative } from './open';
import { loadProcessError } from './processError';

function genericType(native: OpenNative): TypeRef {
  const { view } = native;
  const node = identifiersNamed(view, fileNamed(view, FIXTURE_ROOT, 'types'), 'tGeneric')[0] as NodeRef;
  return view.semantics.typeAt(node);
}

describe('compiler process failure', () => {
  it('a killed compiler process throws CompilerProcessError on every later call', async () => {
    const ProcessError = await loadProcessError();
    const native = await openNative();
    try {
      const type = genericType(native);
      // A read of the live process works. `typeText` is not read before the kill: the view keeps its answer and a kept answer sends no request.
      expect(native.view.semantics.typeIs(type, 'array')).toBe(false);
      // The exit event is awaited first: the failures below are the ones of a process the channel can tell is gone.
      await native.killProcess();
      const failures: unknown[] = [];
      for (let call = 0; call < 2; call += 1) {
        try {
          native.view.semantics.typeText(type);
        } catch (error) {
          failures.push(error);
        }
      }
      expect(failures).toHaveLength(2);
      for (const failure of failures) {
        expect(failure).toBeInstanceOf(ProcessError);
        const error = failure as Error & { operation: string; cause: unknown };
        expect(error.name).toBe('CompilerProcessError');
        expect(error.operation).toBe('semantics.typeText');
        expect(error.cause).toBeInstanceOf(Error);
        const cause = (error.cause as Error).message;
        expect(cause).toMatch(/EPIPE|EBADF|Unexpected EOF while reading from child process|SyncRpcChannel is closed/);
        expect(error.message).toContain(cause);
      }
    } finally {
      native.close();
    }
    // A snapshot disposed by its opener is not a process failure: the view is closed, as before.
    const Closed = await loadClosedError();
    const other = await openNative();
    try {
      const type = genericType(other);
      other.disposeSnapshot();
      let thrown: unknown;
      try {
        other.view.semantics.typeText(type);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Closed);
      expect(thrown).not.toBeInstanceOf(ProcessError);
    } finally {
      other.close();
    }
  }, 60_000);
});
