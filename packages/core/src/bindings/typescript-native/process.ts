import type { ChildProcess } from 'node:child_process';
import { CompilerProcessError } from '../../compiler';
import type { NativeApi, NativeCompiler, NativeFileSystem } from './api';

/** What the sync channel of TypeScript 7.1.2 throws when its child process is gone: a write or read on a dead pipe, or a closed channel. */
const PROCESS_TEXT = /^(Unexpected EOF while reading from child process|SyncRpcChannel is closed|Child process exited)/;
const PROCESS_CODES: ReadonlySet<unknown> = new Set(['EPIPE', 'EBADF', 'ECONNRESET']);

/** True for an error that says the compiler process is gone. An error of the analysis, or of a closed snapshot, is not. */
export function isProcessFailure(error: unknown): error is Error {
  return error instanceof Error && (PROCESS_CODES.has(Reflect.get(error, 'code')) || PROCESS_TEXT.test(error.message));
}

/** The error of a failed process as the port names it; any other error as it came. */
export function processOr(error: unknown, operation: string): unknown {
  return isProcessFailure(error) ? new CompilerProcessError(operation, error) : error;
}

/** Runs a call that lets a process go: one that is gone already has nothing left to free. Any other error comes out. */
export function unlessGone(call: () => void): void {
  try {
    call();
  } catch (error) {
    if (!isProcessFailure(error)) throw error;
  }
}

/** What `path` names from `from`, or undefined where the way stops. */
function reach(from: unknown, ...path: string[]): unknown {
  return path.reduce<unknown>(
    (holder, name) => (typeof holder === 'object' && holder !== null ? Reflect.get(holder, name) : undefined),
    from,
  );
}

/** The child process behind a client of `typescript/sync`: the way to it is the channel its client holds. */
function childOf(api: NativeApi): unknown {
  return reach(api, 'client', 'channel', 'child');
}

/**
 * Closes the pipes of a client as soon as Node reports that its process has exited. Node frees there the descriptor the client
 * writes to, and the next process started gets the same number: a later request of this client would reach that process. With
 * the channel closed the request throws instead.
 */
function closePipesAtExit(api: NativeApi): void {
  const channel = reach(api, 'client', 'channel');
  const child = childOf(api);
  if (typeof reach(channel, 'close') !== 'function' || typeof reach(child, 'once') !== 'function') return;
  (child as ChildProcess).once('exit', () => (channel as { close(): void }).close());
}

/** Starts one compiler process. The constructor of the 7.1 client takes its own option types, which core does not name. */
export function startProcess(compiler: NativeCompiler, options: { cwd: string; fs?: NativeFileSystem }): NativeApi {
  const api = new (compiler.sync.API as new (options: object) => NativeApi)(options);
  closePipesAtExit(api);
  return api;
}

/** The id of the process behind a client. */
export function processIdOf(api: NativeApi): number {
  const child = childOf(api);
  const pid: unknown = typeof child === 'object' && child !== null ? Reflect.get(child, 'pid') : undefined;
  if (typeof pid !== 'number') throw new Error('The 7.1 client does not name its compiler process.');
  return pid;
}

/** The processes of one binding that were closed and have not exited yet. */
export interface ProcessExits {
  /** Closes `api` and keeps its process until it has exited. */
  close(api: NativeApi): void;
  /** Resolves once every process closed before the call has exited. It holds the event loop until then. */
  ended(): Promise<void>;
}

export function createProcessExits(): ProcessExits {
  const pending = new Map<ChildProcess, Promise<void>>();
  /** A client only kills its process: the process is reaped at a later turn of the event loop, which emits `exit`. */
  const watch = (child: ChildProcess): void => {
    // Exited already, `exit` emitted: there is nothing to wait for. A process is watched once.
    if (child.exitCode !== null || child.signalCode !== null || pending.has(child)) return;
    pending.set(child, new Promise((resolve) => {
      child.once('exit', () => {
        pending.delete(child);
        resolve();
      });
    }));
  };
  return {
    close: (api) => {
      const child = childOf(api);
      // Read before the close: the client is the only way to its process.
      if (typeof child === 'object' && child !== null && 'once' in child) watch(child as ChildProcess);
      api.close();
    },
    ended: async () => {
      await Promise.all([...pending].map(([child, exit]) => {
        // The client unrefs its process: without this the event loop, and Node with it, ends before the `exit`.
        child.ref();
        return exit;
      }));
    },
  };
}
