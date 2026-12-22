import type { CompilerBinding, EmittingSession, ProgramView, SessionOptions, SourceFiles } from '../../compiler';
import type { NativeCompiler, NativeProgram } from './api';
import { configChain, createParser, defaultOptions, findProject, openView, resolveModule, resolveProject, type NativeHost } from './members';
import { readNativeProject, type NativeProjectConfig } from './project';
import { createProcessExits } from './process';
import { createSharedProcess } from './shared';
import { openNativeSession } from './session';
import { createView } from './view';

export type { NativeCompiler, NativeProgram } from './api';
export type { NativeProjectConfig } from './project';
export { installedNativeCompiler } from './installed';

/**
 * The binding of TypeScript 7.1: every member of the compiler port, plus the way in from a program the caller opened, a tsconfig
 * read on its own, and a session on its own process.
 */
export interface NativeBinding extends CompilerBinding {
  readonly id: 'typescript-native';
  viewOf(program: NativeProgram): ProgramView;
  /** The tsconfig read by the 7.1 API in a process of its own, closed on return. */
  readProject(configPath: string): NativeProjectConfig;
  /** One session, one compiler process, ended by `close()`. `pid` is the id of that process. */
  openSession(project: NativeProjectConfig, files?: SourceFiles, extra?: SessionOptions): EmittingSession & { readonly pid: number };
  /** Ends the compiler process the binding reads with. Idempotent; a read after it starts a new process. A session and a view keep their own. */
  close(): void;
  /** See `CompilerBinding.ended`: the process of the reads, of each session and of each `readProject`. */
  ended(): Promise<void>;
  /** The id of the compiler process the binding reads with: `undefined` before the first read and after `close()`. */
  readonly pid: number | undefined;
}

/**
 * The binding for TypeScript 7.1. `load` gives the modules `typescript/sync`, `typescript/ast`, `typescript/ast/is` and `typescript/fs` at
 * the first read, once: a binding that was only asked for its version (the tsc guard) never loads them, and core imports none of them.
 * The reads that need no program of the caller (`resolveProject`, `parseFile`, `resolveModule`, `openView`, `configChain`) go through
 * one compiler process the binding owns: it starts at the first read, ends at `close()` or when this process exits, and starts again
 * at a read after that. A session owns a process of its own.
 */
export function createLazyNativeBinding(version: string, load: () => NativeCompiler): NativeBinding {
  let compiler: NativeCompiler | undefined;
  const loaded = (): NativeCompiler => (compiler ??= load());
  const exits = createProcessExits();
  const shared = createSharedProcess(loaded, exits);
  const host: NativeHost = { loaded, shared };
  const parser = createParser(host);
  return {
    id: 'typescript-native',
    version,
    findProject,
    defaultOptions: () => defaultOptions(host),
    resolveProject: (input) => resolveProject(host, input),
    parseFile: parser.parseFile,
    resolveModule: (specifier, fromFile, project, files) => resolveModule(host, specifier, fromFile, project, files),
    openView: (project, files) => openView(host, project, files),
    configChain: (configPath) => configChain(host, configPath),
    viewOf: (program) => createView(loaded(), program),
    readProject: (configPath) => readNativeProject(loaded(), configPath, exits),
    openSession: (project, files, extra) => openNativeSession(loaded(), exits, project, files, extra),
    close: () => {
      parser.release();
      shared.close();
    },
    ended: exits.ended,
    get pid() {
      return shared.pid;
    },
  };
}

/** The binding for TypeScript 7.1 over the modules it is given. A `version` on them names the binding; the 7.1 line when absent. */
export function createNativeBinding(compiler: NativeCompiler): NativeBinding {
  return createLazyNativeBinding(compiler.version ?? '7.1', () => compiler);
}
