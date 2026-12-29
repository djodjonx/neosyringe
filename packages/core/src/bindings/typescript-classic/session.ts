import * as path from 'node:path';
import type * as ts from 'typescript';
import { diskFiles } from '../../app/diskFiles';
import {
  CompilerSessionClosedError,
  type CompilerSession,
  type ProgramView,
  type SessionOptions,
  type SessionScope,
  type SessionStats,
  type SourceFiles,
  type SourceStore,
} from '../../compiler';
import { linkedSourcePath } from '../../model/linkedSource';
import { cachedFileExists, cachedText, isCacheName } from '../../model/mappedFiles';
import { defaultLibDirectory } from './defaultLib';
import { graphOf } from './denoProject';
import { FileStamps } from './fileStamps';
import { resolveLiterals, resolveName } from './resolution';
import { createView } from './view';
import type { Compiler } from './types';

interface Held {
  file: string;
  text: string;
  parseKey: string;
  source: ts.SourceFile;
}

type ParseOptions = ts.ScriptTarget | ts.CreateSourceFileOptions;

interface Invalidation {
  kind: 'files' | 'environment';
  reason: string;
  count: number;
}

/** What decides the shape of a parsed SourceFile. The options object itself holds a function, which JSON drops. */
function parseKeyOf(options: ParseOptions): string {
  if (typeof options === 'number') return JSON.stringify({ languageVersion: options });
  return JSON.stringify({
    languageVersion: options.languageVersion,
    impliedNodeFormat: options.impliedNodeFormat,
    jsDocParsingMode: options.jsDocParsingMode,
  });
}

function parsedAs(source: ts.SourceFile, options: ParseOptions): boolean {
  const languageVersion = typeof options === 'number' ? options : options.languageVersion;
  const format = typeof options === 'number' ? undefined : options.impliedNodeFormat;
  return source.languageVersion === languageVersion && source.impliedNodeFormat === format;
}

function isDeclarationName(file: string): boolean {
  return file.endsWith('.d.ts') || file.endsWith('.d.mts') || file.endsWith('.d.cts');
}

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

/**
 * An import that names a source file of a linked package (`workspace:*`) gives the file at its real path, as the bundler names the
 * module it inlines: one SourceFile and one type for each class, whichever link leads to it. Not when the bundler keeps the links:
 * it names the module by the link, and a generated import of the real path would be a second copy of each class.
 */
function followSource(
  answer: ts.ResolvedModuleWithFailedLookupLocations,
  realpath: ts.CompilerHost['realpath'],
): ts.ResolvedModuleWithFailedLookupLocations {
  const { resolvedModule } = answer;
  if (resolvedModule === undefined || realpath === undefined) return answer;
  const real = linkedSourcePath(resolvedModule.resolvedFileName, realpath);
  return real === undefined ? answer : { ...answer, resolvedModule: { ...resolvedModule, resolvedFileName: real } };
}

let opened = 0;

/**
 * The session of the classic compiler. It owns the text the bundler transformed (overlays), the parsed SourceFiles, and the one
 * Program built from every root, which the next one is built on (`oldProgram`).
 */
class ClassicSession implements CompilerSession {
  closed = false;
  readonly #compiler: Compiler;
  readonly #cwd: string;
  readonly #options: ts.CompilerOptions;
  readonly #id: string;
  readonly #readFile: (file: string) => string | undefined;
  readonly #fileExists: (file: string) => boolean;
  readonly #declarations: SourceStore | undefined;
  readonly #store: SourceStore | undefined;
  readonly #onParse: ((file: string) => void) | undefined;
  readonly #libDirectory: string;
  readonly #overlays = new Map<string, string>();
  readonly #names = new Map<string, string>();
  readonly #sources = new Map<string, Held>();
  /** Resolved project imports per file: the closure the freshness probe walks. */
  readonly #edges = new Map<string, Set<string>>();
  /** What a resolution names with no edge to it: who imports such a file is not known. */
  readonly #unfollowed = new Set<string>();
  readonly #dirty = new Set<string>();
  /** package.json and token manifests that carry a `neosyringe` key, with the text read at the last build. */
  readonly #manifests = new Map<string, string | undefined>();
  readonly #packageJsonOf = new Map<string, string | null>();
  /**
   * Project declaration files the program read, by key: the ones `revalidate` compares with the disk. Lib files are not in it.
   * The stamp is the text of the SourceFile this session holds, not the one the shared store holds now.
   */
  readonly #declared = new Map<string, { file: string; stamp: string }>();
  readonly #invalidations = new Map<string, Invalidation>();
  /** The clock of the session: every change takes the next tick. A tick is stored where it happened, per file or for all. */
  #clock = 0;
  readonly #changedAt = new Map<string, number>();
  #environmentAt = 0;
  #allAt = 0;
  #roots = new Map<string, string>();
  readonly #extraRoots = new Map<string, string>();
  #ambientRoots: string[] = [];
  #program: ts.Program | undefined;
  readonly #stamps = new FileStamps();
  /** Every file of the current program, and what gives the stamp of each. */
  #every: readonly ts.SourceFile[] = [];
  #stampOf: ((file: object) => object) | undefined;
  /** The views of the current program, one per scope (`''` for none): the same revision gives the same object. */
  readonly #views = new Map<string, { program: ts.Program; revision: string; view: ProgramView }>();
  #builtClock = -1;
  #allDirty = false;
  #environmentDirty = false;
  readonly #keepsLinks: boolean;
  #programsBuilt = 0;
  #parsed = 0;
  #reused = 0;

  constructor(
    compiler: Compiler,
    project: { options: unknown; fileNames: readonly string[]; root: string },
    files: SourceFiles | undefined,
    extra: SessionOptions,
  ) {
    this.#compiler = compiler;
    this.#cwd = extra.cwd ?? project.root;
    this.#options = project.options as ts.CompilerOptions;
    opened += 1;
    this.#id = `s${opened}`;
    // The disk is read as the compiler reads it (byte order marks, encodings). Another source of files is read as given.
    if (files === undefined || files === diskFiles) {
      this.#readFile = (file) => compiler.sys.readFile(file) ?? cachedText(file);
      this.#fileExists = (file) => compiler.sys.fileExists(file) || cachedFileExists(file);
    } else {
      this.#readFile = (file) => files.read(file);
      this.#fileExists = (file) => files.exists(file);
    }
    this.#declarations = extra.declarations;
    this.#store = extra.sources;
    this.#onParse = extra.onParse;
    this.#keepsLinks = extra.keepsLinks === true;
    this.#libDirectory = defaultLibDirectory(compiler, this.#options);
    this.#roots = this.#rootMap(project.fileNames);
  }

  #key(file: string): string {
    const absolute = path.resolve(this.#cwd, file).replace(/\\/g, '/');
    return this.#compiler.sys.useCaseSensitiveFileNames ? absolute : absolute.toLowerCase();
  }

  /** The name a root keeps in the program: as given, with `/`. The SourceFile and its graphs are named by it. */
  #display(file: string): string {
    return file.replace(/\\/g, '/');
  }

  #rootMap(files: readonly string[]): Map<string, string> {
    const roots = new Map<string, string>();
    for (const file of files) roots.set(this.#key(file), this.#display(file));
    return roots;
  }

  #readDisk(file: string): string | undefined {
    return this.#readFile(path.resolve(this.#cwd, file));
  }

  #assertOpen(): void {
    if (this.closed) throw new CompilerSessionClosedError();
  }

  #touch(key: string): void {
    this.#dirty.add(key);
    this.#clock += 1;
    this.#changedAt.set(key, this.#clock);
  }

  #log(kind: 'files' | 'environment', reason: string): void {
    const id = `${kind}:${reason}`;
    const known = this.#invalidations.get(id);
    if (known) known.count += 1;
    else this.#invalidations.set(id, { kind, reason, count: 1 });
  }

  has(file: string): boolean {
    const key = this.#key(file);
    return this.#overlays.has(key) || this.#sources.has(key) || this.#roots.has(key) || this.#extraRoots.has(key);
  }

  /**
   * Records the text of a file as the bundler transformed it. A text equal to the one on disk is no
   * overlay: the file is read from disk, and a build of N files does not make N revisions.
   */
  update(file: string, text: string): void {
    this.#assertOpen();
    const key = this.#key(file);
    const disk = this.#readDisk(file);
    const hadOverlay = this.#overlays.has(key);
    const held = this.#sources.get(key)?.text;
    if (text === disk) {
      this.#overlays.delete(key);
      this.#names.delete(key);
      if (hadOverlay || (held !== undefined && held !== text)) this.#touch(key);
      return;
    }
    if (this.#overlays.get(key) === text) return;
    this.#overlays.set(key, text);
    this.#names.set(key, this.#display(file));
    this.#touch(key);
  }

  addRoot(file: string): void {
    this.#assertOpen();
    const key = this.#key(file);
    if (this.#roots.has(key) || this.#extraRoots.has(key)) return;
    this.#extraRoots.set(key, this.#display(file));
    // A file the program already holds (imported by a root) changes nothing in it by becoming a root. Only the view of the
    // whole program sees a new root: the view of a scope holds the files its entry reaches.
    if (!this.#sources.has(key)) this.#clock += 1;
  }

  remove(file: string): void {
    this.#assertOpen();
    const key = this.#key(file);
    this.#overlays.delete(key);
    this.#names.delete(key);
    this.#sources.delete(key);
    this.#edges.delete(key);
    this.#extraRoots.delete(key);
    this.#roots.delete(key);
    this.invalidateEnvironment('delete');
  }

  forget(file: string): void {
    this.#assertOpen();
    const key = this.#key(file);
    if (this.#overlays.delete(key)) {
      this.#names.delete(key);
      this.#touch(key);
    }
  }

  setRoots(roots: readonly string[]): void {
    this.#assertOpen();
    const next = this.#rootMap(roots);
    const same = next.size === this.#roots.size && [...next.keys()].every((key) => this.#roots.has(key));
    if (same) return;
    this.#roots = next;
    this.invalidateEnvironment('roots');
  }

  invalidateFiles(files?: readonly string[], reason = 'update'): void {
    this.#assertOpen();
    this.#clock += 1;
    if (files === undefined) {
      this.#allDirty = true;
      this.#allAt = this.#clock;
    } else {
      for (const file of files) {
        const key = this.#key(file);
        this.#dirty.add(key);
        this.#changedAt.set(key, this.#clock);
      }
    }
    this.#log('files', reason);
  }

  /** Every text is read again and the old Program is not reused: its resolutions would be kept for unchanged files. */
  invalidateEnvironment(reason: string): void {
    this.#assertOpen();
    this.#allDirty = true;
    this.#environmentDirty = true;
    this.#packageJsonOf.clear();
    this.#clock += 1;
    this.#environmentAt = this.#clock;
    this.#log('environment', reason);
  }

  /** The keys the walk starts from: the entry and the script roots, or every file held when the entry is not known yet. */
  #startOf(entry: string | undefined): string[] {
    const start = entry === undefined ? undefined : this.#key(entry);
    return start !== undefined && this.#sources.has(start) ? [start, ...this.#ambientRoots] : [...this.#sources.keys(), ...this.#declared.keys()];
  }

  revalidate(entry?: string): boolean {
    this.#assertOpen();
    // Nothing is held, or a rebuild already reads every file again: there is nothing new to learn.
    if (!this.#program || this.#allDirty) return false;
    const changed: string[] = [];
    let deleted = false;
    const seen = new Set<string>();
    const queue = this.#startOf(entry);
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const key = queue[cursor];
      if (seen.has(key)) continue;
      seen.add(key);
      for (const next of this.#edges.get(key) ?? []) queue.push(next);
      if (this.#overlays.has(key) || this.#dirty.has(key)) continue;
      const held = this.#sources.get(key);
      // A project declaration file lives in the declaration store: this session's stamp is the text it was parsed from.
      const declared = held ? undefined : this.#declared.get(key);
      const file = held?.file ?? declared?.file;
      if (file === undefined) continue;
      const known = held ? held.text : declared?.stamp;
      if (known === undefined) continue;
      const disk = this.#readDisk(file);
      if (disk === undefined) deleted = true;
      else if (disk !== known) changed.push(file);
    }
    let manifest = false;
    for (const [file, stamp] of this.#manifests) {
      if (this.#readFile(file) !== stamp) manifest = true;
    }
    if (deleted) this.invalidateEnvironment('probe-delete');
    else if (changed.length > 0 || manifest) {
      this.invalidateFiles(changed, manifest ? 'probe-manifest' : 'probe');
      // A manifest is read with the file system, outside the program: every analysis may hold its old text.
      if (manifest) this.#allAt = this.#clock;
    }
    return deleted || changed.length > 0 || manifest;
  }

  dependenciesOf(entry: string): string[] {
    this.#assertOpen();
    const files = new Set<string>();
    const seen = new Set<string>();
    const start = this.#key(entry);
    const queue = this.#startOf(entry);
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      const key = queue[cursor];
      if (seen.has(key)) continue;
      seen.add(key);
      for (const imported of this.#edges.get(key) ?? []) queue.push(imported);
      if (key === start) continue;
      const held = this.#sources.get(key);
      const declared = held ? undefined : this.#declared.get(key);
      const file = held?.file ?? declared?.file;
      if (file !== undefined) files.add(path.resolve(this.#cwd, file).replace(/\\/g, '/'));
    }
    for (const file of this.#manifests.keys()) files.add(path.resolve(file).replace(/\\/g, '/'));
    // A file of a runtime cache has no name a watcher can open.
    return [...files].filter((file) => !isCacheName(file));
  }

  carry(): { overlays: [string, string][]; roots: string[] } {
    const overlays: [string, string][] = [];
    for (const [key, text] of this.#overlays) overlays.push([this.#names.get(key) ?? key, text]);
    return { overlays, roots: [...this.#extraRoots.values()] };
  }

  /** The Program of the current clock: built from every root, with every overlay. Same clock, same object. */
  #snapshot(): ts.Program {
    if (this.#program && this.#builtClock === this.#clock) return this.#program;
    const compiler = this.#compiler;
    const host = compiler.createCompilerHost(this.#options, true);
    // No `realpath`: a package linked into node_modules keeps its node_modules path, which is what the token
    // boundary and the package origin key on. The source files of a linked package are the exception (`followSource`).
    const { realpath } = host;
    delete host.realpath;
    const followed = this.#keepsLinks ? undefined : realpath;
    const accessed = new Set<string>();
    const oldProgram = this.#environmentDirty ? undefined : this.#program;
    if (oldProgram === undefined) {
      this.#edges.clear();
      this.#unfollowed.clear();
    }
    host.getCurrentDirectory = () => this.#cwd;
    host.readFile = (file) => this.#overlays.get(this.#key(file)) ?? this.#readDisk(file);
    host.fileExists = (file) => this.#overlays.has(this.#key(file)) || this.#fileExists(path.resolve(this.#cwd, file));
    host.getSourceFile = (file, languageVersionOrOptions, _onError, shouldCreateNewSourceFile) => {
      accessed.add(this.#key(file));
      return this.#sourceFor(file, languageVersionOrOptions, shouldCreateNewSourceFile === true);
    };
    const cache = compiler.createModuleResolutionCache(this.#cwd, (file) => host.getCanonicalFileName(file), this.#options);
    const graph = graphOf(this.#options);
    resolveLiterals(
      compiler,
      host,
      (text, { fileName, mode, redirected, options }) =>
        graph === undefined
          ? followSource(resolveName(compiler, text, fileName, { options, host, cache, redirected, mode }), followed)
          : graph.resolve(text, fileName, options, { mode, host }),
      (fileName, results) => this.#recordEdges(fileName, results),
    );
    const program = compiler.createProgram({
      rootNames: [...this.#roots.values(), ...this.#extraRoots.values()],
      options: this.#options,
      host,
      oldProgram,
    });
    for (const key of this.#sources.keys()) if (!accessed.has(key)) this.#sources.delete(key);
    for (const key of this.#edges.keys()) if (!accessed.has(key)) this.#edges.delete(key);
    for (const key of this.#declared.keys()) if (!accessed.has(key)) this.#declared.delete(key);
    // One session reads the store (esbuild has one environment): what its Program no longer holds goes.
    if (this.#store) for (const key of this.#store.keys()) if (!accessed.has(key)) this.#store.delete(key);
    this.#program = program;
    this.#every = program.getSourceFiles();
    this.#builtClock = this.#clock;
    this.#dirty.clear();
    this.#allDirty = false;
    this.#environmentDirty = false;
    this.#programsBuilt += 1;
    this.#ambientRoots = [...this.#roots.keys(), ...this.#extraRoots.keys()].filter((key) => {
      const source = this.#sources.get(key)?.source ?? this.#declaredSource(key);
      return source !== undefined && this.#isScript(source);
    });
    this.#stampOf = this.#readStamps(oldProgram === undefined);
    this.#readManifests(program);
    return program;
  }

  #isScript(source: ts.SourceFile): boolean {
    return !this.#compiler.isExternalModule(source);
  }

  #readStamps(rebuilt: boolean): (file: object) => object {
    const keys = new Map<ts.SourceFile, string>();
    for (const [key, { source }] of this.#sources) keys.set(source, key);
    for (const key of this.#declared.keys()) {
      const source = this.#declaredSource(key);
      if (source) keys.set(source, key);
    }
    // A program records the augmentations of a file in a list its declared API leaves out: a file without that list counts.
    const typesEveryFile = (source: ts.SourceFile): boolean =>
      this.#isScript(source) || (source as ts.SourceFile & { moduleAugmentations?: readonly unknown[] }).moduleAugmentations?.length !== 0;
    return this.#stamps.read({ every: this.#every, keys, edges: this.#edges, unfollowed: this.#unfollowed, typesEveryFile, rebuilt });
  }

  view(scope?: SessionScope): ProgramView {
    this.#assertOpen();
    const program = this.#snapshot();
    if (scope === undefined) return this.#viewOf('', program, `${this.#id}::${this.#clock}`, program);
    const start = this.#key(scope.entry);
    const closure = this.#closureOf(start);
    const { shown, whole } = this.#scopedProgram(program, closure);
    return this.#viewOf(start, program, `${this.#id}:${start}:${this.#changeOf(closure)}`, shown, whole);
  }

  /** The keys the entry reaches through the imports it resolved, itself first. */
  #closureOf(start: string): string[] {
    const seen = new Set<string>([start]);
    const queue = [start];
    for (let cursor = 0; cursor < queue.length; cursor += 1) {
      for (const next of this.#edges.get(queue[cursor]) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return queue;
  }

  /**
   * The highest tick of what the files of a view depend on: the environment, a build that reads every file again, the script
   * roots (they type every file), and each file of the closure. A file outside the closure moves none of them.
   */
  #changeOf(closure: readonly string[]): number {
    let change = Math.max(this.#environmentAt, this.#allAt);
    for (const key of [...closure, ...this.#ambientRoots]) change = Math.max(change, this.#changedAt.get(key) ?? 0);
    return change;
  }

  /** The Program seen through the closure: the type checker and every root stay, `getSourceFiles` lists the closure. Declarations are left out. */
  #scopedProgram(program: ts.Program, closure: readonly string[]): { shown: ts.Program; whole: () => readonly ts.SourceFile[] } {
    const listed = new Set<ts.SourceFile>();
    for (const key of closure) {
      const source = this.#sources.get(key)?.source;
      if (source) listed.add(source);
    }
    const every = this.#every;
    const files = every.filter((source) => listed.has(source));
    return { shown: { ...program, getSourceFiles: () => files }, whole: () => every };
  }

  #viewOf(scope: string, program: ts.Program, revision: string, shown: ts.Program, whole?: () => readonly ts.SourceFile[]): ProgramView {
    const known = this.#views.get(scope);
    if (known && known.program === program && known.revision === revision) return known.view;
    const view = createView(this.#compiler, shown, revision, graphOf(this.#options), { whole, stampOf: this.#stampOf });
    this.#views.set(scope, { program, revision, view });
    return view;
  }

  stats(): SessionStats {
    return {
      programsBuilt: this.#programsBuilt,
      sourcesParsed: this.#parsed,
      sourcesReused: this.#reused,
      overlays: this.#overlays.size,
      invalidations: [...this.#invalidations.values()].map((item) => ({ ...item })),
    };
  }

  close(): void {
    this.closed = true;
    for (const { view } of this.#views.values()) view.close();
    this.#views.clear();
    this.#program = undefined;
    this.#stamps.clear();
    this.#every = [];
    this.#stampOf = undefined;
    this.#builtClock = -1;
    this.#overlays.clear();
    this.#names.clear();
    this.#sources.clear();
    this.#edges.clear();
    this.#unfollowed.clear();
    this.#dirty.clear();
    this.#changedAt.clear();
    this.#manifests.clear();
    this.#packageJsonOf.clear();
    this.#declared.clear();
    this.#roots = new Map();
    this.#extraRoots.clear();
    this.#ambientRoots = [];
  }

  #declaredSource(key: string): ts.SourceFile | undefined {
    const file = this.#declared.get(key)?.file;
    return file === undefined ? undefined : (this.#declarations?.get(file)?.source as ts.SourceFile | undefined);
  }

  #isLibFile(file: string): boolean {
    return this.#libDirectory.length > 0 && file.replace(/\\/g, '/').startsWith(`${this.#libDirectory}/`);
  }

  #isDeclarationFile(file: string): boolean {
    return isDeclarationName(file) || this.#isLibFile(file);
  }

  #sourceFor(file: string, options: ParseOptions, fresh: boolean): ts.SourceFile | undefined {
    const key = this.#key(file);
    const overlay = this.#overlays.get(key);
    if (overlay === undefined && this.#declarations && this.#isDeclarationFile(file)) {
      return this.#declarationFor(file, key, options);
    }
    const held = this.#sources.get(key);
    let text: string | undefined;
    if (overlay !== undefined) text = overlay;
    else if (held && !this.#allDirty && !this.#dirty.has(key)) text = held.text;
    else text = this.#readDisk(file);
    if (text === undefined) {
      this.#sources.delete(key);
      this.#store?.delete(key);
      return undefined;
    }
    const parseKey = parseKeyOf(options);
    if (held && !fresh && held.text === text && held.parseKey === parseKey) {
      this.#reused += 1;
      return held.source;
    }
    // A file of an earlier session of this plugin instance, parsed from this very text: no parse.
    const kept = fresh ? undefined : this.#store?.get(key);
    if (kept && kept.stamp === text && (kept.source as ts.SourceFile).fileName === file && parsedAs(kept.source as ts.SourceFile, options)) {
      const source = kept.source as ts.SourceFile;
      this.#sources.set(key, { file, text, parseKey, source });
      this.#edges.delete(key);
      this.#reused += 1;
      return source;
    }
    const source = this.#compiler.createSourceFile(file, text, options, true);
    this.#sources.set(key, { file, text, parseKey, source });
    this.#store?.set(key, { stamp: text, source });
    this.#edges.delete(key);
    this.#parsed += 1;
    this.#onParse?.(file);
    return source;
  }

  #declarationFor(file: string, key: string, options: ParseOptions): ts.SourceFile | undefined {
    const store = this.#declarations;
    if (!store) return undefined;
    // A declaration file of the project, not of a package or of the compiler itself, is probed by `revalidate`.
    const probed = !this.#isLibFile(file) && !file.replace(/\\/g, '/').includes('/node_modules/');
    const hold = (stamp: string): void => {
      if (probed) this.#declared.set(key, { file, stamp });
    };
    const cached = store.get(file);
    const cachedSource = cached?.source as ts.SourceFile | undefined;
    if (cached && cachedSource && !this.#allDirty && !this.#dirty.has(key) && parsedAs(cachedSource, options)) {
      this.#reused += 1;
      hold(cached.stamp);
      return cachedSource;
    }
    const text = this.#readDisk(file);
    if (text === undefined) {
      store.delete(file);
      this.#declared.delete(key);
      return undefined;
    }
    if (cached && cachedSource && cached.stamp === text && parsedAs(cachedSource, options)) {
      this.#reused += 1;
      hold(text);
      return cachedSource;
    }
    const source = this.#compiler.createSourceFile(file, text, options, true);
    store.set(file, { stamp: text, source });
    hold(text);
    this.#parsed += 1;
    return source;
  }

  #recordEdges(containingFile: string, results: readonly ts.ResolvedModuleWithFailedLookupLocations[]): void {
    const key = this.#key(containingFile);
    const edges = this.#edges.get(key) ?? new Set<string>();
    const { Extension } = this.#compiler;
    for (const result of results) {
      const resolved = result.resolvedModule;
      if (!resolved) continue;
      const name = resolved.resolvedFileName;
      // The declarations of a package are not project text. Its TypeScript source is: a workspace package, or a
      // container shared as source, is read and analysed like any file the entry imports.
      const isSource = resolved.extension === Extension.Ts || resolved.extension === Extension.Tsx || (/\.[cm]ts$/.test(name) && !isDeclarationName(name));
      const skipped = (resolved.isExternalLibraryImport && !isSource) || (this.#isDeclarationFile(name) && name.includes('/node_modules/'));
      (skipped ? this.#unfollowed : edges).add(this.#key(name));
    }
    this.#edges.set(key, edges);
  }

  /** The package.json owning a directory, or null. Memoized until the environment changes. */
  #owner(dir: string): string | null {
    const known = this.#packageJsonOf.get(dir);
    if (known !== undefined) return known;
    const candidate = path.posix.join(dir, 'package.json');
    const parent = path.posix.dirname(dir);
    const owner = this.#fileExists(candidate) ? candidate : parent === dir ? null : this.#owner(parent);
    this.#packageJsonOf.set(dir, owner);
    return owner;
  }

  /**
   * The analysis reads token manifests with the file system, outside the Program. The text of a package.json
   * that names one, and of the manifest, is kept so `revalidate` can see an edit that no event announced.
   */
  #readManifests(program: ts.Program): void {
    this.#manifests.clear();
    const seen = new Set<string>();
    for (const source of program.getSourceFiles()) {
      const name = source.fileName.replace(/\\/g, '/');
      if (!name.includes('/node_modules/')) continue;
      const owner = this.#owner(path.posix.dirname(name));
      if (owner === null || seen.has(owner)) continue;
      seen.add(owner);
      const text = this.#readFile(owner);
      if (text === undefined || !text.includes('"neosyringe"')) continue;
      this.#manifests.set(owner, text);
      const manifest = manifestPathOf(owner, text);
      if (manifest !== undefined) this.#manifests.set(manifest, this.#readFile(manifest));
    }
  }
}

/** A session of the classic compiler over the project. The caller closes it. */
export function openClassicSession(
  compiler: Compiler,
  project: { options: unknown; fileNames: readonly string[]; root: string },
  files: SourceFiles | undefined,
  extra: SessionOptions = {},
): CompilerSession {
  return new ClassicSession(compiler, project, files, extra);
}
