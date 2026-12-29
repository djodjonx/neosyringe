import * as path from 'node:path';
import { cloneGraph, planFileTransform, type FilePlan, type TransformState } from '@djodjonx/neosyringe-core/app';
import { projectReferencesMessage, referenceListing } from '@djodjonx/neosyringe-core/analyzer';
import type { AnalysisContext, AnalysisError, DependencyGraph } from '@djodjonx/neosyringe-core/analyzer';
import { TSContext, diskFiles, optionsFingerprint, programOf, type ClassicProgram, type CompilerSession, type ParsedFile, type ProgramView, type SessionOptions, type SourceStore } from '@djodjonx/neosyringe-core/context';
import { serializeGraph } from '@djodjonx/neosyringe-ui/serialize';
import type { SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import {
  canonicalPath,
  configChainTexts,
  graphsForProgram,
  noteFileParsed,
  releaseGraphCache,
} from './analysisCache';
import { keepLines } from './bunLines';
import { directEdits, type DirectHost } from './directEdits';
import { classifyWatchChange, isEnvironmentFile, type RevisionCache, type WatchEvent } from './invalidation';
import type { FoldedLayout } from './foldedMap';
import { applyMappedEdits, type MapSource, type TextLayout } from './text/edits';
import { siblingSourceName, type SessionSourceMap } from './text/mappings';
import { programFileName } from './moduleId';
import { bindingOf } from './compilerBinding';
import { callsCanReachNeoSyringe, type FilterMemo } from './markerUtils';
import { buildErrorOf } from './buildErrors';
import { blockingConfigMessage } from './configMessage';

// The text, module id and emitted map helpers live in their own modules; this file keeps every name it exported.
export { applyMappedEdits, assertNoOverlappingContainerEdits } from './text/edits';
export type { MapSource } from './text/edits';
export { copiesToSegments, siblingSourceName } from './text/mappings';
export type { MappedCopy, SessionSourceMap } from './text/mappings';
export {
  isComponentScript,
  isContentQuery,
  isRawComponent,
  moduleExtension,
  normalizeModuleId,
  plainJavaScriptExtension,
  programFileName,
  refusedScriptExtension,
  shouldTransformId,
} from './moduleId';
export { rewriteEmittedOutput } from './emittedMap';
export type { SessionFileMap } from './emittedMap';
export { sourceLocationOf, sourcePositionOf } from './sourceDiagnostics';

export interface ResolvedSessionConfig {
  root: string;
  options: unknown;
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
export type DeclarationStore = SourceStore;

/**
 * What the plugin keeps for a build. The fields `planFileTransform` reads and writes are those of `TransformState`:
 * `registeredTokens`, `usedTokens`, `generatedContainerVars`, `graphs`, `graphRevision`, `collisions` and `artifactHash`.
 */
export interface SessionState extends TransformState {
  /** The bundler keeps a linked package at the path of its link: each session of this instance resolves it there. */
  keepsLinks?: boolean;
  /** Part of the state handle that tests read. The plugin branch parses through the project session, not through this map. */
  cachedSources: SourceStore;
  devtoolsGraphs: Map<string, SerializableGraph>;
  resolved?: ResolvedSessionConfig;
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
  /** Module resolutions the import filter asked of the compiler. A kept one that still holds is not asked again. */
  filterResolutions?: number;
  /** The (specifier, importer, options) of each of those resolutions: a pair asked twice is named. */
  filterResolutionPairs?: string[];
  /** What the import filter keeps for this plugin instance. Cleared when the session closes, except on esbuild. */
  filterMemo?: FilterMemo;
  /** Lib and declaration SourceFiles for this plugin instance only. */
  declarationSources: SourceStore;
  /**
   * The project SourceFiles that outlive a session. Only a bundler that rebuilds on one instance with no end-of-build hook
   * of its own (esbuild) has it: the session of each rebuild finds the SourceFile of a file whose text did not change.
   * Another bundler leaves it unset and frees its sources with the session.
   */
  projectSources?: DeclarationStore;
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
}

/** The session of one environment, and what the plugin remembers about how it was opened. */
export interface ProjectSlot {
  /** `projectKeyOf`: tsconfig path, options fingerprint, environment. Another key replaces the session. */
  key: string;
  session: CompilerSession;
  /** The resolved config the roots of `session` were last taken from. */
  config: ResolvedSessionConfig;
  /** Where `session` reads relative names from: the root of the project when unset. */
  cwd?: string;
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
  /** A program the host already holds (the tsc transformer): the session opens none. */
  hostProgram?: ClassicProgram;
  /** ts-patch Program only: an interface or property id is written as a typed expression, not a bare string. */
  typedTokens?: boolean;
  /** ts-patch Program only: the options the output is compiled with. */
  compilerOptions?: unknown;
  /** Rollup and Vite builds: the map carries ONE source, the sources of other files are folded into it (`foldedMap.ts`). */
  foldSources?: boolean;
  /** The SourceFile `transform` already parsed. The import filter does not parse this file again. */
  filterSource?: ParsedFile;
  /** Bun reads no map of a plugin: each edit keeps the line breaks of the text it replaces (`bunLines.ts`). */
  keepLines?: boolean;
  /** The `register` entry: the edits import files by their extension, and suit what that runtime does with types (`directEdits.ts`). */
  direct?: DirectHost;
  /**
   * A component a Vite dev server compiles: `code` is its scripts alone, at their offsets, and `id` their module.
   * The output is the component, its token calls replaced and every other byte as it was.
   */
  component?: { code: string; id: string };
}

export interface SessionOutput {
  code: string;
  map: SessionSourceMap | null;
  /** Set when the sources of a copied factory were folded into the map: where each one sits, to restore it in the chunk map. */
  folded?: FoldedLayout;
  /** Set with a map: where each part of `code` comes from, and the other files a copy comes from. */
  layout?: TextLayout;
  copied?: readonly { file: string; text: string }[];
}

export { blockingConfigMessage } from './configMessage';

function resolveCached(input: Pick<SessionInput, 'state' | 'project' | 'cwd' | 'errorPrefix'>): ResolvedSessionConfig {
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
  const resolved = bindingOf().resolveProject({ cwd: input.cwd, project: input.project });
  const messages = blockingConfigMessage(
    resolved.parseErrors.map(({ code, text }) => ({ code, messageText: text })),
    { flattenDiagnosticMessageText: (text) => String(text) },
  );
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

/** The tsconfig a transform of this plugin instance reads now. Throws when there is none or it cannot be read. */
export function resolvedProject(state: SessionState, cwd: string, project: string | undefined): ResolvedSessionConfig {
  return resolveCached({ state, cwd, project, errorPrefix: '[neosyringe-plugin]' });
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
function projectFor(input: Pick<SessionInput, 'state' | 'environment' | 'cwd'>, resolved: ResolvedSessionConfig): CompilerSession {
  const { state } = input;
  const key = projectKeyOf(resolved, input.environment);
  const slot = state.projects?.get(input.environment ?? '');
  if (slot && !slot.session.closed && slot.key === key) {
    if (slot.config !== resolved) {
      slot.session.setRoots(resolved.fileNames ?? []);
      slot.config = resolved;
    }
    state.project = slot.session;
    state.projectKey = key;
    return slot.session;
  }
  return openInSlot(state, input.environment, key, resolved, input.cwd);
}

/** The session of the project of a build that transformed no file. Throws when the tsconfig cannot be read. */
export function openedSession(state: SessionState, cwd: string, project: string | undefined): CompilerSession {
  return projectFor({ state, cwd }, resolvedProject(state, cwd, project));
}

/**
 * The open session of an environment takes the options and the roots its tsconfig has now. Only a file with a marker does it on
 * its own (`projectFor`), and a dev server may check a file with only a resolve call before it asks for the container.
 */
export function refreshSession(state: SessionState, cwd: string, project: string | undefined, environment: string | undefined): void {
  const slot = state.projects?.get(environment ?? '');
  if (!slot) return;
  let resolved: ResolvedSessionConfig;
  try {
    resolved = resolvedProject(state, cwd, project);
  } catch {
    // A tsconfig that does not read: the transform of the container reports it.
    return;
  }
  if (slot.config !== resolved) projectFor({ state, cwd, environment }, resolved);
}

/**
 * Opens a session in the slot of an environment. It takes the texts and the extra roots of the session it replaces, which
 * stays in the slot until then: an opening that fails loses nothing.
 */
function openInSlot(
  state: SessionState,
  environment: string | undefined,
  key: string,
  config: ResolvedSessionConfig,
  cwd: string | undefined,
): CompilerSession {
  const name = environment ?? '';
  const slots = state.projects ?? new Map<string, ProjectSlot>();
  state.projects = slots;
  const slot = slots.get(name);
  const replaced = slot && !ended.has(slot.session) ? slot.session : undefined;
  // A session whose process died still gives its texts.
  const carried = replaced?.carry();
  // Its roots are read again here: the compiler refuses to open on a listed file that is gone, and no watch event may have
  // said so. The config keeps them, so the next transform does not hand the session the old list.
  if (replaced?.closed) config.fileNames = currentRoots(cwd ?? config.root, config.configPath) ?? config.fileNames;
  releaseGraphCache(state);
  const project = openProjectSession(state, { root: config.root, options: config.options, fileNames: config.fileNames ?? [] }, {
    cwd,
    declarations: state.declarationSources,
    sources: state.projectSources,
    onParse: (file) => {
      if (isProjectParse(file, config.root)) noteFileParsed(state);
    },
  });
  const pending = pendingOverlaysOf(state, environment);
  for (const [file, text] of carried?.overlays ?? pending) project.update(file, text);
  for (const file of carried?.roots ?? []) project.addRoot(file);
  pending.clear();
  slots.set(name, { key, session: project, config, cwd });
  state.project = project;
  state.projectKey = key;
  if (slot) closeSession(state, slot.session);
  return project;
}

/**
 * The session the usage check of an environment reads, or undefined. One whose process died is replaced here, as a transform
 * does: a rebuild that transforms no file with a marker never reaches `projectFor`.
 */
export function usageSession(state: SessionState, environment?: string): CompilerSession | undefined {
  const slot = state.projects?.get(environment ?? '');
  if (slot?.session.closed && !ended.has(slot.session)) return openInSlot(state, environment, slot.key, slot.config, slot.cwd);
  return liveSession(state, environment);
}

/** A session of the compiler binding over the project, counted in `state.openSessions` until `closeSession` ends it. */
export function openProjectSession(
  state: SessionState,
  project: { root: string; options: unknown; fileNames: readonly string[] },
  extra: SessionOptions = {},
): CompilerSession {
  const session = bindingOf().openSession(project, diskFiles, { ...extra, keepsLinks: state.keepsLinks });
  state.openSessions = (state.openSessions ?? 0) + 1;
  return session;
}

/** The sessions `closeSession` ended. `closed` does not say it: a session whose process died reads closed and is still to close. */
const ended = new WeakSet<CompilerSession>();

/** Closes a session once: a second call does nothing and the count of open sessions drops once. */
export function closeSession(state: SessionState, session: CompilerSession): void {
  if (ended.has(session)) return;
  // Before the close: one that throws has closed the session all the same, and its texts are gone.
  ended.add(session);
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
 * The session that holds the texts of an environment, a dead compiler process or not. A state that only has `project` (a
 * handle a test or a bench built by hand) answers with it for every environment.
 */
function sessionOf(state: SessionState, environment: string | undefined): CompilerSession | undefined {
  const slot = state.projects?.get(environment ?? '');
  if (slot) return slot.session;
  return state.projects && state.projects.size > 0 ? undefined : state.project;
}

/** The open session of an environment, or undefined. */
export function liveSession(state: SessionState, environment?: string): CompilerSession | undefined {
  const session = sessionOf(state, environment);
  return session && !session.closed ? session : undefined;
}

/**
 * Every session the state holds, one whose process died included: its texts follow the watch, and it is still to close.
 * A session set by hand on `project` (a handle a test or a bench built) counts.
 */
function heldSessions(state: SessionState): CompilerSession[] {
  const found = [...(state.projects?.values() ?? [])].map((slot) => slot.session);
  if (state.project && !found.includes(state.project)) found.push(state.project);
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
  const session = sessionOf(state, environment);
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
    return bindingOf().resolveProject({ cwd, project }).fileNames;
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

/**
 * The root a build measures its ids from: the project of the session of `environment`, else the project the plugin
 * resolved, else the directory the program was created in.
 */
export function sessionRoot(state: SessionState, fallback: string, environment?: string): string {
  return state.projects?.get(environment ?? '')?.config.root ?? state.resolved?.root ?? fallback;
}

function isProjectParse(fileName: string, root: string): boolean {
  const canon = canonicalPath(fileName);
  const base = canonicalPath(root).replace(/\/$/, '');
  if (canon !== base && !canon.startsWith(`${base}/`)) return false;
  return !canon.endsWith('.d.ts') && !canon.endsWith('.d.mts') && !canon.endsWith('.d.cts');
}

/** The error of a transform that found blocking errors in this file: the blocks of the CLI, the position of the first. */
function buildFailure(input: SessionInput, errors: readonly AnalysisError[], name?: string): Error {
  const first = errors[0];
  return buildErrorOf(errors, input.cwd, input.id, name ?? (first?.type === 'duplicate' ? 'DuplicateRegistrationError' : 'TypeMismatchError'));
}

/** What `planFileTransform` reads of one transform besides its text: the view, the label of the tsconfig, and where the graphs and the dependencies come from. */
interface Analysis {
  view: ProgramView;
  tsconfig: string;
  graphsOf: (build: () => DependencyGraph[]) => DependencyGraph[];
  dependenciesOf: (file: string) => readonly string[];
}

/** The tsconfig a program was created from, for the text of an unresolved marker. */
function tsconfigLabel(resolved: ResolvedSessionConfig | undefined, program: ClassicProgram): string {
  if (resolved?.configPath) return resolved.configPath;
  const fromProgram = program.getCompilerOptions().configFilePath;
  if (typeof fromProgram === 'string' && fromProgram.length > 0) return fromProgram;
  return '(no tsconfig)';
}

/**
 * What one transform reads: the host program as is, or the program of the session of its environment seen through the files
 * this one imports. The analysis reads the view: its revision is the session's, not a hash of its texts.
 */
function analysisOf(input: SessionInput, resolved: ResolvedSessionConfig | undefined, key: string): Analysis {
  const { state } = input;
  if (input.hostProgram) {
    const view = TSContext.view(input.hostProgram);
    const program = input.hostProgram;
    return {
      view,
      tsconfig: tsconfigLabel(resolved, program),
      // Same host program object: the files cannot have changed inside this call, so the graphs of the first extraction are
      // copied for the next file.
      graphsOf: (build) => (state.graphs && state.graphRevision === view.revision
        ? state.graphs.map(cloneGraph)
        : graphsForProgram(state, build, program)),
      dependenciesOf: () => [],
    };
  }
  const config: ResolvedSessionConfig = resolved ?? { root: input.cwd, options: {}, configPath: '', references: [] };
  const project = projectFor(input, config);
  // The text of this file as the bundler gives it, then whatever changed on disk since the last build
  // of the program (no watcher event needed), then the program of every root and every overlay.
  project.update(key, input.code);
  project.addRoot(key);
  project.revalidate(key);
  const view = project.view({ entry: key });
  return {
    view,
    tsconfig: tsconfigLabel(resolved, programOf<ClassicProgram>(view)),
    graphsOf: (build) => graphsForProgram(state, build, undefined, { revision: view.revision, file: key }),
    dependenciesOf: (file) => project.dependenciesOf(file),
  };
}

/** The devtools graphs of the transformed file replace the ones this plugin instance kept for it. */
function noteDevtoolsGraphs(input: SessionInput, graphs: readonly DependencyGraph[]): void {
  const fileKey = programFileName(input.id);
  for (const [graphKey, stored] of input.state.devtoolsGraphs) {
    if ((stored.sourceFileName ?? '').replace(/\\/g, '/') === fileKey) {
      input.state.devtoolsGraphs.delete(graphKey);
    }
  }
  for (const graph of graphs) {
    const graphKey = graph.containerKey ?? `${fileKey}:${graph.defineBuilderConfigStart}`;
    input.state.devtoolsGraphs.set(graphKey, serializeGraph(graph));
  }
}

/** The text and the map of a plan: its edits applied to the text. The other files a copy comes from are sources 1, 2, ... of the map. */
function applyPlan(input: SessionInput, plan: Extract<FilePlan, { kind: 'transform' }>): SessionOutput {
  // The ts transformer emit (`composeMapText`) and the plugin map carry the sources. A Rollup or Vite build keeps only source 0 of a
  // transform map (rollup@4.55.2 node-entry.js:20304 builds `new Link(map, [source])`, :20228-20230 skips the other indexes), so for a
  // build `foldSources` folds them into source 0 and `generateBundle` restores them (foldedMap.ts).
  const extras: MapSource[] = plan.copies.map((copy) => ({
    name: siblingSourceName(input.id, plan.file, copy.file),
    text: copy.text,
  }));
  let edits = input.keepLines ? keepLines(input.code, plan.edits, programFileName(input.id)) : (plan.marked ?? plan.edits);
  if (input.direct !== undefined) edits = directEdits(edits, input.id, input.direct);
  const edited = applyMappedEdits(input.code, edits, input.id, extras, { fold: input.foldSources });
  return { code: edited.code, map: edited.map, folded: edited.folded, layout: edited.layout, copied: plan.copies };
}

/**
 * A component keeps its bytes but its token calls. One that declares a container, or whose configuration does not validate,
 * is left as written. A token call the build refuses fails it, in the name of the component.
 */
function componentOutput(
  input: SessionInput,
  component: NonNullable<SessionInput['component']>,
  plan: Extract<FilePlan, { kind: 'transform' }>,
): SessionOutput {
  const refused = plan.diagnostics.filter((error) => plan.failureName === 'NeoTokenError' || error.context?.reason === 'unresolved-import');
  if (refused.length > 0) {
    const file = programFileName(component.id);
    const named = refused.map((error) => (error.origin.file === plan.file ? { ...error, origin: { ...error.origin, file } } : error));
    throw buildFailure({ ...input, id: component.id }, named, plan.failureName);
  }
  // A token call is replaced. An insertion (the PURE comment of a partial) is none.
  const edits = plan.graphs.length > 0 ? [] : plan.edits.filter((edit) => edit.end > edit.start);
  if (edits.length === 0) return { code: component.code, map: null };
  return applyMappedEdits(component.code, edits, component.id);
}

/**
 * `unrooted`: a host program with no config file has no project root. The directory it was created in is not one, so the
 * artifact key stays the unrooted one.
 */
function compileWith(input: SessionInput, resolved: ResolvedSessionConfig | undefined, context: AnalysisContext, unrooted = false): SessionOutput {
  const key = programFileName(input.id);
  const unchanged: SessionOutput = { code: input.component?.code ?? input.code, map: null };
  if (!input.hostProgram && !callsCanReachNeoSyringe(input.filterSource ?? input.code, key, { binding: bindingOf(), files: diskFiles, project: { options: resolved?.options ?? {} }, memo: input.state.filterMemo })) {
    return unchanged;
  }
  const analysis = analysisOf(input, resolved, key);
  const plan = planFileTransform({
    view: analysis.view,
    file: key,
    context,
    options: {
      debugHelpers: input.emitDebugHelpers,
      testOverrides: input.testOverrides,
      observation: input.observation,
      typed: input.typedTokens,
      compilerOptions: input.compilerOptions,
      tsconfig: analysis.tsconfig,
      dependenciesOf: analysis.dependenciesOf,
      state: input.state,
      text: input.code,
      graphsOf: analysis.graphsOf,
      unrooted,
    },
  });
  if (plan.kind === 'skip') return unchanged;
  if (input.component) return componentOutput(input, input.component, plan);
  if (plan.diagnostics.length > 0) throw buildFailure(input, plan.diagnostics, plan.failureName);
  if (input.devtools) noteDevtoolsGraphs(input, plan.graphs);
  return plan.edits.length === 0 ? unchanged : applyPlan(input, plan);
}

export function runCompilationSession(input: SessionInput): SessionOutput {
  if (input.hostProgram && !input.project) {
    const configFilePath = input.hostProgram.getCompilerOptions().configFilePath;
    const root = typeof configFilePath === 'string' ? path.dirname(configFilePath) : input.hostProgram.getCurrentDirectory();
    // The analysis reads `root`. The artifact key reads it only when it is the directory of a config file: the directory a
    // program was created in is no project root.
    return compileWith(input, undefined, { root, validation: 'strict' }, typeof configFilePath !== 'string');
  }
  const resolved = resolveCached(input);
  const references = resolved.references;
  if ((resolved.fileNames ?? []).length === 0 && references.length > 0) {
    const file = programFileName(input.id);
    const listing = referenceListing(references, file, (reference) =>
      bindingOf().resolveProject({ cwd: path.dirname(reference), project: reference }).fileNames);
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
