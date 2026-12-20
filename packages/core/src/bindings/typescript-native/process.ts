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

/** Starts one compiler process. The constructor of the 7.1 client takes its own option types, which core does not name. */
export function startProcess(compiler: NativeCompiler, options: { cwd: string; fs?: NativeFileSystem }): NativeApi {
  return new (compiler.sync.API as new (options: object) => NativeApi)(options);
}

/** The id of the process behind a client of `typescript/sync`: the way to it is the channel its client holds. */
export function processIdOf(api: NativeApi): number {
  const pid: unknown = ['client', 'channel', 'child', 'pid'].reduce<unknown>(
    (holder, name) => (typeof holder === 'object' && holder !== null ? Reflect.get(holder, name) : undefined),
    api,
  );
  if (typeof pid !== 'number') throw new Error('The 7.1 client does not name its compiler process.');
  return pid;
}
