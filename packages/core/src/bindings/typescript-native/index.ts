import type { CompilerSession, ProgramView, SessionOptions, SourceFiles } from '../../compiler';
import type { NativeCompiler, NativeProgram } from './api';
import { readNativeProject, type NativeProjectConfig } from './project';
import { openNativeSession } from './session';
import { createView } from './view';

export type { NativeCompiler, NativeProgram } from './api';
export type { NativeProjectConfig } from './project';

/** The binding of TypeScript 7.1: a view of a program the caller opened, a tsconfig read, and a session on its own process. */
export interface NativeBinding {
  viewOf(program: NativeProgram): ProgramView;
  /** The tsconfig read by the 7.1 API in a process of its own, closed on return. */
  readProject(configPath: string): NativeProjectConfig;
  /** One session, one compiler process, ended by `close()`. `pid` is the id of that process. */
  openSession(project: NativeProjectConfig, files?: SourceFiles, extra?: SessionOptions): CompilerSession & { readonly pid: number };
}

/**
 * The binding for TypeScript 7.1. It receives the modules `typescript/sync`, `typescript/ast`, `typescript/ast/is` and `typescript/fs`:
 * core imports none of them. A view of a program the caller opened leaves opening and disposing the project to the caller;
 * a session owns its process.
 */
export function createNativeBinding(compiler: NativeCompiler): NativeBinding {
  return {
    viewOf: (program) => createView(compiler, program),
    readProject: (configPath) => readNativeProject(compiler, configPath),
    openSession: (project, files, extra) => openNativeSession(compiler, project, files, extra),
  };
}
