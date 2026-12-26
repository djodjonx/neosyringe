import * as path from 'node:path';
import { diskFiles } from '../../app/diskFiles';
import {
  CompilerProcessError,
  CompilerSessionClosedError,
  type EmitDiagnostic,
  type EmitOutcome,
  type EmitSink,
  type EmittingSession,
  type ProgramView,
  type SessionOptions,
  type SessionScope,
  type SessionStats,
  type SourceFiles,
} from '../../compiler';
import type { NativeApi, NativeCompiler, NativeDiagnostic, NativeFile, NativeProgram, NativeSessionProgram, NativeSnapshot } from './api';
import { isProcessFailure, processIdOf, startProcess, unlessGone, type ProcessExits } from './process';
import { createView } from './view';

interface Invalidation {
  kind: 'files' | 'environment';
  reason: string;
  count: number;
}

let opened = 0;

/** The `neosyringe.tokensManifest` path of a package.json text, resolved from its directory. */
function manifestPathOf(packageJson: string, text: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || !('neosyringe' in parsed)) return undefined;
  const section = parsed.neosyringe;
  if (typeof section !== 'object' || section === null || !('tokensManifest' in section)) return undefined;
  const relative = section.tokensManifest;
  return typeof relative === 'string' ? path.posix.join(path.posix.dirname(packageJson), relative) : undefined;
}

function isInstalledPath(file: string): boolean {
  return file.includes('/node_modules/');
}

/**
 * The session of the 7.1 compiler: one process for its whole life, ended by `close()`. The process reads the files through the
 * callbacks of the session, so an overlay wins over the disk. Each change makes the next `view()` build a new program from the roots
 * on a new snapshot of that process; the previous snapshot is disposed. The process keeps its own parse of the files: a session
 * reports no parse count.
 *
 * A process that dies ends the session: it reads `closed`, every call that asks the process throws `CompilerProcessError`, and no
 * second process is started. Its texts and roots stay until `close()`, for the session that replaces it.
 */
class NativeSession implements EmittingSession {
  /** `close()` ran. */
  #closed = false;
  /** What the process failed with, at the first call that found it gone. */
  #death: Error | undefined;
  readonly #compiler: NativeCompiler;
  readonly #cwd: string;
  readonly #options: object;
  readonly #id: string;
  readonly #files: SourceFiles;
  readonly #api: NativeApi;
  readonly #exits: ProcessExits;
  readonly #overlays = new Map<string, string>();
  readonly #names = new Map<string, string>();
  #roots = new Map<string, string>();
  readonly #extraRoots = new Map<string, string>();
  /** The text of the files each file had when the program last read it: `revalidate` compares it with the files now. */
  readonly #seen = new Map<string, string | undefined>();
  readonly #invalidations = new Map<string, Invalidation>();
  /** The clock of the session: every change takes the next tick, stored where it happened (per file, for the environment, for all). */
  #clock = 0;
  readonly #changedAt = new Map<string, number>();
  #environmentAt = 0;
  #allAt = 0;
  #snapshot: NativeSnapshot | undefined;
  #program: NativeSessionProgram | undefined;
  #dirty = true;
  /** The views of the current program, one per scope (`''` for none): the same revision gives the same object. */
  readonly #views = new Map<string, { program: NativeSessionProgram; revision: string; view: ProgramView }>();
  #edges = new Map<string, readonly string[]>();
  /** package.json and token manifests that carry a `neosyringe` key, with the text read at the last build. */
  readonly #manifests = new Map<string, string | undefined>();
  readonly #packageJsonOf = new Map<string, string | null>();
  #ambient: readonly string[] | undefined;
  #programsBuilt = 0;

  constructor(
    compiler: NativeCompiler,
    project: { options: unknown; fileNames: readonly string[]; root: string },
    files: SourceFiles | undefined,
    extra: SessionOptions,
    exits: ProcessExits,
  ) {
    this.#compiler = compiler;
    this.#exits = exits;
    this.#cwd = extra.cwd ?? project.root;
    this.#options = project.options as object;
    opened += 1;
    this.#id = `n${opened}`;
    this.#files = files ?? diskFiles;
    for (const name of project.fileNames) {
      const absolute = this.#absolute(name);
      this.#roots.set(this.#key(absolute), absolute);
    }
    const { useOS, noop } = compiler.fs.serverFS;
    this.#api = startProcess(compiler, {
      cwd: this.#cwd,
      fs: {
        readFile: (file) => this.#read(file),
        fileExists: (file) => this.#overlays.has(this.#key(file)) || this.#files.exists(file),
        directoryExists: useOS,
        getAccessibleEntries: useOS,
        realpath: useOS,
        stat: useOS,
        writeFile: noop,
        removeFile: noop,
      },
    });
    try {
      this.#ask('session.open', () => this.#refuseOptions(this.#build()));
    } catch (error) {
      this.close();
      throw error;
    }
  }

  get closed(): boolean {
    return this.#closed || this.#death !== undefined;
  }

  /** The id of the process, read from the client each time: a session that ever started a second one would show it. */
  get pid(): number {
    return processIdOf(this.#api);
  }

  #key(file: string): string {
    return file.replace(/\\/g, '/');
  }

  #absolute(file: string): string {
    return this.#key(path.isAbsolute(file) ? file : path.resolve(this.#cwd, file));
  }

  /** What the process reads: the overlay, or the file of the port, which is remembered as the text the build saw. */
  #read(file: string): string | undefined {
    const key = this.#key(file);
    const overlay = this.#overlays.get(key);
    if (overlay !== undefined) return overlay;
    const text = this.#files.read(file);
    this.#seen.set(key, text);
    return text;
  }

  /** The text the program has for a file now: the overlay, or what the files hold. */
  #textOf(key: string, name: string): string | undefined {
    return this.#overlays.get(key) ?? this.#files.read(name);
  }

  /** A call that asks nothing of the process answers until `close()`, a dead process or not. */
  #assertOpen(): void {
    if (this.#closed) throw new CompilerSessionClosedError();
  }

  readonly #died = (cause: Error): void => {
    this.#death ??= cause;
  };

  /** A call that asks the process. */
  #ask<T>(operation: string, call: () => T): T {
    this.#assertOpen();
    if (this.#death) throw new CompilerProcessError(operation, this.#death);
    try {
      return call();
    } catch (error) {
      if (!isProcessFailure(error)) throw error;
      this.#died(error);
      throw new CompilerProcessError(operation, error);
    }
  }

  #changed(key: string, name: string): void {
    this.#names.set(key, name);
    this.#clock += 1;
    this.#changedAt.set(key, this.#clock);
    this.#dirty = true;
  }

  /** A change that reaches every file of every view: a new tick for the environment. */
  #environmentChanged(): void {
    this.#clock += 1;
    this.#environmentAt = this.#clock;
    this.#dirty = true;
  }

  #invalidated(kind: Invalidation['kind'], reason: string): void {
    const id = `${kind}:${reason}`;
    const known = this.#invalidations.get(id);
    if (known) known.count += 1;
    else this.#invalidations.set(id, { kind, reason, count: 1 });
  }

  /** The error the program gives for the options: the 7.1 compiler drops options 6.0 accepts, and only its program says so. */
  #refuseOptions(program: NativeSessionProgram): void {
    const level: unknown = Reflect.get(this.#compiler.sync.DiagnosticCategory, 'Error');
    const refused = program.getProgramDiagnostics().filter((diagnostic) => diagnostic.category === level && diagnostic.fileName === undefined);
    if (refused.length === 0) return;
    throw new Error(`The TypeScript 7.1 compiler refused the project options: ${refused.map((diagnostic) => diagnostic.text).join('; ')}`);
  }

  /** The program of the current changes: the one already built when nothing changed. */
  #build(): NativeSessionProgram {
    if (!this.#dirty && this.#program) return this.#program;
    const previous = this.#snapshot;
    const rootFiles = [...this.#roots.values(), ...this.#extraRoots.values()];
    this.#seen.clear();
    const snapshot = this.#api.createSnapshot({ createPrograms: [{ rootFiles, compilerOptions: this.#options }] });
    const program = snapshot.operation.createdPrograms[0];
    if (program === undefined) throw new Error('The compiler process built no program.');
    for (const { view } of this.#views.values()) view.close();
    this.#views.clear();
    this.#edges = new Map();
    this.#ambient = undefined;
    this.#snapshot = snapshot;
    this.#program = program;
    this.#readManifests(program);
    this.#dirty = false;
    this.#programsBuilt += 1;
    previous?.dispose();
    return program;
  }

  update(fileName: string, text: string): void {
    this.#assertOpen();
    const name = this.#absolute(fileName);
    const key = this.#key(name);
    if (this.#textOf(key, name) === text) return;
    this.#overlays.set(key, text);
    this.#changed(key, name);
  }

  forget(fileName: string): void {
    this.#assertOpen();
    const name = this.#absolute(fileName);
    const key = this.#key(name);
    const overlay = this.#overlays.get(key);
    if (overlay === undefined) return;
    this.#overlays.delete(key);
    const disk = this.#files.read(name);
    if (disk === overlay) {
      this.#seen.set(key, disk);
      return;
    }
    this.#changed(key, name);
  }

  addRoot(fileName: string): void {
    this.#assertOpen();
    const name = this.#absolute(fileName);
    const key = this.#key(name);
    if (this.#roots.has(key) || this.#extraRoots.has(key)) return;
    this.#extraRoots.set(key, name);
    this.#changed(key, name);
  }

  setRoots(fileNames: readonly string[]): void {
    this.#assertOpen();
    const next = new Map(fileNames.map((file) => [this.#key(this.#absolute(file)), this.#absolute(file)] as const));
    const same = next.size === this.#roots.size && [...next.keys()].every((key) => this.#roots.has(key));
    if (same) return;
    this.#roots = next;
    this.#environmentChanged();
  }

  remove(fileName: string): void {
    this.#assertOpen();
    const key = this.#key(this.#absolute(fileName));
    this.#overlays.delete(key);
    this.#roots.delete(key);
    this.#extraRoots.delete(key);
    this.#seen.delete(key);
    this.#changedAt.delete(key);
    this.#names.delete(key);
    this.#environmentChanged();
  }

  has(fileName: string): boolean {
    this.#assertOpen();
    const key = this.#key(this.#absolute(fileName));
    return this.#overlays.has(key) || this.#seen.has(key) || this.#roots.has(key) || this.#extraRoots.has(key);
  }

  invalidateFiles(fileNames?: readonly string[], reason = 'files'): void {
    this.#assertOpen();
    this.#invalidated('files', reason);
    if (fileNames === undefined) {
      this.#clock += 1;
      this.#allAt = this.#clock;
      this.#dirty = true;
      return;
    }
    for (const file of fileNames) {
      const name = this.#absolute(file);
      this.#changed(this.#key(name), name);
    }
  }

  invalidateEnvironment(reason: string): void {
    this.#assertOpen();
    this.#invalidated('environment', reason);
    this.#environmentChanged();
  }

  revalidate(entry?: string): boolean {
    this.#assertOpen();
    const program = this.#program;
    const keys = entry !== undefined && program
      ? this.#ask('session.revalidate', () => this.#closureOf(program, this.#key(this.#absolute(entry))))
      : [...this.#seen.keys()];
    let changed = false;
    for (const key of keys) {
      if (this.#overlays.has(key) || !this.#seen.has(key)) continue;
      const name = this.#names.get(key) ?? key;
      const disk = this.#files.read(name);
      if (disk === this.#seen.get(key)) continue;
      this.#seen.set(key, disk);
      this.#changed(key, name);
      // A package.json or a tsconfig decides what modules resolve to: it moves every view.
      if (key.endsWith('.json')) this.#environmentAt = this.#clock;
      changed = true;
    }
    // A manifest is read with the file system, outside the program: every analysis may hold its old text.
    for (const [file, stamp] of this.#manifests) {
      if (this.#files.read(file) === stamp) continue;
      this.#clock += 1;
      this.#allAt = this.#clock;
      this.#dirty = true;
      this.#invalidated('files', 'probe-manifest');
      changed = true;
      break;
    }
    return changed;
  }

  view(scope?: SessionScope): ProgramView {
    return this.#ask('session.view', () => {
      const program = this.#build();
      if (scope === undefined) return this.#viewOf('', program, `${this.#id}::${this.#clock}`, program);
      const start = this.#key(this.#absolute(scope.entry));
      const closure = this.#closureOf(program, start);
      return this.#viewOf(start, program, `${this.#id}:${start}:${this.#changeOf(program, closure)}`, this.#scopedProgram(program, closure));
    });
  }

  /**
   * The errors of the program, as `tsc` reports them: the options, then the syntax and, when the syntax is sound, the global and the
   * semantic ones. Warnings and suggestions are not errors.
   */
  #errorsOf(program: NativeSessionProgram, emitted: readonly NativeDiagnostic[]): EmitDiagnostic[] {
    const level: unknown = Reflect.get(this.#compiler.sync.DiagnosticCategory, 'Error');
    const syntactic = program.getSyntacticDiagnostics();
    const all = [
      ...program.getProgramDiagnostics(),
      ...syntactic,
      ...(syntactic.some((diagnostic) => diagnostic.category === level) ? [] : [...program.getGlobalDiagnostics(), ...program.getSemanticDiagnostics()]),
      ...emitted,
    ];
    return all
      .filter((diagnostic) => diagnostic.category === level)
      .map(({ fileName, startPosition, code, text }) => ({
        ...(fileName === undefined ? {} : { fileName: this.#key(fileName) }),
        ...(startPosition === undefined ? {} : { line: startPosition.line, character: startPosition.character }),
        code,
        text,
      }));
  }

  emit(sink: EmitSink): EmitOutcome {
    // Every question is asked before the first file: a process that dies while the sink writes changes nothing.
    const { output, diagnostics } = this.#ask('session.emit', () => {
      const program = this.#build();
      const emitted = program.emitToString();
      return { output: emitted, diagnostics: this.#errorsOf(program, emitted.diagnostics) };
    });
    for (const [fileName, { text, sourceFileName }] of output.outputFiles) {
      sink.writeFile(this.#key(fileName), text, sourceFileName === undefined ? undefined : [{ fileName: this.#key(sourceFileName) }]);
    }
    return { emitSkipped: output.emitSkipped, diagnostics };
  }

  dependenciesOf(fileName: string): readonly string[] {
    const start = this.#key(this.#absolute(fileName));
    const files = this.#ask('session.dependenciesOf', () => {
      const program = this.#build();
      return [...new Set([...this.#closureOf(program, start), ...this.#ambientRoots(program)])].filter((key) => key !== start);
    });
    // The manifests the analysis reads with the file system: a change of one must reach the bundler.
    for (const file of this.#manifests.keys()) files.push(path.resolve(file).replace(/\\/g, '/'));
    return [...new Set(files)];
  }

  /** The package.json owning a directory, or null. Memoized until the next build. */
  #owner(dir: string): string | null {
    const known = this.#packageJsonOf.get(dir);
    if (known !== undefined) return known;
    const candidate = path.posix.join(dir, 'package.json');
    const parent = path.posix.dirname(dir);
    const owner = this.#files.exists(candidate) ? candidate : parent === dir ? null : this.#owner(parent);
    this.#packageJsonOf.set(dir, owner);
    return owner;
  }

  /**
   * The analysis reads token manifests with the file system, outside the program. The text of a package.json that names one,
   * and of the manifest, is kept so `revalidate` can see an edit that no event announced.
   */
  #readManifests(program: NativeSessionProgram): void {
    this.#manifests.clear();
    this.#packageJsonOf.clear();
    const seen = new Set<string>();
    for (const name of program.getSourceFileNames()) {
      const key = this.#key(name);
      if (!isInstalledPath(key)) continue;
      const owner = this.#owner(path.posix.dirname(key));
      if (owner === null || seen.has(owner)) continue;
      seen.add(owner);
      const text = this.#files.read(owner);
      if (text === undefined || !text.includes('"neosyringe"')) continue;
      this.#manifests.set(owner, text);
      const manifest = manifestPathOf(owner, text);
      if (manifest !== undefined) this.#manifests.set(manifest, this.#files.read(manifest));
    }
  }

  /** The files a file imports, resolved by the program, and kept to the project: the ones under `node_modules` and the libs are left out. */
  #importsOf(program: NativeSessionProgram, key: string): readonly string[] {
    const known = this.#edges.get(key);
    if (known) return known;
    const found = new Set<string>();
    const file = program.getSourceFile(this.#names.get(key) ?? key);
    if (file) {
      const imports: unknown = Reflect.get(file, 'imports');
      for (const specifier of (imports ?? []) as Iterable<never>) {
        const resolved = program.getResolvedModuleFromModuleSpecifier(specifier, file.fileName)?.resolvedFileName;
        if (resolved === undefined) continue;
        const target = this.#key(resolved);
        const targetFile = program.getSourceFile(target);
        if (isInstalledPath(target) || !targetFile || program.isSourceFileDefaultLibrary(targetFile)) continue;
        this.#names.set(target, target);
        found.add(target);
      }
    }
    this.#edges.set(key, [...found]);
    return [...found];
  }

  /** The keys the entry reaches through the imports it resolved, itself first. */
  #closureOf(program: NativeSessionProgram, start: string): string[] {
    const seen = new Set<string>([start]);
    const queue = [start];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      for (const next of this.#importsOf(program, queue[cursor] as string)) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return queue;
  }

  /** The roots that are scripts, not modules: what they declare types every file, so a change of one moves every view. */
  #ambientRoots(program: NativeSessionProgram): readonly string[] {
    this.#ambient ??= [...this.#roots, ...this.#extraRoots].flatMap(([key, name]) => {
      const file: NativeFile | undefined = program.getSourceFile(name);
      return file !== undefined && Reflect.get(file, 'externalModuleIndicator') === undefined ? [key] : [];
    });
    return this.#ambient;
  }

  /** The highest tick of what the files of a view depend on: the environment, a rebuild of everything, the script roots, each file of the closure. */
  #changeOf(program: NativeSessionProgram, closure: readonly string[]): number {
    let change = Math.max(this.#environmentAt, this.#allAt);
    for (const key of [...closure, ...this.#ambientRoots(program)]) change = Math.max(change, this.#changedAt.get(key) ?? 0);
    return change;
  }

  /** The program seen through the closure: the checker and every root stay, the list of files is the closure. */
  #scopedProgram(program: NativeSessionProgram, closure: readonly string[]): NativeProgram & Pick<NativeSessionProgram, 'getResolvedModuleFromModuleSpecifier'> {
    const listed = new Set(closure);
    const names = program.getSourceFileNames().filter((name) => listed.has(this.#key(name)));
    return {
      getProject: () => program.getProject(),
      getSourceFile: (name) => program.getSourceFile(name),
      getSourceFileNames: () => names,
      isSourceFileDefaultLibrary: (file) => program.isSourceFileDefaultLibrary(file),
      // The build asks how an import resolves, from the node of the import: a scope does not change what resolves.
      getResolvedModuleFromModuleSpecifier: (specifier, fileName) => program.getResolvedModuleFromModuleSpecifier(specifier, fileName),
      getSemanticDiagnostics: (fileName) => program.getSemanticDiagnostics(fileName),
      getCompilerOptions: () => program.getCompilerOptions(),
    };
  }

  #viewOf(scope: string, program: NativeSessionProgram, revision: string, shown: NativeProgram): ProgramView {
    const known = this.#views.get(scope);
    if (known && known.program === program && known.revision === revision) return known.view;
    const whole = shown === program ? undefined : () => program.getSourceFileNames();
    const view = createView(this.#compiler, shown, revision, undefined, { died: this.#died, whole });
    this.#views.set(scope, { program, revision, view });
    return view;
  }

  carry(): { overlays: [string, string][]; roots: string[] } {
    this.#assertOpen();
    return {
      overlays: [...this.#overlays].map(([key, text]) => [this.#names.get(key) ?? key, text]),
      roots: [...this.#extraRoots.values()],
    };
  }

  stats(): SessionStats {
    this.#assertOpen();
    return {
      programsBuilt: this.#programsBuilt,
      sourcesParsed: 0,
      sourcesReused: 0,
      overlays: this.#overlays.size,
      invalidations: [...this.#invalidations.values()].map((item) => ({ ...item })),
    };
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const { view } of this.#views.values()) view.close();
    this.#views.clear();
    this.#overlays.clear();
    this.#seen.clear();
    this.#program = undefined;
    const snapshot = this.#snapshot;
    this.#snapshot = undefined;
    // The process ends whatever the snapshot says: a snapshot that cannot be disposed must not keep the process alive.
    try {
      unlessGone(() => snapshot?.dispose());
    } finally {
      unlessGone(() => this.#exits.close(this.#api));
    }
  }
}

/** Opens a session of the 7.1 compiler on the project a `readProject` gave. */
export function openNativeSession(
  compiler: NativeCompiler,
  exits: ProcessExits,
  project: { options: unknown; fileNames: readonly string[]; root: string },
  files?: SourceFiles,
  extra: SessionOptions = {},
): EmittingSession & { readonly pid: number } {
  return new NativeSession(compiler, project, files, extra, exits);
}
