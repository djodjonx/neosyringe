// The compiler binding: what core asks a compiler outside a program view. Types only. No import of `typescript`.
import type { NodeRef } from './handles';
import type { ProgramView } from './view';
import type { Syntax } from './syntax';
import type { CompilerSession, SessionOptions } from './session';

/** A source-file port: the disk by default (`diskFiles`). A caller may serve texts that are not on the disk. */
export interface SourceFiles {
  read(fileName: string): string | undefined;
  exists(fileName: string): boolean;
  /** Asked by the native binding, whose process looks at no file of a folder that is not there. Absent: the process reads the disk. */
  directoryExists?(directoryName: string): boolean;
}

/** One tsconfig, read. `options` is the compiler's own object: only the binding that read it opens it. */
export interface ResolvedProject {
  /** Empty when no tsconfig was found and the caller asked for the fallback. */
  configPath: string;
  root: string;
  options: unknown;
  fileNames: string[];
  /** One entry per diagnostic of the parse, with the text flattened to lines. */
  parseErrors: { code: number; text: string }[];
  /** Absolute paths of `references`. Empty when the tsconfig lists none. */
  references: string[];
}

/** The folders of a project that name where `tsc` emits a declaration file, as its options give them. */
export interface EmitFolders {
  rootDir: string | undefined;
  outDir: string | undefined;
  declarationDir: string | undefined;
}

/** What `resolveProject` reads. `project` is resolved from `cwd` and is not searched; without it the nearest `tsconfig.json` is. */
export interface ProjectInput {
  cwd: string;
  project?: string;
  /** The end of the message when no tsconfig is found. */
  hint?: string;
  /** No tsconfig found: give options that read a lone file (ESNext, Bundler, ES2020) instead of throwing. */
  fallback?: boolean;
}

/** A file parsed on its own: no program, no types. */
export interface ParsedFile {
  syntax: Syntax;
  root: NodeRef;
}

/** Called with the view a host just opened, inside its `try`: the `finally` that closes the view still runs when this throws. */
export interface ViewHooks {
  viewOpened(view: ProgramView): void;
}

export interface CompilerBinding {
  readonly id: 'typescript-classic' | 'typescript-native';
  readonly version: string;
  /** The messages are the ones of `resolveProjectConfig`. */
  resolveProject(input: ProjectInput): ResolvedProject;
  parseFile(fileName: string, text: string): ParsedFile;
  /** `files` serves the existence checks and the reads of the resolution; the disk when absent. */
  resolveModule(specifier: string, fromFile: string, project: Pick<ResolvedProject, 'options'>, files?: SourceFiles): string | undefined;
  /** One program, one view. The caller closes it. */
  openView(project: Pick<ResolvedProject, 'options' | 'fileNames'>, files?: SourceFiles): ProgramView;
  /**
   * One project kept open: `files` serves the reads (the disk when absent), the session holds the overlays on top. The caller
   * closes it. `project.root` is where relative names are read from, unless `extra.cwd` says otherwise.
   */
  openSession(project: { options: unknown; fileNames: readonly string[]; root: string }, files?: SourceFiles, extra?: SessionOptions): CompilerSession;
  /** The tsconfig the compiler finds from `cwd` (`tsconfig.json`, in `cwd` or above), or `undefined`. */
  findProject(cwd: string): string | undefined;
  /** Options that read a lone file: what a project with no tsconfig is read with. The compiler's own object. */
  defaultOptions(): unknown;
  /** The tsconfig and every file its `extends` makes the compiler read, in the order of the reads. A text the disk does not have is `''`. */
  configChain(configPath: string): { file: string; text: string }[];
  /**
   * Ends what the binding holds open: the compiler process of the native one. Idempotent; a read after it starts the process again.
   * The classic binding holds nothing, so it has none.
   */
  close?(): void;
  /**
   * Resolves once every compiler process closed before the call has exited: `close()` of the binding and of a session only ask a
   * process to end. It holds the event loop until then, and closes nothing. The classic binding starts no process, so it has none.
   */
  ended?(): Promise<void>;
}

/** A binding, or the text of the refusal. `unknown` is a version this cannot compare (a pre-release): the binding is given and the host warns. */
export type SelectedBinding = { binding: CompilerBinding; unknown?: true } | { unsupported: string };
