import { diskFiles } from '../../app/diskFiles';
import type { SourceFiles } from '../../compiler';
import type { NativeApi, NativeCompiler } from './api';
import { discard, isProcessFailure, processIdOf, processOr, startProcess, type ProcessExits } from './process';

/** What the next call asks of the process: the files behind it, texts that are not on disk, and whether the reads are listed. */
export interface Serving {
  files?: SourceFiles | undefined;
  /** Texts by absolute name with `/`: they win over `files`. */
  texts?: ReadonlyMap<string, string>;
  /** Every read of the call is appended here, with `''` for a file that is not there. */
  reads?: { file: string; text: string }[];
}

/** One compiler process for a whole binding: started at the first call, ended by `close()` or at exit, started again by a call after that. */
export interface SharedProcess {
  /** Runs `body` on the client with `serving` behind the process. A process that died is dropped, so the next call starts a new one. */
  run<T>(operation: string, serving: Serving, body: (api: NativeApi) => T): T;
  /** The id of the live process, `undefined` when none runs. */
  readonly pid: number | undefined;
  close(): void;
  /** Ends the process of a client the binding refuses: it is killed when the client cannot close it. */
  refuse(): void;
}

const key = (file: string): string => file.replace(/\\/g, '/');

export function createSharedProcess(load: () => NativeCompiler, exits: ProcessExits): SharedProcess {
  let api: NativeApi | undefined;
  let serving: Serving = {};
  const readText = (file: string): string | undefined => {
    const text = serving.texts?.get(key(file)) ?? (serving.files ?? diskFiles).read(file);
    serving.reads?.push({ file, text: text ?? '' });
    return text;
  };
  const exists = (file: string): boolean => serving.texts?.has(key(file)) === true || (serving.files ?? diskFiles).exists(file);
  /** The answer of `files` when it has one, else `useOS`: the process looks at the disk itself. */
  const directoryExists = (directory: string, useOS: unknown): unknown => serving.files?.directoryExists?.(directory) ?? useOS;
  const stop = (): void => {
    const live = api;
    api = undefined;
    process.off('exit', stop);
    try {
      if (live) exits.close(live);
    } catch (error) {
      // A process that is gone already (the host exits and takes its children with it) has nothing left to end.
      if (!isProcessFailure(error)) throw error;
    }
  };
  const start = (): NativeApi => {
    if (api) return api;
    const compiler = load();
    const { useOS, noop } = compiler.fs.serverFS;
    const client = startProcess(compiler, {
      cwd: process.cwd(),
      fs: { readFile: readText, fileExists: exists, directoryExists: (directory: string) => directoryExists(directory, useOS), getAccessibleEntries: useOS, realpath: useOS, stat: useOS, writeFile: noop, removeFile: noop },
    });
    api = client;
    // The process is a child of this one: it ends with it, whoever forgot to close the binding.
    process.once('exit', stop);
    return client;
  };
  return {
    run: (operation, next, body) => {
      const previous = serving;
      serving = next;
      try {
        return body(start());
      } catch (error) {
        if (isProcessFailure(error)) {
          try {
            stop();
          } catch {
            // The process is gone already: dropping it is what matters.
          }
        }
        throw processOr(error, operation);
      } finally {
        serving = previous;
      }
    },
    get pid() {
      return api === undefined ? undefined : processIdOf(api);
    },
    close: stop,
    refuse: () => {
      const live = api;
      api = undefined;
      process.off('exit', stop);
      if (live) discard(live, () => exits.close(live));
    },
  };
}
