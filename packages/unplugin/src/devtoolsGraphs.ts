import * as path from 'node:path';
import {
  Analyzer,
  attributeErrors,
  toStableDiagnostic,
  type AnalysisContext,
  type AnalysisError,
  type DependencyGraph,
} from '@djodjonx/neosyringe-core/analyzer';
import { cloneGraph, planFileTransform, type TransformState } from '@djodjonx/neosyringe-core/app';
import { diskFiles, type CompilerSession, type ProgramView, type ResolvedProject } from '@djodjonx/neosyringe-core/context';
import { serializeGraphWithErrors, type SerializableDiagnostic, type SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import { noteAnalysisBuilt } from './analysisCache';
import { bindingOf } from './compilerBinding';
import { blockingConfigMessage } from './configMessage';
import type { PluginHost } from './hostState';
import { callsCanReachNeoSyringe, type FilterMemo } from './markerUtils';
import { missingImportFiles } from './missingImports';
import { closeSession, moduleExtension, openProjectSession, plainJavaScriptExtension, refusedScriptExtension } from './session';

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

/** The findings of the analysis, and the view a file was read on: its analysis is done, and is not done again. */
interface Analysed extends Findings {
  viewOf: (file: string) => ProgramView;
}

const isDeclaration = (file: string): boolean => /\.d\.[cm]?ts$/.test(file);

/**
 * What the transform of a file refuses and the analysis does not say: a token call, and a script the plugin does not read.
 * Each file a call can reach a marker from is planned as its transform plans it, on the analysis already made: planning each
 * file on what it imports would analyse a container once for every file that reaches it.
 */
function refusalsOfTransforms(analysed: Analysed, view: ProgramView, project: ResolvedProject, context: AnalysisContext): Pick<Findings, 'errors' | 'failures'> {
  const errors: AnalysisError[] = [];
  const failures: SerializableDiagnostic[] = [];
  const state: TransformState = { registeredTokens: new Set(), usedTokens: new Map(), generatedContainerVars: new Set() };
  const memo: FilterMemo = { entries: new Map() };
  const graphs = new Map<string, DependencyGraph[]>();
  for (const graph of analysed.graphs) {
    const file = (graph.sourceFileName ?? '').replace(/\\/g, '/');
    graphs.set(file, [...(graphs.get(file) ?? []), graph]);
  }
  for (const source of view.sourceFiles()) {
    const file = view.syntax.fileNameOf(source).replace(/\\/g, '/');
    if (file.includes('/node_modules/') || isDeclaration(file)) continue;
    const code = diskFiles.read(file) ?? '';
    const extension = moduleExtension(file);
    const refused = refusedScriptExtension(extension);
    if (refused && plainJavaScriptExtension(extension) && !code.includes('@djodjonx/neosyringe')) continue;
    attempt(() => {
      const options = refused ? {} : project.options;
      if (!callsCanReachNeoSyringe(code, file, { binding: bindingOf(), files: diskFiles, project: { options }, memo })) return;
      // The words of the transform (`refuseScript`, hostHooks.ts).
      if (refused) throw new Error(`[NeoSyringe] ${extension} is not supported. Supported extensions: .ts, .tsx.`);
      const plan = planFileTransform({
        view: analysed.viewOf(file),
        file,
        context,
        options: {
          debugHelpers: false,
          testOverrides: false,
          tsconfig: project.configPath,
          dependenciesOf: () => [],
          state,
          // A plan writes into the graphs it gets, and reads those of its file alone.
          graphsOf: () => (graphs.get(file) ?? []).map(cloneGraph),
        },
      });
      if (plan.kind === 'transform') errors.push(...plan.diagnostics);
    }, (error) => {
      failures.push(failureOf(error, file));
    });
  }
  return { errors, failures };
}

/** Where an error is: two readings of one refusal give it twice. */
function placeOf(error: AnalysisError): string {
  const { code, file, line, column } = toStableDiagnostic(error);
  return JSON.stringify([code, file, line, column]);
}

/** `findings` with what the transforms refuse and it does not hold yet. */
function withRefusals(findings: Findings, refusals: Pick<Findings, 'errors' | 'failures'>): Findings {
  const places = new Set(findings.errors.map(placeOf));
  const errors = [...findings.errors];
  for (const error of refusals.errors) {
    const place = placeOf(error);
    if (!places.has(place)) errors.push(error);
    places.add(place);
  }
  // A thrown refusal of a file that has its findings says the same thing again, with no position.
  const found = new Set(errors.map((error) => error.origin.file.replace(/\\/g, '/')));
  const said = new Set(findings.failures.map((failure) => failure.file));
  const failures = refusals.failures.filter((failure) => !found.has(failure.file) && !said.has(failure.file));
  return { graphs: findings.graphs, errors, failures: [...findings.failures, ...failures] };
}

const slashes = (file: string): string => file.replace(/\\/g, '/');

/**
 * The graphs when a container the analyzer cannot read throws for the whole project. The file the throw names is left out,
 * with every file that imports it, as their transforms refuse them: a child of a container left out would miss what its
 * parent gives it. The rest is read again, once. `undefined` when a throw names no file that can be left out.
 */
function graphsWithout(session: CompilerSession, context: AnalysisContext, thrown: unknown): { graphs: DependencyGraph[]; failures: SerializableDiagnostic[] } | undefined {
  const view = session.view();
  const nameOf = (source: Parameters<typeof view.syntax.fileNameOf>[0]): string => slashes(view.syntax.fileNameOf(source));
  const imports = view.sourceFiles().map((source) => ({
    file: nameOf(source),
    reaches: new Set(session.view({ entry: nameOf(source) }).sourceFiles().map(nameOf)),
  }));
  const left = new Set<string>();
  const failures: SerializableDiagnostic[] = [];
  let error = thrown;
  for (;;) {
    const { fileName } = Object(error) as { fileName?: string };
    if (fileName === undefined || left.has(slashes(fileName))) return undefined;
    for (const { file, reaches } of imports) if (reaches.has(slashes(fileName))) left.add(file);
    failures.push(failureOf(error, slashes(fileName)));
    const rest = Object.create(view, {
      sourceFiles: { value: () => view.sourceFiles().filter((source) => !left.has(nameOf(source))) },
    }) as ProgramView;
    try {
      return { graphs: new Analyzer(rest, context).extractAll(), failures };
    } catch (next) {
      error = next;
    }
  }
}

/**
 * The containers and the errors of every file of the session, in one analysis. A container the analyzer refuses can throw
 * for the whole project: its file is then left out, or each file read with what it imports, so that the others keep their
 * graphs.
 */
function analyse(session: CompilerSession, context: AnalysisContext): Analysed {
  const view = session.view();
  const analyzer = new Analyzer(view, context);
  const failures: SerializableDiagnostic[] = [];
  const entries = new Map<string, ProgramView>();
  const entryOf = (file: string): ProgramView => {
    const own = entries.get(file) ?? session.view({ entry: file });
    entries.set(file, own);
    return own;
  };
  const perFile = <T>(read: (own: Analyzer, file: string) => T[]): T[] => view.sourceFiles()
    .map((source) => slashes(view.syntax.fileNameOf(source)))
    .filter((file) => diskFiles.read(file)?.includes('defineBuilderConfig'))
    .flatMap((file) => attempt(() => read(new Analyzer(entryOf(file), context), file), (error) => {
      failures.push(failureOf(error, file));
      return [];
    }));
  const errors = attempt(() => analyzer.extractAllErrors(), () => perFile((own, file) => own.extractForFile(file).errors));
  const graphs = attempt(() => analyzer.extractAll(), (thrown) => {
    const rest = graphsWithout(session, context, thrown);
    if (rest === undefined) return perFile((own, file) => own.extractAll().filter((graph) => graph.sourceFileName === file));
    failures.push(...rest.failures);
    return rest.graphs;
  });
  // A thrown failure of a file that has its findings says the same thing again, with no position.
  const found = new Set(errors.map((error) => error.origin.file.replace(/\\/g, '/')));
  return { graphs, errors, failures: failures.filter((failure) => !found.has(failure.file)), viewOf: (file) => entries.get(file) ?? view };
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
    const context: AnalysisContext = { root: project.root, validation: 'strict' };
    const read = analyse(session, context);
    const findings = withRefusals(read, refusalsOfTransforms(read, session.view(), project, context));
    // The transforms are strict, and the check of the resolve calls of a `compatible` project only warns here.
    if (host.options.validation === 'compatible') findings.errors = findings.errors.filter((error) => error.code !== 'NEO_UNKNOWN_CONTAINER');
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
