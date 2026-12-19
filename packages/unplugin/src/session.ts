import * as path from 'node:path';
import * as ts from 'typescript';
import { Analyzer, CollisionRegistry, UnsupportedContainerShapeError, formatUnsupportedMarker, projectReferencesMessage, referenceListing, reservedNamesOf, resolveNeoMarker, resolveProjectConfig, stableSeverityOf, unresolvedMarkerCall } from '@djodjonx/neosyringe-core/analyzer';
import type { AnalysisContext, AnalysisError, DependencyGraph, DependencyNode, SourceOrigin, SourceRewrite } from '@djodjonx/neosyringe-core/analyzer';
import { TSContext, diskFiles, optionsFingerprint, programOf, type CompilerSession, type ParsedFile, type ProgramView, type SessionOptions } from '@djodjonx/neosyringe-core/context';
import { Generator, GraphValidator, ModuleHelpers, NamePool, snapshotOfFiles, type GraphValidationError, type Snapshot } from '@djodjonx/neosyringe-core/generator';
import { serializeGraph } from '@djodjonx/neosyringe-ui/serialize';
import type { SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import {
  canonicalPath,
  cloneGraph,
  configChainTexts,
  graphsForProgram,
  noteFileParsed,
  releaseGraphCache,
} from './analysisCache';
import { classifyWatchChange, isEnvironmentFile, type RevisionCache, type WatchEvent } from './invalidation';
import { collectDefinePartialConfigPureEdits, collectUseSiteEdits, type SourceEdit, type UsedTokenEntry } from './useInterfaceTransform';
import type { FoldedLayout } from './foldedMap';
import { applyMappedEdits, assertNoOverlappingContainerEdits, type MappedEdit, type MapSource } from './text/edits';
import { copiesToSegments, siblingSourceName, type MappedCopy, type SessionSourceMap } from './text/mappings';
import { programFileName } from './moduleId';
import { bindingOf } from './compilerBinding';
import { callsCanReachNeoSyringe, type FilterMemo } from './markerUtils';
import { isResolutionUsageError } from './buildEndUsages';
import { buildErrorOf } from './buildErrors';

// The text, module id and emitted map helpers live in their own modules; this file keeps every name it exported.
export { applyMappedEdits, assertNoOverlappingContainerEdits } from './text/edits';
export type { MapSource } from './text/edits';
export { copiesToSegments, siblingSourceName } from './text/mappings';
export type { MappedCopy, SessionSourceMap } from './text/mappings';
export {
  isContentQuery,
  moduleExtension,
  normalizeModuleId,
  plainJavaScriptExtension,
  programFileName,
  refusedScriptExtension,
  shouldTransformId,
} from './moduleId';
export { rewriteEmittedOutput } from './emittedMap';
export type { SessionFileMap } from './emittedMap';

export interface ResolvedSessionConfig {
  root: string;
  options: ts.CompilerOptions;
  configPath: string;
  /** Text of the tsconfig and its extends chain. */
  contentStamp?: string;
  /** Every root the tsconfig lists (`include`, `files`): the roots of the project session. */
  fileNames?: readonly string[];
  /** `optionsFingerprint(options)`, computed once per resolution. */
  fingerprint?: string;
  /** Absolute paths of `references`. Empty when the tsconfig lists none. The session analyses the root project only. */
  references: readonly string[];
}

/** A lib or declaration SourceFile kept by a plugin instance. The stamp is the file text it was parsed from. */
export type DeclarationStore = Map<string, { stamp: string; source: ts.SourceFile }>;

export interface SessionState {
  /** Part of the state handle that tests read. The plugin branch parses through the project session, not through this map. */
  cachedSources: Map<string, { stamp: string; source: ts.SourceFile }>;
  registeredTokens: Set<string>;
  usedTokens: Map<string, UsedTokenEntry>;
  generatedContainerVars: Set<string>;
  devtoolsGraphs: Map<string, SerializableGraph>;
  resolved?: ResolvedSessionConfig;
  graphs?: DependencyGraph[];
  /**
   * The revision of the host program `graphs` were extracted from. A host program is immutable: the same revision is the same
   * files, and the graphs of the first extraction are copied for the next file.
   */
  graphRevision?: string;
  /** The entry of each analysis a plugin transform ran, in order. A test reads which files a change re-analysed. */
  analysedEntries?: string[];
  /** Sessions this plugin instance opened and has not closed. */
  openSessions?: number;
  /** Project sources parsed on a cache miss. Not a package export. */
  filesParsed: number;
  /**
   * Graphs of the transformed file, counted once per transform. A host-program transform counts the graphs
   * extractAll produced. `analysesBuilt` counts the analyses themselves.
   */
  graphsBuilt: number;
  /**
   * Analyses that ran. A plugin transform analyses the files its own file imports (`ProjectSession.scoped`): one
   * analysis per file and Program. The same file transformed again on the same Program adds nothing.
   */
  analysesBuilt?: number;
  /** Containers those analyses collected, added up. */
  containersAnalysed?: number;
  /** Parses the import filter did. A module is counted again when its text changes. */
  filterParses?: number;
  /** Modules the import filter already parsed for this plugin instance. Cleared when the session closes. */
  filterMemo?: FilterMemo;
  /** Lib and declaration SourceFiles for this plugin instance only. */
  declarationSources: Map<string, { stamp: string; source: ts.SourceFile }>;
  /**
   * The project SourceFiles that outlive a session. Only a bundler that rebuilds on one instance with no end-of-build hook
   * of its own (esbuild) has it: the session of each rebuild finds the SourceFile of a file whose text did not change.
   * Another bundler leaves it unset and frees its sources with the session.
   */
  projectSources?: DeclarationStore;
  /** One identity registry for every container generated by this session. */
  collisions?: CollisionRegistry;
  /** The session of the last transform. The sessions of every environment are in `projects`. */
  project?: CompilerSession;
  /** Identity of `project`: tsconfig path, options fingerprint, bundler environment. */
  projectKey?: string;
  /**
   * One incremental session per bundler environment (Vite 6+ `client`, `ssr`, ...; `''` when the bundler names none),
   * each with its own overlays, Program and roots. Environments interleave their transforms on one plugin instance.
   */
  projects?: Map<string, ProjectSlot>;
  /** Texts the bundler transformed before the session existed, kept only when they differ from the disk. No environment name. */
  pendingOverlays?: Map<string, string>;
  /** The same, for the environments the bundler names. */
  environmentOverlays?: Map<string, Map<string, string>>;
  /** The graphs of the last transformed file's analysis, valid for its analysis Program only. */
  snapshotCache?: RevisionCache<DependencyGraph[]>;
  /** The notice about tsconfig `references` was shown for this plugin instance. */
  referencesNoticed?: boolean;
  /**
   * Replaces the artifact hash. Tests use it to put two descriptors on one key.
   * Production leaves it unset.
   */
  artifactHash?: (descriptor: string) => string;
}

/** The session of one environment, and what the plugin remembers about how it was opened. */
export interface ProjectSlot {
  /** `projectKeyOf`: tsconfig path, options fingerprint, environment. Another key replaces the session. */
  key: string;
  session: CompilerSession;
  /** The resolved config the roots of `session` were last taken from. */
  config: ResolvedSessionConfig;
}

/** Test and bench handle for the SessionState closed over by one plugin instance. */
export const sessionStateKey: unique symbol = Symbol('neoSyringe.sessionState');

export interface SessionInput {
  code: string;
  id: string;
  project?: string;
  cwd: string;
  emitDebugHelpers: boolean;
  testOverrides: boolean;
  /** The optional production observation (topic 22). Absent: off. */
  observation?: boolean;
  devtools: boolean;
  state: SessionState;
  errorPrefix: string;
  /** Bundler environment name (Vite 6+ `this.environment.name`). Two environments never share a session, an overlay or a root. */
  environment?: string;
  /** Where a notice goes. Absent: `console.warn`. */
  warn?: (message: string) => void;
  hostProgram?: ts.Program;
  hostSource?: ts.SourceFile;
  /** ts-patch Program only: an interface or property id is written as a typed expression, not a bare string. */
  typedTokens?: boolean;
  /** Rollup and Vite builds: the map carries ONE source, the sources of other files are folded into it (`foldedMap.ts`). */
  foldSources?: boolean;
  /** The SourceFile `transform` already parsed. The import filter does not parse this file again. */
  filterSource?: ParsedFile;
}

export interface SessionOutput {
  code: string;
  map: SessionSourceMap | null;
  /** Set when the sources of a copied factory were folded into the map: where each one sits, to restore it in the chunk map. */
  folded?: FoldedLayout;
}

/** Excludes TS18003 (no input files). Joins the remaining diagnostic messages. */
export function blockingConfigMessage(
  diagnostics: readonly ts.Diagnostic[],
  tsInstance: typeof ts,
): string | undefined {
  const blocking = diagnostics.filter((diagnostic) => diagnostic.code !== 18003);
  if (blocking.length === 0) return undefined;
  return blocking
    .map((diagnostic) => tsInstance.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    .join('\n  ');
}

function resolveCached(input: SessionInput): ResolvedSessionConfig {
  const previous = input.state.resolved;
  const abs = input.project
    ? path.resolve(input.cwd, input.project)
    : bindingOf().findProject(input.cwd);
  let knownChain: string | undefined;
  if (abs && previous && previous.configPath === abs) {
    const chain = configChainTexts(abs);
    if (previous.contentStamp === chain) return previous;
    knownChain = chain;
  }
  const resolved = resolveProjectConfig(input.cwd, input.project);
  const messages = blockingConfigMessage(resolved.parseErrors, ts);
  if (messages !== undefined) {
    throw new Error(`${input.errorPrefix}\n  ${messages}`);
  }
  if (previous) {
    // registeredTokens and usedTokens stay. They belong to the build, not to this tsconfig.
    // The project session decides what a changed tsconfig invalidates (projectFor).
    input.state.graphs = undefined;
    input.state.graphRevision = undefined;
  }
  const chain = knownChain !== undefined && resolved.configPath === abs
    ? knownChain
    : configChainTexts(resolved.configPath);
  const stored: ResolvedSessionConfig = {
    root: resolved.root,
    options: resolved.options,
    configPath: resolved.configPath,
    contentStamp: chain,
    fileNames: resolved.fileNames,
    fingerprint: optionsFingerprint(resolved.options),
    references: resolved.references,
  };
  input.state.resolved = stored;
  return stored;
}

const REFERENCES_NOTICE =
  'NEO_PROJECT_REFERENCES_UNSUPPORTED: tsconfig "references" are not followed by the NeoSyringe plugin; only the root project is analysed. '
  + 'List the files of the referenced projects in the "include" of this tsconfig, or give each project its own plugin with the "project" option.';

function projectKeyOf(resolved: ResolvedSessionConfig, environment: string | undefined): string {
  return JSON.stringify([resolved.configPath, resolved.fingerprint ?? optionsFingerprint(resolved.options), environment ?? '']);
}

/**
 * The session of this plugin instance for this environment. A new project key (another tsconfig, other compiler
 * options) closes the old session of that environment and opens a new one that takes over its overlays: the texts
 * the bundler transformed stay true when the options change. Another environment has its own session and is not
 * touched. The same key with another tsconfig reading only refreshes the roots. The lib and declaration sources
 * outlive every session: `parsedAs` checks their parse shape and the stamp checks their text.
 */
function projectFor(input: SessionInput, resolved: ResolvedSessionConfig): CompilerSession {
  const { state } = input;
  const name = input.environment ?? '';
  const key = projectKeyOf(resolved, input.environment);
  const slots = state.projects ?? new Map<string, ProjectSlot>();
  state.projects = slots;
  const slot = slots.get(name);
  if (slot && !slot.session.closed && slot.key === key) {
    if (slot.config !== resolved) {
      slot.session.setRoots(resolved.fileNames ?? []);
      slot.config = resolved;
    }
    state.project = slot.session;
    state.projectKey = key;
    return slot.session;
  }
  const carried = slot && !slot.session.closed ? slot.session.carry() : undefined;
  if (slot) closeSession(state, slot.session);
  releaseGraphCache(state);
  const project = openProjectSession(state, { root: resolved.root, options: resolved.options, fileNames: resolved.fileNames ?? [] }, {
    cwd: input.cwd,
    declarations: state.declarationSources,
    sources: state.projectSources,
    onParse: (file) => {
      if (isProjectParse(file, resolved.root)) noteFileParsed(state);
    },
  });
  const pending = pendingOverlaysOf(state, input.environment);
  for (const [file, text] of carried?.overlays ?? pending) project.update(file, text);
  for (const file of carried?.roots ?? []) project.addRoot(file);
  pending.clear();
  slots.set(name, { key, session: project, config: resolved });
  state.project = project;
  state.projectKey = key;
  return project;
}

/** A session of the compiler binding over the project, counted in `state.openSessions` until `closeSession` ends it. */
export function openProjectSession(
  state: SessionState,
  project: { root: string; options: unknown; fileNames: readonly string[] },
  extra: SessionOptions = {},
): CompilerSession {
  const session = bindingOf().openSession(project, diskFiles, extra);
  state.openSessions = (state.openSessions ?? 0) + 1;
  return session;
}

/** Closes a session once: a second call does nothing and the count of open sessions drops once. */
export function closeSession(state: SessionState, session: CompilerSession): void {
  if (session.closed) return;
  session.close();
  state.openSessions = Math.max(0, (state.openSessions ?? 0) - 1);
}

function pendingOverlaysOf(state: SessionState, environment: string | undefined): Map<string, string> {
  if (environment === undefined) {
    state.pendingOverlays ??= new Map<string, string>();
    return state.pendingOverlays;
  }
  const all = state.environmentOverlays ?? new Map<string, Map<string, string>>();
  state.environmentOverlays = all;
  const known = all.get(environment);
  if (known) return known;
  const created = new Map<string, string>();
  all.set(environment, created);
  return created;
}

/**
 * The open session of an environment, or undefined. A state that only has `project` (a handle a test or a bench
 * built by hand) answers with it for every environment.
 */
export function liveSession(state: SessionState, environment?: string): CompilerSession | undefined {
  const slot = state.projects?.get(environment ?? '');
  if (slot) return slot.session.closed ? undefined : slot.session;
  if (state.projects && state.projects.size > 0) return undefined;
  return state.project && !state.project.closed ? state.project : undefined;
}

/** Every open session. A session set by hand on `project` (a handle a test or a bench built) counts. */
function heldSessions(state: SessionState): CompilerSession[] {
  const found: CompilerSession[] = [];
  for (const slot of state.projects?.values() ?? []) {
    if (!slot.session.closed) found.push(slot.session);
  }
  if (state.project && !state.project.closed && !found.includes(state.project)) found.push(state.project);
  return found;
}

/** The build starts again (Rollup, Vite, webpack): every session reads every file again once. */
export function revalidateSessions(state: SessionState): void {
  for (const session of heldSessions(state)) session.invalidateFiles(undefined, 'build-start');
}

/**
 * The text of a file as the bundler transformed it, for every TypeScript file, not only the one being
 * compiled. The text goes to the session of its environment. Before that session exists the texts that differ
 * from the disk wait in `pendingOverlays` (no environment name) or `environmentOverlays`.
 */
export function trackSourceText(state: SessionState, cwd: string, file: string, text: string, environment?: string): void {
  const session = liveSession(state, environment);
  if (session) {
    session.update(file, text);
    return;
  }
  const pending = pendingOverlaysOf(state, environment);
  if (diskFiles.read(path.resolve(cwd, file)) === text) pending.delete(file);
  else pending.set(file, text);
}

/** The roots the tsconfig lists now, or undefined while it cannot be read (the next transform reports that). */
function currentRoots(cwd: string, project: string | undefined): readonly string[] | undefined {
  try {
    return resolveProjectConfig(cwd, project).fileNames;
  } catch {
    return undefined;
  }
}

/**
 * What a watcher event asks of the sessions. The event names no environment, so every session gets it. An edit of
 * a file the session holds invalidates that file. A creation, a deletion, a package.json, a tsconfig or a file the
 * session does not know invalidates the environment and recomputes the roots. Without a session
 * there is nothing to invalidate, but the overlay a deleted or edited file had must not outlive it.
 */
export function applyWatchChange(
  state: SessionState,
  file: string,
  event: WatchEvent,
  cwd: string,
  project: string | undefined,
): void {
  state.pendingOverlays?.delete(file);
  for (const pending of state.environmentOverlays?.values() ?? []) pending.delete(file);
  let roots: readonly string[] | undefined;
  for (const session of heldSessions(state)) {
    const change = classifyWatchChange(file, event, { known: (candidate) => session.has(candidate) });
    if (event === 'delete' && !isEnvironmentFile(file)) {
      session.remove(file);
    } else if (change.kind === 'files') {
      session.forget(file);
      session.invalidateFiles([file], change.reason);
    } else {
      session.forget(file);
      session.invalidateEnvironment(change.reason);
    }
    if (change.kind === 'environment') {
      roots ??= currentRoots(cwd, project);
      if (roots) session.setRoots(roots);
    }
  }
}

/**
 * The real end of a build: every session frees its sources, overlays and Program, and the plugin instance
 * drops the graphs that belong to them. Not called in watch mode. The lib and declaration sources belong
 * to the plugin instance and outlive a build, as they always did, unless `declarations` asks to free them
 * too (the watcher closed, or the dev server closed: the instance is done). The project sources an esbuild
 * instance keeps for its next rebuild (`projectSources`) follow the same rule.
 */
export function closeProjectSession(state: SessionState, declarations: 'keep' | 'free' = 'free'): void {
  for (const session of heldSessions(state)) closeSession(state, session);
  state.projects?.clear();
  state.project = undefined;
  state.projectKey = undefined;
  state.pendingOverlays?.clear();
  state.environmentOverlays?.clear();
  if (declarations === 'free') {
    state.declarationSources.clear();
    state.projectSources?.clear();
  }
  releaseGraphCache(state);
}

/** One walk: a marker call, a container or partial declaration, and the first non-analysable call. */
function markerFacts(sourceFile: ts.SourceFile, checker: ts.TypeChecker): { usesMarker: boolean; declaresContainer: boolean } {
  let usesMarker = false;
  let declaresContainer = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const marker = resolveNeoMarker(checker, node);
      if (marker && typeof marker === 'object') {
        throw new Error(formatUnsupportedMarker(node));
      }
      if (typeof marker === 'string') {
        usesMarker = true;
        if (marker === 'defineBuilderConfig' || marker === 'definePartialConfig') declaresContainer = true;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { usesMarker, declaresContainer };
}

function visitServices(graph: DependencyGraph, visit: (node: DependencyNode) => void): void {
  for (const node of graph.nodes.values()) visit(node);
  if (!graph.multiNodes) return;
  for (const nodes of graph.multiNodes.values()) {
    for (const node of nodes) visit(node);
  }
}

/**
 * The root a build measures its ids from: the project of the session of `environment`, else the project the plugin
 * resolved, else the directory the program was created in.
 */
export function sessionRoot(state: SessionState, program: ts.Program, environment?: string): string {
  return state.projects?.get(environment ?? '')?.config.root ?? state.resolved?.root ?? program.getCurrentDirectory();
}

/** Use-site edits of one foreign file, walked once per compileWith call. */
function cachedForeignUseEdits(
  sourceFile: ts.SourceFile,
  checker: ts.TypeChecker,
  usedTokens: Map<string, UsedTokenEntry>,
  cache: Map<ts.SourceFile, readonly SourceEdit[]>,
  edit: { root: string; typed?: boolean },
): readonly SourceEdit[] {
  const cached = cache.get(sourceFile);
  if (cached) return cached;
  const collected = collectUseSiteEdits(sourceFile, checker, edit.root, usedTokens, { typed: edit.typed });
  cache.set(sourceFile, collected);
  return collected;
}

/**
 * The edits that sit entirely inside `origin`, as rewrites of that range. A use-site call inside a
 * provider or a useValue is one of them: the generator writes its text, and copies the rest.
 */
export function rewritesIn(origin: SourceOrigin, edits: readonly SourceEdit[]): SourceRewrite[] {
  const end = origin.start + origin.length;
  return edits
    .filter((edit) => edit.start >= origin.start && edit.end <= end)
    .map(({ start, end: stop, text }) => ({ start, end: stop, text }))
    .sort((left, right) => left.start - right.start || left.end - right.end);
}

/**
 * Carries the use-site rewrites of a provider or a useValue on the graph, as data next to its origin.
 * `factorySource` and `valueSource` keep the original text: the copy is still a copy.
 * A registration that lives in another file is rewritten from the edits of that file.
 */
export function attachRewrites(
  graph: DependencyGraph,
  sourceFile: ts.SourceFile,
  edits: readonly SourceEdit[],
  checker: ts.TypeChecker,
  usedTokens: Map<string, UsedTokenEntry>,
  foreignEdits: Map<ts.SourceFile, readonly SourceEdit[]>,
  edit: { root: string; typed?: boolean; program: ts.Program },
): void {
  visitServices(graph, (node) => {
    const { service } = node;
    const origin = service.type === 'factory' ? service.factoryOrigin : service.type === 'value' ? service.valueOrigin : undefined;
    if (!origin || !service.registrationOrigin) return;
    // The file of the registration is read from the program that analysed it: the graph holds its name, not the file.
    const registrationFile = edit.program.getSourceFile(service.registrationOrigin.file);
    if (!registrationFile || registrationFile.fileName !== origin.file) return;
    const fileEdits = registrationFile === sourceFile
      ? edits
      : cachedForeignUseEdits(registrationFile, checker, usedTokens, foreignEdits, edit);
    const rewrites = rewritesIn(origin, fileEdits);
    if (rewrites.length === 0) return;
    if (service.type === 'factory') service.factoryRewrites = rewrites;
    else service.valueRewrites = rewrites;
  });
}

/**
 * The texts the generators copy from, read from the analysis Program, once for every container of a
 * file. Only the files the graphs name as an origin are held: the id is a hash of what is held, and a
 * Program holds thousands of files nobody copies from. A file the Program does not hold is left out:
 * a generator copies nothing from a file the snapshot lacks, it never reads the text from elsewhere.
 */
export function analysisSnapshot(graphs: readonly DependencyGraph[], program: ts.Program): Snapshot {
  const files = new Map<string, string>();
  const read = (file: string): void => {
    if (files.has(file)) return;
    const text = program.getSourceFile(file)?.text;
    if (text !== undefined) files.set(file, text);
  };
  for (const graph of graphs) {
    visitServices(graph, (node) => {
      for (const origin of [node.service.factoryOrigin, node.service.valueOrigin]) {
        if (origin) read(origin.file);
      }
    });
  }
  return snapshotOfFiles(files);
}

function isProjectParse(fileName: string, root: string): boolean {
  const canon = canonicalPath(fileName);
  const base = canonicalPath(root).replace(/\/$/, '');
  if (canon !== base && !canon.startsWith(`${base}/`)) return false;
  return !canon.endsWith('.d.ts') && !canon.endsWith('.d.mts') && !canon.endsWith('.d.cts');
}

/** The errors that stop a transform. Warnings and resolve-call checks do not. */
function blockingErrors(errors: readonly AnalysisError[]): AnalysisError[] {
  return errors.filter((error) => stableSeverityOf(error) === 'error' && !isResolutionUsageError(error));
}

/** The error of a transform that found blocking errors in this file: the blocks of the CLI, the position of the first. */
function buildFailure(input: SessionInput, errors: readonly AnalysisError[], name?: string): Error {
  const first = errors[0];
  return buildErrorOf(errors, input.cwd, input.id, name ?? (first?.type === 'duplicate' ? 'DuplicateRegistrationError' : 'TypeMismatchError'));
}

/** What the snapshot reports for a file whose graphs could not be extracted. Empty when the snapshot cannot say either. */
function snapshotFailure(program: ts.Program, sourceFile: ts.SourceFile, context: AnalysisContext): AnalysisError[] {
  try {
    return blockingErrors(new Analyzer(program, context).extractForFile(sourceFile.fileName).errors);
  } catch {
    return [];
  }
}

/**
 * The plain position of a validation error: its origin in the file the program holds under that name, and the line and
 * character of its start. An error with no origin sits at the whole file being built.
 */
function positionOfValidation(error: GraphValidationError, program: ts.Program, current: ts.SourceFile | undefined): Pick<AnalysisError, 'origin' | 'line' | 'character'> {
  const file = error.origin ? program.getSourceFile(error.origin.file) : current;
  if (!file) throw new Error(`${error.message} (no source file for the error)`);
  const origin: SourceOrigin = error.origin
    ? { ...error.origin, file: file.fileName }
    : { file: file.fileName, start: file.getStart(file), length: file.getEnd() - file.getStart(file) };
  const { line, character } = file.getLineAndCharacterOfPosition(origin.start);
  return { origin, line, character };
}

/** What the GraphValidator throw carries as analysis errors: the same fields, the code of a missing provider and of a cycle. */
function analysisErrorsOfValidation(errors: readonly GraphValidationError[], program: ts.Program, current: ts.SourceFile | undefined): AnalysisError[] {
  return errors.map((error) => ({
    type: error.type,
    ...(error.code !== undefined ? { code: error.code } : {}),
    message: error.message,
    ...positionOfValidation(error, program, current),
    ...(error.dependencyId !== undefined
      ? {
          context: {
            tokenText: error.dependencyId,
            ...(error.chain !== undefined ? { chain: error.chain } : {}),
            ...(error.reason !== undefined ? { reason: error.reason } : {}),
          },
        }
      : {}),
  }));
}

/**
 * The programs one transform reads: the host program as is, or the program of the session of its environment, and its view seen
 * through the files this one imports. The analysis reads the view: its revision is the session's, not a hash of its texts.
 */
function analysisOf(
  input: SessionInput,
  resolved: ResolvedSessionConfig | undefined,
  key: string,
): { program: ts.Program; analysisProgram: ts.Program; analysisSource: ts.Program | ProgramView; analysisRevision: string } {
  if (input.hostProgram) {
    return { program: input.hostProgram, analysisProgram: input.hostProgram, analysisSource: input.hostProgram, analysisRevision: '' };
  }
  const config: ResolvedSessionConfig = resolved ?? { root: input.cwd, options: {}, configPath: '', references: [] };
  const project = projectFor(input, config);
  // The text of this file as the bundler gives it, then whatever changed on disk since the last build
  // of the program (no watcher event needed), then the program of every root and every overlay.
  project.update(key, input.code);
  project.addRoot(key);
  project.revalidate(key);
  const scoped = project.view({ entry: key });
  return { program: programOf<ts.Program>(project.view()), analysisProgram: programOf<ts.Program>(scoped), analysisSource: scoped, analysisRevision: scoped.revision };
}

/**
 * `identity.root` is the root the artifact key sees. A host program with no config file has none: the directory it was
 * created in is not a project root, so the key stays the unrooted one.
 */
function compileWith(input: SessionInput, resolved: ResolvedSessionConfig | undefined, context: AnalysisContext, identity: { root: string | undefined } = { root: context.root }): SessionOutput {
  const key = programFileName(input.id);
  if (!input.hostProgram && !callsCanReachNeoSyringe(input.filterSource ?? input.code, key, { binding: bindingOf(), files: diskFiles, project: { options: resolved?.options ?? {} }, memo: input.state.filterMemo })) {
    return { code: input.code, map: null };
  }
  const { program, analysisProgram, analysisSource, analysisRevision } = analysisOf(input, resolved, key);

  const checker = program.getTypeChecker();
  const sourceFile = input.hostSource
    ?? program.getSourceFile(key) ?? program.getSourceFile(input.id);
  if (sourceFile) {
    const unresolved = unresolvedMarkerCall(checker, sourceFile, program);
    if (unresolved) {
      throw new Error(formatUnresolvedMarker(unresolved, tsconfigLabel(resolved, program)));
    }
  }
  let declaresContainer = true;
  if (sourceFile) {
    const facts = markerFacts(sourceFile, checker);
    if (!facts.usesMarker) return { code: input.code, map: null };
    declaresContainer = facts.declaresContainer;
  }

  // Same host program object: the files cannot have changed inside this call.
  // A file that declares no container keeps none of the graphs: its resolve errors are checked at the end of the build.
  let allGraphs: DependencyGraph[];
  if (!declaresContainer) {
    allGraphs = [];
  } else if (input.hostProgram && input.state.graphRevision === TSContext.view(program).revision && input.state.graphs) {
    allGraphs = input.state.graphs.map(cloneGraph);
  } else {
    try {
      allGraphs = graphsForProgram(
        input.state,
        () => new Analyzer(analysisSource, context).extractAll(),
        input.hostProgram,
        input.hostProgram ? undefined : { revision: analysisRevision, file: key },
      );
    } catch (error) {
      // A container shape the build cannot read keeps its own error: the transformer reports it once per shape.
      if (error instanceof UnsupportedContainerShapeError) throw error;
      // An analysis that throws is a diagnostic of the snapshot (NEO_CONFIG_UNSUPPORTED "analysis failed"), as the CLI reports it.
      const reported = sourceFile ? snapshotFailure(analysisProgram, sourceFile, context) : [];
      if (reported.length === 0) throw error;
      throw buildFailure(input, reported);
    }
  }

  const sameFileGraphs = allGraphs.filter((graph) => (graph.sourceFileName ?? key).replace(/\\/g, '/') === key);
  const thisFileGraphs = sameFileGraphs.filter((graph) =>
    graph.defineBuilderConfigStart !== undefined &&
    graph.defineBuilderConfigEnd !== undefined &&
    graph.variableStatementStart !== undefined);

  // The diagnostics of this file come from the same snapshot as the graphs, so the build reports
  // what the CLI and the IDE report. A resolve call is checked once every file is known (buildEnd).
  // The build prints them as the CLI does: one block per error (buildErrors.ts).
  const fileErrors = declaresContainer && sourceFile
    ? blockingErrors(new Analyzer(analysisSource, context).extractForFile(sourceFile.fileName).errors)
    : [];
  if (fileErrors.length > 0) throw buildFailure(input, fileErrors);

  for (const graph of allGraphs) {
    for (const tokenId of graph.nodes.keys()) input.state.registeredTokens.add(tokenId);
    if (graph.multiNodes) {
      for (const tokenId of graph.multiNodes.keys()) input.state.registeredTokens.add(tokenId);
    }
    if (graph.parentProvidedTokens) {
      for (const tokenId of graph.parentProvidedTokens) input.state.registeredTokens.add(tokenId);
    }
  }

  if (thisFileGraphs.length > 0) {
    const validator = new GraphValidator();
    for (const graph of thisFileGraphs) {
      const validationResult = validator.validateAll(graph);
      if (!validationResult.valid) throw buildFailure(input, analysisErrorsOfValidation(validationResult.errors, analysisProgram, sourceFile), 'Error');
    }
  }

  const pureEdits: SourceEdit[] = [];
  const useEdits: SourceEdit[] = [];
  if (sourceFile) {
    pureEdits.push(...collectDefinePartialConfigPureEdits(sourceFile, checker));
    useEdits.push(...collectUseSiteEdits(sourceFile, checker, context.root, input.state.usedTokens, { typed: input.typedTokens }));
  }

  const foreignEdits = new Map<ts.SourceFile, readonly SourceEdit[]>();
  const edits: MappedEdit[] = [];
  if (thisFileGraphs.length > 0) {
    if (!input.state.collisions) input.state.collisions = new CollisionRegistry();
    input.state.collisions.bind(key);
  }
  // One pool per source file and per call: the containers of this file are written into the same
  // scope, so their generated names must not collide with each other or with a name the file declares.
  // The checker holds the bindings of the file (a `var` hoisted out of a block included).
  // The helpers of the block are read from inside the class a container writes, which can sit in a nested scope: the names
  // declared in the scopes around each container are reserved too, so a local cannot shadow a helper.
  const names = new NamePool(
    sourceFile ? reservedNamesOf(sourceFile, checker, thisFileGraphs.map((graph) => graph.variableStatementStart ?? 0)) : [],
  );
  // The helpers every container of this file calls (controller factory, lease, context class, policy builder, formatToken)
  // are written once, in front of the first top-level statement that is neither an import nor a prologue directive, so the
  // `class` of the block is initialized before any statement of the file runs. Without the file's own statements there is no
  // such place: every container then carries its helpers, as a unit's `generate()` does.
  const shared = sourceFile ? new ModuleHelpers(names) : undefined;
  // The texts every container of this file copies from. The first source of the map is this file.
  const snapshot = analysisSnapshot(thisFileGraphs, program);
  const mapFiles: string[] = [sourceFile?.fileName ?? key];
  for (const graph of thisFileGraphs) {
    if (sourceFile) attachRewrites(graph, sourceFile, useEdits, checker, input.state.usedTokens, foreignEdits, { root: context.root, typed: input.typedTokens, program: analysisProgram });
    const generator = new Generator(graph, {
      directSymbolNames: true,
      debugHelpers: input.emitDebugHelpers,
      testOverrides: input.testOverrides,
      identity: { collisions: input.state.collisions, hash: input.state.artifactHash, root: identity.root },
      provenance: { names, snapshot, shared },
      observation: input.observation === true,
    });
    const rendered = generator.generateRendered();
    const containerClass = rendered.code;
    const instantiation = generator.generateInstantiation();
    const start = graph.variableStatementStart!;
    const end = graph.defineBuilderConfigEnd!;
    const varDecl = input.code.slice(start, graph.defineBuilderConfigStart!);
    const text = containerClass + '\n' + varDecl + instantiation;
    // The generator says where each user expression was copied from; the class text starts the edit text.
    const copies: MappedCopy[] = copiesToSegments(rendered.copies, mapFiles);
    if (varDecl.length > 0) {
      copies.push({ gen: containerClass.length + 1, orig: start, length: varDecl.length });
    }
    edits.push({ start, end, text, copies });
    if (graph.exportedVariableName) input.state.generatedContainerVars.add(graph.exportedVariableName);
  }

  assertNoOverlappingContainerEdits(edits, sourceFile?.fileName ?? key);

  if (sourceFile && shared?.used) {
    // Before any statement that can run: a hoisted function that holds a container can be called by the first of them, and a
    // container in a nested scope reads the block too.
    const at = firstRuntimeStatementStart(sourceFile);
    edits.push({ start: at, end: at, text: `${shared.render()}\n`, copies: [] });
  }

  if (sourceFile) {
    const ranges = edits.map((edit) => ({ start: edit.start, end: edit.end }));
    const outside = (offset: number) => !ranges.some((range) => offset >= range.start && offset < range.end);
    for (const edit of pureEdits) {
      if (outside(edit.start)) edits.push(edit);
    }
    for (const edit of useEdits) {
      if (outside(edit.start)) edits.push(edit);
    }
  }

  if (input.devtools) {
    const fileKey = programFileName(input.id);
    for (const [graphKey, stored] of input.state.devtoolsGraphs) {
      if ((stored.sourceFileName ?? '').replace(/\\/g, '/') === fileKey) {
        input.state.devtoolsGraphs.delete(graphKey);
      }
    }
    for (const graph of thisFileGraphs) {
      const graphKey = graph.containerKey ?? `${fileKey}:${graph.defineBuilderConfigStart}`;
      input.state.devtoolsGraphs.set(graphKey, serializeGraph(graph));
    }
  }

  if (edits.length === 0) return { code: input.code, map: null };
  // The other files a copy comes from are sources 1, 2, ... of this map. The ts transformer emit
  // (`composeMapText`) and the plugin map carry them. A Rollup or Vite build keeps only source 0 of a transform map
  // (rollup@4.55.2 node-entry.js:20304 builds `new Link(map, [source])`, :20228-20230 skips the other indexes), so for a
  // build `foldSources` folds them into source 0 and `generateBundle` restores them (foldedMap.ts).
  const extras: MapSource[] = mapFiles.slice(1).map((file) => ({
    name: siblingSourceName(input.id, mapFiles[0], file),
    text: snapshot.files.get(file) ?? '',
  }));
  const edited = applyMappedEdits(input.code, edits, input.id, extras, { fold: input.foldSources });
  return { code: edited.code, map: edited.map, folded: edited.folded };
}

/**
 * Where the first top-level statement of `sourceFile` that is neither an import declaration nor a prologue directive starts:
 * from there on a statement can run code. Imports are bound before the module body runs, and a statement that is only a string
 * literal (a prologue directive) runs nothing and must stay at the head of the file. A file with no other statement ends where
 * its text ends.
 */
function firstRuntimeStatementStart(sourceFile: ts.SourceFile): number {
  const first = sourceFile.statements.find((statement) =>
    !ts.isImportDeclaration(statement) && !(ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)));
  // The doc comment of that statement stays with it: the block goes in front of the comment.
  return first === undefined ? sourceFile.end : first.getStart(sourceFile, true);
}

function formatUnresolvedMarker(
  hit: { specifier: ts.StringLiteral; marker: string },
  tsconfig: string,
): string {
  const sourceFile = hit.specifier.getSourceFile();
  const position = hit.specifier.getStart(sourceFile, false);
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(position);
  return (
    `NEO_CONFIG_UNSUPPORTED: cannot resolve '${hit.specifier.text}' imported at ` +
    `${sourceFile.fileName}:${line + 1}:${character + 1} with ${tsconfig}; ` +
    `${hit.marker}() would be left untransformed. ` +
    'Declare the alias in that tsconfig "paths", or pass the plugin option project.'
  );
}

function tsconfigLabel(resolved: ResolvedSessionConfig | undefined, program: ts.Program): string {
  if (resolved?.configPath) return resolved.configPath;
  const fromProgram = program.getCompilerOptions().configFilePath;
  if (typeof fromProgram === 'string' && fromProgram.length > 0) return fromProgram;
  return '(no tsconfig)';
}

export function runCompilationSession(input: SessionInput): SessionOutput {
  if (input.hostProgram && !input.project) {
    const configFilePath = input.hostProgram.getCompilerOptions().configFilePath;
    const root = typeof configFilePath === 'string' ? path.dirname(configFilePath) : input.hostProgram.getCurrentDirectory();
    // The analysis reads `root`. The artifact key reads it only when it is the directory of a config file: the directory a
    // program was created in is no project root.
    return compileWith(input, undefined, { root, validation: 'strict' }, { root: typeof configFilePath === 'string' ? root : undefined });
  }
  const resolved = resolveCached(input);
  const references = resolved.references;
  if ((resolved.fileNames ?? []).length === 0 && references.length > 0) {
    const file = programFileName(input.id);
    const listing = referenceListing(references, file);
    throw new Error(`${input.errorPrefix} ${projectReferencesMessage({
      configPath: resolved.configPath,
      references,
      file,
      listing,
      base: input.cwd,
    })}`);
  }
  if (references.length > 0 && !input.state.referencesNoticed) {
    input.state.referencesNoticed = true;
    if (input.warn) input.warn(REFERENCES_NOTICE);
    else console.warn(REFERENCES_NOTICE);
  }
  return compileWith(input, resolved, { root: resolved.root, validation: 'strict' });
}
