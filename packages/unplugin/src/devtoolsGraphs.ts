import * as path from 'node:path';
import {
  attributeErrors,
  textCallsResolve,
  toStableDiagnostic,
  type AnalysisError,
  type DependencyGraph,
} from '@djodjonx/neosyringe-core/analyzer';
import { cloneGraph, planFileTransform, type PlanOptions, type TransformState } from '@djodjonx/neosyringe-core/app';
import { diskFiles, type CompilerSession, type ProgramView, type ResolvedProject } from '@djodjonx/neosyringe-core/context';
import { serializeGraphWithErrors, type SerializableDiagnostic, type SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import { noteAnalysisBuilt } from './analysisCache';
import { usageErrorsAtBuildEnd } from './buildEndUsages';
import { bindingOf } from './compilerBinding';
import { blockingConfigMessage } from './configMessage';
import { transformModule } from './hostHooks';
import type { PluginHost } from './hostState';
import { callsCanReachNeoSyringe, type FilterMemo } from './markerUtils';
import { missingImportFiles } from './missingImports';
import { closeSession, moduleExtension, openProjectSession, refusedScriptExtension, type SessionState } from './session';

// What the devtools show: the project as the disk has it now, not the modules the application happened to load.

/** A folder whose saves can change the answer; with `deep`, its subfolders too. */
export interface SourceFolder {
  path: string;
  deep: boolean;
  /** Whether the configuration excludes a path of a deep folder. */
  excluded?: (file: string) => boolean;
}

export interface ProjectReading {
  /** One graph per container, then one entry with no box per file whose errors no container holds. Paths are absolute. */
  graphs: SerializableGraph[];
  /** Where a file the reading was computed from can be saved, added or deleted. */
  folders: SourceFolder[];
}

/** An entry that draws nothing: it holds the errors of `file` that no container of the answer holds. */
function errorEntry(file: string, diagnostics: SerializableDiagnostic[]): SerializableGraph {
  return { containerId: 'diagnostics', sourceFileName: file, nodes: [], roots: [], diagnostics };
}

/** A failure that is not a finding of the analyzer: its message, and its place when it names one. */
function failureOf(error: unknown, file: string): SerializableDiagnostic {
  const message = error instanceof Error ? error.message : String(error);
  const at = (typeof error === 'object' && error !== null ? error : {}) as { fileName?: string; line?: number; character?: number };
  const code = /^NEO_\w+/.exec(message)?.[0];
  return {
    ...(code === undefined ? {} : { code }),
    severity: 'error',
    message,
    file: at.fileName ?? file,
    line: (at.line ?? 0) + 1,
    column: (at.character ?? 0) + 1,
    type: 'unsupported',
  };
}

function attempt<T>(read: () => T, failed: (error: unknown) => T): T {
  try {
    return read();
  } catch (error) {
    return failed(error);
  }
}

interface Findings {
  graphs: DependencyGraph[];
  errors: AnalysisError[];
  /** What was thrown in place of an answer. */
  failures: SerializableDiagnostic[];
}

const isDeclaration = (file: string): boolean => /\.d\.[cm]?ts$/.test(file);

const slashes = (file: string): string => file.replace(/\\/g, '/');

/** The sources of the project in a view. */
function sourcesOf(view: ProgramView): string[] {
  return view.sourceFiles()
    .map((source) => slashes(view.syntax.fileNameOf(source)))
    .filter((file) => !file.includes('/node_modules/') && !isDeclaration(file));
}

/** The check a build makes of the `resolve` calls once every file is known, here of `texts` on `view`. */
function usageErrors(host: PluginHost, root: string, view: ProgramView, texts: Map<string, string>): AnalysisError[] {
  // The check reads the session a state holds: this one has what the check asks of it, and answers with the view.
  const session: Partial<CompilerSession> = { closed: false, view: () => view, addRoot: () => {} };
  const state: SessionState = { ...host.state, projects: undefined, project: session as CompilerSession, resolved: { root } as SessionState['resolved'] };
  return usageErrorsAtBuildEnd(texts, state, host.options.validation ?? 'strict').analysisErrors;
}

/** A file planned as its transform plans it, with the graphs `graphsOf` gives: its blocking errors. */
function planErrors(project: ResolvedProject, view: ProgramView, file: string, state: TransformState, graphsOf: NonNullable<PlanOptions['graphsOf']>): AnalysisError[] {
  const plan = planFileTransform({
    view,
    file,
    context: { root: project.root, validation: 'strict' },
    options: { debugHelpers: false, testOverrides: false, tsconfig: project.configPath, dependenciesOf: () => [], state, graphsOf },
  });
  return plan.kind === 'transform' ? plan.diagnostics : [];
}

const newState = (): TransformState => ({ registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() });

/**
 * The error the check codes at the place an analysis stopped, where a transform only throws. The other errors of that file
 * are not the terminal's: its transform stops there.
 */
function errorsWhereStopped(project: ResolvedProject, view: ProgramView, stop: SerializableDiagnostic): AnalysisError[] {
  return attempt(() => planErrors(project, view, stop.file, newState(), () => []), () => []).filter((error) => {
    const { file, line, column } = toStableDiagnostic(error);
    return file === stop.file && line === stop.line && column === stop.column;
  });
}

/**
 * What the transforms and the end of a build say of `files` on `view`: each file planned as its transform plans it, then its
 * `resolve` calls checked. The graphs are those of the one analysis the plans share: planning each file on what it imports
 * would analyse a container once for every file that reaches it. `thrown` holds what stopped that analysis.
 *
 * `refusal`: the files import one the analysis cannot read, and are planned with no graph. The transform of a file that declares
 * a container stops at what was thrown for that one, which is said for the file it names: nothing of such a file is kept.
 */
function planned(host: PluginHost, project: ResolvedProject, view: ProgramView, files: readonly string[], refusal?: { error: unknown }): Findings & { thrown?: { error: unknown } } {
  const errors: AnalysisError[] = [];
  const failures: SerializableDiagnostic[] = [];
  const texts = new Map<string, string>();
  const state = newState();
  const memo: FilterMemo = { entries: new Map() };
  let graphs: DependencyGraph[] | undefined;
  let thrown: { error: unknown } | undefined;
  for (const file of files) {
    const code = diskFiles.read(file) ?? '';
    // A plan asks for the graphs of a file that declares a container, and of no other.
    let refused = false;
    attempt(() => {
      // A script the plugin does not read is refused by its transform, in the words of the terminal.
      if (refusedScriptExtension(moduleExtension(file))) return void transformModule(host, {}, code, file);
      if (callsCanReachNeoSyringe(code, file, { binding: bindingOf(), files: diskFiles, project, memo })) errors.push(...planErrors(project, view, file, state, (build) => {
        if (refusal) {
          refused = true;
          throw refusal.error;
        }
        graphs ??= attempt(build, (error) => {
          thrown = { error };
          throw error;
        });
        // A plan writes into the graphs it gets, and reads those of its file alone: a copy of each for each file is quadratic.
        return graphs.filter((graph) => graph.sourceFileName === file).map(cloneGraph);
      }));
      // A transform that throws checks no `resolve` call.
      if (textCallsResolve(code) || code.includes('defineBuilderConfig')) texts.set(file, code);
    }, (error) => {
      if (!refused) failures.push(failureOf(error, file));
    });
    if (thrown) return { graphs: [], errors: [], failures: [], thrown };
  }
  errors.push(...usageErrors(host, project.root, view, texts));
  return { graphs: graphs ?? [], errors, failures };
}

/** Each file read with what it imports: for a throw that names no file to leave out. */
function oneByOne(host: PluginHost, session: CompilerSession, project: ResolvedProject): Findings {
  const reads = sourcesOf(session.view()).map((file): Findings => {
    const view = session.view({ entry: file });
    const read = planned(host, project, view, [file]);
    if (!read.thrown) return { ...read, graphs: read.graphs.filter((graph) => graph.sourceFileName === file) };
    const stop = failureOf(read.thrown.error, file);
    return { graphs: [], errors: errorsWhereStopped(project, view, stop), failures: [stop] };
  });
  return { graphs: reads.flatMap((read) => read.graphs), errors: reads.flatMap((read) => read.errors), failures: reads.flatMap((read) => read.failures) };
}

/**
 * The containers and the errors of every file of the session. A container the analyzer cannot read throws for the whole
 * project: the file the throw names is left out of the graphs, with every file that imports it, as a child of a container left
 * out would miss what its parent gives it. The rest is then read again, and the files left out are planned without graphs.
 */
function analyse(host: PluginHost, session: CompilerSession, project: ResolvedProject): Findings {
  const whole = session.view();
  const nameOf = (source: Parameters<typeof whole.syntax.fileNameOf>[0]): string => slashes(whole.syntax.fileNameOf(source));
  const left = new Set<string>();
  const errors: AnalysisError[] = [];
  const failures: SerializableDiagnostic[] = [];
  let imports: { file: string; reaches: Set<string> }[] | undefined;
  let view = whole;
  let refusal: { error: unknown } | undefined;
  for (;;) {
    const read = planned(host, project, view, sourcesOf(view));
    if (!read.thrown) {
      // The whole program: a `resolve` call is checked with every container it can name.
      const others = planned(host, project, whole, sourcesOf(whole).filter((file) => left.has(file)), refusal);
      return { graphs: read.graphs, errors: [...errors, ...read.errors, ...others.errors], failures: [...failures, ...read.failures, ...others.failures] };
    }
    const { fileName } = Object(read.thrown.error) as { fileName?: string };
    if (fileName === undefined) return oneByOne(host, session, project);
    imports ??= whole.sourceFiles().map((source) => ({
      file: nameOf(source),
      reaches: new Set(session.view({ entry: nameOf(source) }).sourceFiles().map(nameOf)),
    }));
    const before = left.size;
    for (const { file, reaches } of imports) if (reaches.has(slashes(fileName))) left.add(file);
    // Nothing more to leave out: the same throw would come back.
    if (left.size === before) return oneByOne(host, session, project);
    refusal = read.thrown;
    const stop = failureOf(read.thrown.error, slashes(fileName));
    errors.push(...errorsWhereStopped(project, whole, stop));
    failures.push(stop);
    view = Object.create(whole, {
      sourceFiles: { value: () => whole.sourceFiles().filter((source) => !left.has(nameOf(source))) },
    }) as ProgramView;
  }
}

/** Where an error is: a container and the partial it extends both give the errors of the partial. */
function placeOf(error: AnalysisError): string {
  const { code, file, line, column } = toStableDiagnostic(error);
  return JSON.stringify([code, file, line, column]);
}

function serialized({ graphs, errors, failures }: Findings): SerializableGraph[] {
  const owned = attributeErrors(graphs, errors);
  const listed = new Set([...owned.values()].flat());
  const alone = [...errors.filter((error) => !listed.has(error)).map((error) => toStableDiagnostic(error)), ...failures];
  const files = [...new Set(alone.map((diagnostic) => diagnostic.file))];
  return [
    ...graphs.map((graph) => serializeGraphWithErrors(graph, owned.get(graph)?.length ? owned.get(graph) : undefined)),
    ...files.map((file) => errorEntry(file, alone.filter((diagnostic) => diagnostic.file === file))),
  ];
}

/** Why the project gives no file to analyse, or `undefined`. */
function refusalOf({ configPath, fileNames, parseErrors, references }: ResolvedProject): string | undefined {
  const blocking = blockingConfigMessage(
    parseErrors.map(({ code, text }) => ({ code, messageText: text })),
    { flattenDiagnosticMessageText: (text) => String(text) },
  );
  if (blocking !== undefined) return `${configPath}: ${blocking}`;
  if (fileNames.length > 0) return undefined;
  return references.length > 0
    ? `NEO_PROJECT_REFERENCES_UNSUPPORTED: ${configPath} includes no file and its "references" are not followed: ${references.join(', ')}.`
    : `${configPath} includes no file.`;
}

/** A `tsconfig.json` as TypeScript reads it: comments and trailing commas. `undefined` for a text that is no object. */
function configOf(text: string): Record<string, unknown> | undefined {
  const bare = text
    .replace(/^\uFEFF/, '')
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string: string | undefined) => string ?? '')
    .replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string: string | undefined) => string ?? '');
  return attempt(() => Object(JSON.parse(bare)) as Record<string, unknown>, () => undefined);
}

/** The files `extends` can name, one that is missing included. A package is not followed. */
function basesOf(file: string, config: Record<string, unknown> | undefined): string[] {
  return [config?.extends].flat()
    .filter((base): base is string => typeof base === 'string' && (base.startsWith('.') || path.isAbsolute(base)))
    .flatMap((base) => {
      const named = path.resolve(path.dirname(file), base);
      return named.endsWith('.json') ? [named] : [named, `${named}.json`];
    });
}

/** The value of `key` in `file` or in what it extends, the last base first, with the folder of the file that writes it. */
function declared(
  configs: ReadonlyMap<string, Record<string, unknown> | undefined>,
  file: string,
  key: 'include' | 'exclude' | 'files',
  seen = new Set<string>(),
): { folder: string; value: unknown[] } | undefined {
  if (seen.has(file)) return undefined;
  seen.add(file);
  const config = configs.get(file);
  const value = config?.[key];
  if (Array.isArray(value)) return { folder: path.dirname(file), value };
  for (const base of basesOf(file, config).reverse()) {
    const found = declared(configs, base, key, seen);
    if (found) return found;
  }
  return undefined;
}

/** The folder an `include` pattern searches: what comes before its first wildcard. */
function folderOfPattern(pattern: string): SourceFolder {
  const parts = pattern.replace(/\\/g, '/').split('/');
  const wild = parts.findIndex((part) => /[*?]/.test(part));
  if (wild !== -1) return { path: parts.slice(0, wild).join('/') || '/', deep: parts.length - wild > 1 || parts[wild] === '**' };
  return path.extname(pattern) === '' ? { path: pattern, deep: true } : { path: path.dirname(pattern), deep: false };
}

/** Whether an `exclude` pattern takes a path, read as TypeScript reads one: a folder goes with all it holds. */
function excluderOf(patterns: readonly string[]): (file: string) => boolean {
  const matchers = patterns.map((pattern) => {
    const source = slashes(pattern).replace(/\/$/, '')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/|\*\*|\*|\?/g, (wild) => (wild === '**/' ? '(?:[^/]+/)*' : wild === '**' ? '.*' : wild === '*' ? '[^/]*' : '[^/]'));
    return new RegExp(`^${source}(?:/|$)`);
  });
  return (file) => matchers.some((matcher) => matcher.test(slashes(file)));
}

/**
 * The folders of the configuration: of each file it reads, a base that is missing included, and of its `include`. A
 * `deno.json` takes every file of its folder.
 */
function configFolders(configPath: string): SourceFolder[] {
  const root = path.resolve(configPath);
  const reads = attempt(() => bindingOf().configChain(configPath), () => []);
  const configs = new Map(reads.map(({ file, text }) => [path.resolve(file), configOf(text)]));
  const files = [root, ...configs.keys(), ...[...configs].flatMap(([file, config]) => basesOf(file, config))];
  const folders = files.map((file) => ({ path: path.dirname(file), deep: false }));
  if (/^deno\.jsonc?$/.test(path.basename(root))) return [...folders, { path: path.dirname(root), deep: true }];
  const written = (key: 'include' | 'exclude'): string[] | undefined => {
    const found = declared(configs, root, key);
    // `${configDir}` is the folder of the configuration that is read, not of the one that writes it.
    return found?.value
      .filter((pattern): pattern is string => typeof pattern === 'string')
      .map((pattern) => path.resolve(found.folder, pattern.replace('${configDir}', path.dirname(root))));
  };
  const excluded = excluderOf(written('exclude') ?? []);
  const include = written('include');
  if (include === undefined) {
    return declared(configs, root, 'files') === undefined ? [...folders, { path: path.dirname(root), deep: true, excluded }] : folders;
  }
  return [...folders, ...include.map((pattern) => ({ ...folderOfPattern(pattern), excluded }))];
}

/** The folders of the files of the program and of those a broken import could be. */
function programFolders(session: CompilerSession, errors: readonly AnalysisError[]): SourceFolder[] {
  const view = session.view();
  return [...view.sourceFiles().map((source) => view.syntax.fileNameOf(source)), ...missingImportFiles(errors)]
    .filter((file) => !file.includes('/node_modules/'))
    .map((file) => ({ path: path.dirname(file), deep: false }));
}

function analysed(host: PluginHost, project: ResolvedProject): ProjectReading {
  const session = openProjectSession(host.state, project, { declarations: host.state.declarationSources });
  try {
    const view = session.view();
    const missing = project.fileNames.find((name) => view.sourceFile(name) === undefined);
    if (missing !== undefined) throw new Error(`${project.configPath} lists a file that cannot be read: ${missing}.`);
    noteAnalysisBuilt(host.state);
    const read = analyse(host, session, project);
    // The check of the resolve calls of a `compatible` project only warns of an unknown container.
    const errors = [...new Map(read.errors.map((error) => [placeOf(error), error])).values()]
      .filter((error) => host.options.validation !== 'compatible' || error.code !== 'NEO_UNKNOWN_CONTAINER');
    // A thrown failure of a file that has its findings says the same thing again, with no position.
    const found = new Set(errors.map((error) => slashes(error.origin.file)));
    const findings: Findings = { graphs: read.graphs, errors, failures: read.failures.filter((failure) => !found.has(failure.file)) };
    return { graphs: serialized(findings), folders: [...configFolders(project.configPath), ...programFolders(session, findings.errors)] };
  } finally {
    closeSession(host.state, session);
  }
}

/** The project of the dev server read from the disk. It never throws: a project that cannot be analysed is its own error. */
export function readProject(host: PluginHost, root: string): ProjectReading {
  let configPath: string | undefined;
  return attempt(() => {
    configPath = host.project ? path.resolve(root, host.project) : bindingOf().findProject(root);
    const project = bindingOf().resolveProject({ cwd: root, project: host.project });
    configPath = project.configPath;
    const refusal = refusalOf(project);
    if (refusal !== undefined) throw new Error(refusal);
    return analysed(host, project);
  }, (error) => {
    const file = configPath ?? path.join(root, 'tsconfig.json');
    return { graphs: [errorEntry(file, [failureOf(error, file)])], folders: configPath === undefined ? [] : configFolders(configPath) };
  });
}
