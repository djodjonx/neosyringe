import * as path from 'node:path';
import {
  Analyzer,
  attributeErrors,
  toStableDiagnostic,
  type AnalysisContext,
  type AnalysisError,
  type DependencyGraph,
} from '@djodjonx/neosyringe-core/analyzer';
import { diskFiles, type CompilerSession, type ResolvedProject } from '@djodjonx/neosyringe-core/context';
import { serializeGraphWithErrors, type SerializableDiagnostic, type SerializableGraph } from '@djodjonx/neosyringe-ui/serialize';
import { configChainOf, noteAnalysisBuilt } from './analysisCache';
import { bindingOf } from './compilerBinding';
import { blockingConfigMessage } from './configMessage';
import type { PluginHost } from './hostState';
import { missingImportFiles } from './missingImports';
import { closeSession, openProjectSession } from './session';

// What the devtools show: the project as the disk has it now, not the modules the application happened to load.

export interface ProjectReading {
  /** One graph per container, then one entry with no box per file whose errors no container holds. Paths are absolute. */
  graphs: SerializableGraph[];
  /** The files the reading was computed from: a change of one of them asks for another reading. */
  files: string[];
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

/**
 * The containers and the errors of every file of the session, in one analysis. A container the analyzer refuses can throw
 * for the whole project: each file is then read with what it imports, so that the others keep their graphs.
 */
function analyse(session: CompilerSession, context: AnalysisContext): Findings {
  const view = session.view();
  const analyzer = new Analyzer(view, context);
  const failures: SerializableDiagnostic[] = [];
  const perFile = <T>(read: (own: Analyzer, file: string) => T[]): T[] => view.sourceFiles()
    .map((source) => view.syntax.fileNameOf(source).replace(/\\/g, '/'))
    .filter((file) => diskFiles.read(file)?.includes('defineBuilderConfig'))
    .flatMap((file) => attempt(() => read(new Analyzer(session.view({ entry: file }), context), file), (error) => {
      failures.push(failureOf(error, file));
      return [];
    }));
  const errors = attempt(() => analyzer.extractAllErrors(), () => perFile((own, file) => own.extractForFile(file).errors));
  const graphs = attempt(() => analyzer.extractAll(), () => perFile((own, file) => own.extractAll().filter((graph) => graph.sourceFileName === file)));
  // A thrown failure of a file that has its findings says the same thing again, with no position.
  const found = new Set(errors.map((error) => error.origin.file.replace(/\\/g, '/')));
  return { graphs, errors, failures: failures.filter((failure) => !found.has(failure.file)) };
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

/** The files a change of which changes the answer: the configuration, the files of the program and those a broken import could be. */
function filesOf(session: CompilerSession, errors: readonly AnalysisError[]): string[] {
  const view = session.view();
  return [...view.sourceFiles().map((source) => view.syntax.fileNameOf(source)), ...missingImportFiles(errors)]
    .filter((file) => !file.includes('/node_modules/'));
}

/** The configuration and what it extends. A configuration that does not parse names no chain. */
function chainOf(configPath: string): string[] {
  return attempt(() => configChainOf(configPath), () => [configPath]);
}

function analysed(host: PluginHost, project: ResolvedProject): ProjectReading {
  const session = openProjectSession(host.state, project, { declarations: host.state.declarationSources });
  try {
    const view = session.view();
    const missing = project.fileNames.find((name) => view.sourceFile(name) === undefined);
    if (missing !== undefined) throw new Error(`${project.configPath} lists a file that cannot be read: ${missing}.`);
    noteAnalysisBuilt(host.state);
    const findings = analyse(session, { root: project.root, validation: 'strict' });
    // The transforms are strict, and the check of the resolve calls of a `compatible` project only warns here.
    if (host.options.validation === 'compatible') findings.errors = findings.errors.filter((error) => error.code !== 'NEO_UNKNOWN_CONTAINER');
    return { graphs: serialized(findings), files: [...chainOf(project.configPath), ...filesOf(session, findings.errors)] };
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
    return { graphs: [errorEntry(file, [failureOf(error, file)])], files: configPath === undefined ? [] : [configPath] };
  });
}
