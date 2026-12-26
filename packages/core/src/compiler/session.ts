import type { ProgramView } from './view';

/** Thrown by any call on a session after `close()`. */
export class CompilerSessionClosedError extends Error {
  override readonly name = 'CompilerSessionClosedError';

  constructor(message = 'The compiler session is closed.') {
    super(message);
  }
}

/** The files a view holds: the ones reachable from `entry`, itself included. */
export interface SessionScope {
  entry: string;
}

/** A parsed file kept outside the session: the compiler's own object, which only the binding that made it opens. */
export type SourceStore = Map<string, { stamp: string; source: object }>;

export interface SessionOptions {
  /** Where relative names are read from. The root of the project when unset. */
  cwd?: string;
  /** Where lib and declaration files live. The owner of the store keeps it: `close` does not empty it. */
  declarations?: SourceStore;
  /**
   * Where the files of the project outlive the session. The owner keeps it: `close` does not empty it. A file whose text and parse
   * shape are the ones stored is not parsed again by the next session.
   */
  sources?: SourceStore;
  /** Called with the file name each time a project file is parsed (a cache miss). */
  onParse?: (file: string) => void;
  /**
   * The bundler keeps a linked package at the path of its link (`preserveSymlinks`, `resolve.symlinks: false`): an import of its
   * source gives that path, so that an import written from the program names the module the bundler already has.
   */
  keepsLinks?: boolean;
}

export interface SessionStats {
  /** Programs built. A view at an unchanged revision adds nothing. */
  programsBuilt: number;
  sourcesParsed: number;
  sourcesReused: number;
  overlays: number;
  /** Invalidations by kind and reason, counted. Bounded by the number of distinct reasons. */
  invalidations: { kind: 'files' | 'environment'; reason: string; count: number }[];
}

/**
 * One project, kept open between builds. It holds the text a bundler transformed (overlays, which win over the files of the disk),
 * the parsed files and the program built from every root. Compiler options are fixed for its life.
 *
 * `revision` of a view: the id of the session, the entry of its scope, and the highest change counter of the files of that view.
 * A counter per file moves when its text does. No hash of texts. A view of a scope keeps its revision when a file it does not
 * reach changes. Every call after `close()` throws `CompilerSessionClosedError`, except `close()` and `closed`.
 *
 * A session whose compiler process died is `closed` too, before any `close()`: the calls that ask the process throw
 * `CompilerProcessError`, the others (`carry()` among them) answer until `close()`.
 */
export interface CompilerSession {
  readonly closed: boolean;
  /** The text of a file as the bundler transformed it. A text equal to the one the file has changes nothing. */
  update(fileName: string, text: string): void;
  /** Drops the overlay of a file: its text is read from the files again. A file with no overlay changes nothing. */
  forget(fileName: string): void;
  /** The file is a root even when the project does not list it. A known root changes nothing. */
  addRoot(fileName: string): void;
  /**
   * Reads again the files the entry reaches (every file when none is named), and the manifests of the packages it uses. A file with
   * an overlay is not probed. Returns whether anything changed.
   */
  revalidate(entry?: string): boolean;
  /**
   * The program of the current revision. With a scope, the same program seen through the files that entry imports. A second call at
   * an unchanged revision returns the same view. The session owns it: a caller does not close it.
   */
  view(scope?: SessionScope): ProgramView;
  /** The files the entry was computed from: its imports, direct or not, the project declaration files and the package manifests. The entry is not in it. */
  dependenciesOf(fileName: string): readonly string[];
  /** True when the session holds this file: an overlay, a parsed file or a root. */
  has(fileName: string): boolean;
  /** The file is gone: its overlay, its parsed file and its root go, and the environment changes. */
  remove(fileName: string): void;
  /** The roots the project lists. A change of the list is a change of environment. */
  setRoots(fileNames: readonly string[]): void;
  /** These files changed on disk, or all of them when none is named. Their text is read again at the next view. */
  invalidateFiles(fileNames?: readonly string[], reason?: string): void;
  /** A creation, a deletion, a package.json or a tsconfig changed what modules resolve to: every text is read again. */
  invalidateEnvironment(reason: string): void;
  /** The overlays and the extra roots, to hand to a new session that replaces this one. */
  carry(): { overlays: [string, string][]; roots: string[] };
  stats(): SessionStats;
  /** Frees the files, the overlays and the program. A second call does nothing. */
  close(): void;
}

/** Where a session hands what it emits. The session writes nothing itself. */
export interface EmitSink {
  /**
   * One emitted file: a `.js`, a `.js.map`, a `.d.ts`, a `.d.ts.map`. `sourceFiles` names the source the compiler emitted it from
   * (the name the session holds it under), when the compiler says so: a source map is bound to its source by it.
   */
  writeFile(fileName: string, text: string, sourceFiles?: readonly { fileName: string }[]): void;
}

/** An error the compiler reports while it emits: a syntax error, a type error, an option it refuses. Positions are zero-based, in the text the session holds. */
export interface EmitDiagnostic {
  fileName?: string;
  line?: number;
  character?: number;
  code: number;
  text: string;
}

/** What an emit did. `emitSkipped`: the compiler wrote no file (`noEmitOnError` with an error, or `noEmit`). `diagnostics`: the errors, in the order of the compiler. */
export interface EmitOutcome {
  emitSkipped: boolean;
  diagnostics: EmitDiagnostic[];
}

/** A session that emits what its overlays say: the text a bundler or a build step transformed is what is compiled, not the file of the disk. */
export interface EmittingSession extends CompilerSession {
  /** Compiles the project as it stands (overlays included) and hands every file to `sink`. The options of the project decide what is emitted. */
  emit(sink: EmitSink): EmitOutcome;
}

/** The compiler options as one stable string, keys sorted. Two sessions compile alike only when it is equal. */
export function optionsFingerprint(options: unknown): string {
  return JSON.stringify(options, (_key, value: unknown) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
  });
}
