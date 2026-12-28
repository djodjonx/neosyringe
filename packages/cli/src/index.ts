#!/usr/bin/env node
/**
 * NeoSyringe CLI
 *
 * Validates the dependency injection graph for a TypeScript project.
 * Detects circular dependencies, missing bindings, duplicate registrations,
 * and type mismatches — across all container configurations in the project.
 *
 * @example
 * ```bash
 * npx neosyringe-check
 * npx neosyringe-check --project ./tsconfig.build.json
 * npx neosyringe-check --json   # machine-readable output for CI
 * npx neosyringe-check --explain UserService   # why is this token kept?
 * npx neosyringe-check --retention-report retention.json
 * npx neosyringe-check doctor   # versions, tsconfig, package exports and the declared integration
 * ```
 */
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Analyzer, containerLookupOf, snapshotFor } from '@djodjonx/neosyringe-core/analyzer';
import { SUPPORTED_TYPESCRIPT, type CompilerBinding, type ProgramView, type ResolvedProject, type ViewHooks } from '@djodjonx/neosyringe-core/context';
import { parseArgs, buildJsonReport, buildFatalReport, findBuildUsageError, findUsageError, findDoctorUsageError, isBuildCommand, isDoctorCommand, CLI_USAGE, HELP_HINT, type CliArgs, type ReportCounts } from './report';
import { buildNeedsSevenMessage, buildProject, isEmittingSession } from './build';
import { renderTextReport } from './diagnostics';
import { buildDoctorReport, doctorResult, probeMarkerBuild, renderDoctorText, runDoctor, selectedBinding, type DoctorResult } from './doctor';
import type { AnalysisError, ContainerLookup, DependencyGraph } from '@djodjonx/neosyringe-core/analyzer';
import { renderRetentionReport, runExplain, writeRetentionReport } from './explain';
import { exportGraphHtml, exportMermaid } from './graphExport';
import { projectPathOf } from './projectPath';
import { emitTokensManifest } from './tokensManifest';

/**
 * Names the container that owns each error (see `containerLookupOf`). This only enriches the
 * report: when the graphs cannot be built, the errors are still reported without names.
 */
function lookupFor(errors: AnalysisError[], graphs: () => DependencyGraph[]): ContainerLookup | undefined {
  if (errors.length === 0) return undefined;
  try {
    return containerLookupOf(graphs());
  } catch {
    return undefined;
  }
}

/** Given each binding a command reads with. */
type Keep = (binding: CompilerBinding) => void;

/**
 * Runs `body`, then closes every binding it kept and waits until their compiler processes have exited, on success and on failure.
 * A process that is only closed can outlive this one.
 */
async function withCompilers(body: (keep: Keep) => number | Promise<number>): Promise<number> {
  const kept: CompilerBinding[] = [];
  try {
    return await body((binding) => {
      kept.push(binding);
    });
  } finally {
    for (const binding of kept) binding.close?.();
    await Promise.all(kept.map((binding) => binding.ended?.()));
  }
}

/** `doctor` of a folder with no project file: its `tsconfig` error names what was looked for. An `unknown` check stays. */
function withMissingProject(result: DoctorResult, message: string): DoctorResult {
  return doctorResult(result.checks.map((check) => (check.id === 'tsconfig' && check.status === 'error' ? { ...check, message } : check)));
}

/** `doctor`: reads the environment, never the application. Exit 1 when a check is an error, 2 on a usage error. */
async function runDoctorCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(CLI_USAGE);
    return 0;
  }
  const usageError = findDoctorUsageError(argv);
  if (usageError) {
    if (args.json) {
      console.log(JSON.stringify(buildFatalReport(usageError)));
    } else {
      console.error(`❌ ${usageError}\n   Run with --help for the flags.`);
    }
    return 2;
  }
  return withCompilers(async (keep) => {
    const found = projectPathOf(process.cwd(), args.project);
    const report = runDoctor({ cwd: process.cwd(), project: 'missing' in found ? args.project : found.project, onBinding: keep });
    const first = 'missing' in found ? withMissingProject(report, found.missing) : report;
    // Opt-in: one more check that builds a marker of its own with the project's plugin and esbuild.
    const result = argv.includes('--probe-build')
      ? doctorResult([...first.checks, await probeMarkerBuild(process.cwd())])
      : first;
    console.log(args.json ? JSON.stringify(buildDoctorReport(result)) : renderDoctorText(result));
    return result.exitCode;
  });
}

/** `build`: compiles the project on TypeScript 7.1 with its containers generated. Exit 1 on 5.9 and 6.0, which keep ts-patch, and on any error. */
async function runBuildCommand(argv: string[]): Promise<number> {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(CLI_USAGE);
    return 0;
  }
  const usageError = findBuildUsageError(argv);
  if (usageError) {
    console.error(`❌ ${usageError}\n   Run with --help for the flags.`);
    return 2;
  }
  const binding = selectCompiler(args);
  if (typeof binding === 'number') return binding;
  if (binding.id !== 'typescript-native') {
    reportFailure(args, buildNeedsSevenMessage(binding.version));
    return 1;
  }
  return withCompilers(async (keep) => {
    keep(binding);
    const cwd = process.cwd();
    const read = withProjectFile(args, cwd);
    if (typeof read === 'number') return read;
    const context = { args: read, cwd, info: console.log, keep };
    const project = openProject(binding, context);
    if (typeof project === 'number') return project;
    try {
      const session = binding.openSession(project);
      try {
        if (!isEmittingSession(session)) {
          reportFailure(args, buildNeedsSevenMessage(binding.version));
          return 1;
        }
        const view = session.view();
        const missing = project.fileNames.find((name) => view.sourceFile(name) === undefined);
        if (missing !== undefined) {
          reportFailure(args, `${project.configPath} lists a file that cannot be read: ${missing}.`, { filesAnalyzed: project.fileNames.length });
          return 1;
        }
        // A project with no container still compiles: the check that none was found is for `neosyringe-check`, not for a build.
        const checked = analyseView(view, project, { ...context, args: { ...read, allowEmpty: true } });
        if (checked !== 0) return checked;
        return await buildProject(session, view, project, context);
      } finally {
        session.close();
      }
    } catch (error: unknown) {
      // A compiler process that died is no defect of this tool: its message, with no stack. Core's public entry has no class for it.
      if (!(error instanceof Error) || error.name !== 'CompilerProcessError') throw error;
      reportFailure(args, error.message);
      return 1;
    }
  });
}

/**
 * `process.exit` drops bytes still queued on a full pipe. Leave once both streams have accepted
 * an empty write. A failed write calls its callback and then emits `error`. That callback does
 * not count: the `error` listener is what exits, so a reader that closes the pipe still ends.
 */
function exitWhenFlushed(code: number): void {
  process.exitCode = code;
  let stdoutDone = false;
  let stderrDone = false;
  let stopped = false;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    process.exit(code);
  };
  const finish = (): void => {
    if (stdoutDone && stderrDone) stop();
  };
  process.stdout.on('error', stop);
  process.stderr.on('error', stop);
  process.stdout.write('', (err) => {
    if (err) return;
    stdoutDone = true;
    finish();
  });
  process.stderr.write('', (err) => {
    if (err) return;
    stderrDone = true;
    finish();
  });
}

/** A failure, as the JSON report with `extra` counts, or as `text` (default `❌ <message>`). */
function reportFailure(args: CliArgs, message: string, extra?: ReportCounts, text: string = `❌ ${message}`): void {
  if (args.json) {
    console.log(JSON.stringify(extra === undefined ? buildFatalReport(message) : buildFatalReport(message, extra)));
  } else {
    console.error(text);
  }
}

/** `--help` and a usage error end the run before any project is read. Undefined when the run goes on. */
function usageOutcome(argv: string[], args: CliArgs): number | undefined {
  if (args.help) {
    console.log(CLI_USAGE);
    return 0;
  }
  const usageError = findUsageError(argv, args);
  if (!usageError) return undefined;
  // A message that names `--help` itself, for `fatal`, keeps the same two lines in text.
  reportFailure(args, usageError, undefined, `❌ ${usageError.replace(` ${HELP_HINT}`, '')}\n   ${HELP_HINT}`);
  return 2;
}

/** `args` with a folder given to `--project` replaced by its project file, or 1 when the folder holds none. */
function withProjectFile(args: CliArgs, cwd: string): CliArgs | number {
  const found = projectPathOf(cwd, args.project);
  if ('missing' in found) {
    reportFailure(args, `[NeoSyringe] ${found.missing}`);
    return 1;
  }
  return { ...args, project: found.project };
}

/** The binding of the TypeScript installed beside this tool, which is not always the one beside core. 1 when it is unsupported. */
function selectCompiler(args: CliArgs): CompilerBinding | number {
  const selected = selectedBinding();
  if ('unsupported' in selected) {
    reportFailure(args, selected.unsupported);
    return 1;
  }
  if (selected.unknown) {
    console.error(`[neosyringe-check] typescript ${selected.binding.version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`);
  }
  return selected.binding;
}

/** The project to analyse, or 1 when its config cannot be read or names no file. Prints the project and the notes on its references. */
function openProject(binding: CompilerBinding, { args, cwd, info }: RunContext): ResolvedProject | number {
  let project: ResolvedProject;
  try {
    project = binding.resolveProject({ cwd, project: args.project, hint: 'Use --project <path>.' });
  } catch (error: unknown) {
    reportFailure(args, error instanceof Error ? error.message : String(error));
    return 1;
  }
  const { configPath: tsconfigPath, fileNames, parseErrors, references } = project;
  if (!args.json) info(`Analyzing project: ${tsconfigPath}`);

  if (parseErrors.length > 0) {
    const messages = parseErrors.map(e => e.text);
    if (args.json) {
      console.log(JSON.stringify(buildFatalReport(messages.join('\n'), { filesAnalyzed: fileNames.length })));
    } else {
      console.error('❌ TypeScript config errors:');
      messages.forEach(m => console.error(`   ${m}`));
    }
    return 1;
  }

  // Root names only. A references-only tsconfig has none, and its references are not opened.
  if (fileNames.length === 0) {
    const message = references.length > 0
      ? `NEO_PROJECT_REFERENCES_UNSUPPORTED: ${tsconfigPath} includes no file and its "references" are not followed: ${references.join(', ')}. Run neosyringe-check -p <path> for each project, or list their files in "include".`
      : `${tsconfigPath} includes no file.`;
    reportFailure(args, message, { filesAnalyzed: 0 });
    return 1;
  }

  if (references.length > 0) {
    console.error(`NEO_PROJECT_REFERENCES_UNSUPPORTED: ${tsconfigPath} lists "references" that are not followed: ${references.join(', ')}. Run neosyringe-check -p <path> for each project, or list their files in "include". The root project is still analysed.`);
  }
  return project;
}

/** What every step of a run needs: the flags, the working directory and where the progress lines go. */
interface RunContext {
  readonly args: CliArgs;
  readonly cwd: string;
  readonly info: (message: string) => void;
  readonly keep: Keep;
}

/** What the analysis of one project holds for the steps that report it. */
interface Analysis extends RunContext {
  readonly analyzer: Analyzer;
  readonly filesAnalyzed: number;
  readonly containerCount: number;
  readonly errors: AnalysisError[];
  readonly graphsOnce: () => DependencyGraph[];
  readonly view: ProgramView;
}

/** Writes the tokens manifest when asked and when the graph is valid. True when the write failed and the run must end with 1. */
function manifestFailed(analysis: Analysis): boolean {
  const { args, errors, cwd, info, filesAnalyzed, containerCount } = analysis;
  if (args.tokensManifest === undefined && args.contractVersion === undefined) return false;
  if (errors.length > 0) return false;
  try {
    const written = emitTokensManifest({
      tokensManifest: args.tokensManifest,
      contractVersion: args.contractVersion,
      project: args.project,
      cwd,
      program: analysis.view,
      onBinding: analysis.keep,
    });
    if (!args.json) info(`tokens manifest written to: ${written}`);
    return false;
  } catch (error: unknown) {
    reportFailure(args, error instanceof Error ? error.message : String(error), { filesAnalyzed, containerCount });
    return true;
  }
}

/** The retention report: on stdout, or in a file. It never skips validation. */
function printRetention(analysis: Analysis): void {
  const { args, cwd, info } = analysis;
  if (args.retentionReport === true) {
    console.log(renderRetentionReport(analysis.graphsOnce(), cwd));
  } else if (args.retentionReport !== false) {
    const written = writeRetentionReport(analysis.graphsOnce(), args.retentionReport, cwd);
    if (!args.json) info(`retention report written to: ${written}`);
  }
}

/** Graph export: HTML file and Mermaid diagram. It runs independently of validation output. */
function exportGraphs(analysis: Analysis): void {
  const { args, cwd, info, errors } = analysis;
  if (args.graph === false && !args.mermaid) return;
  const allGraphs = analysis.graphsOnce();
  if (args.graph !== false) {
    const filePath = exportGraphHtml(allGraphs, args.graph, cwd, errors);
    if (!args.json) info(`📊 Graph written to: ${filePath}`);
  }
  if (args.mermaid) {
    console.log(exportMermaid(allGraphs));
  }
}

/** The exit code and the report of a validated project: JSON, or the text of the errors, or the pass line. */
function finish(analysis: Analysis): number {
  const { args, errors, cwd, filesAnalyzed, containerCount } = analysis;
  if (args.json) {
    if (manifestFailed(analysis)) return 1;
    console.log(JSON.stringify(buildJsonReport(errors, cwd, lookupFor(errors, analysis.graphsOnce), { filesAnalyzed, containerCount })));
    return errors.length > 0 ? 1 : 0;
  }
  if (errors.length > 0) {
    console.error(`\n❌ Validation failed — ${errors.length} error(s) found:\n`);
    console.error(renderTextReport(errors, cwd, lookupFor(errors, analysis.graphsOnce)));
    console.error('');
    return 1;
  }
  if (manifestFailed(analysis)) return 1;
  analysis.info('✅ Validation passed! No errors found.');
  return 0;
}

/** Validates the project and reports. */
function validateProject(
  { args, cwd, info, keep, view, analyzer, filesAnalyzed, containerCount, tsconfigPath }: Omit<Analysis, 'errors' | 'graphsOnce'> & { tsconfigPath: string },
): number {
  if (!args.json) info('🔍 Validating all dependency containers...');
  const errors = analyzer.extractAllErrors();
  if (!args.json) info(`Analysed ${filesAnalyzed} file(s), ${containerCount} container(s).`);
  if (errors.length === 0 && containerCount === 0 && !args.allowEmpty) {
    const message = `No container found in ${filesAnalyzed} file(s) of ${tsconfigPath}: nothing was validated. Pass --allow-empty if this project has none.`;
    reportFailure(args, message, { filesAnalyzed, containerCount });
    return 1;
  }
  let cachedGraphs: DependencyGraph[] | undefined;
  const analysis: Analysis = { args, cwd, info, keep, analyzer, filesAnalyzed, containerCount, errors, view, graphsOnce: () => (cachedGraphs ??= analyzer.extractAll()) };
  printRetention(analysis);
  exportGraphs(analysis);
  return finish(analysis);
}

/** Analyses an opened project. Any failure that is not a finding becomes the unexpected-error report. */
function analyseView(view: ProgramView, project: ResolvedProject, { args, cwd, info, keep }: RunContext, hooks?: ViewHooks): number {
  // The project is the tsconfig that is analysed, not the folder the CLI was started from: the declaration files of
  // this project are its own, and its ids are relative to it, as the plugin reads them.
  const context = { root: project.root, validation: 'strict' } as const;
  const analyzer = new Analyzer(view, context);
  const filesAnalyzed = project.fileNames.length;
  let containerCount: number | undefined;
  try {
    hooks?.viewOpened(view);
    containerCount = snapshotFor(view, context).collection().discovery.length;
    // Explain reads the recorded retention. It does not validate.
    if (args.explain !== undefined) {
      const explained = runExplain(analyzer.extractAll(), args.explain, { container: args.container, json: args.json, cwd });
      console.log(explained.output);
      return explained.exitCode;
    }
    return validateProject({ args, cwd, info, keep, view, analyzer, filesAnalyzed, containerCount, tsconfigPath: project.configPath });
  } catch (e: unknown) {
    const message = describeUnexpected(e, cwd);
    if (args.json) {
      console.log(JSON.stringify(buildFatalReport(message, {
        filesAnalyzed,
        ...(containerCount !== undefined ? { containerCount } : {}),
      })));
    } else {
      console.error(`\n❌ Unexpected error: ${message}`);
    }
    return 1;
  }
}

/**
 * CLI entry point.
 * Reads tsconfig.json (or --project override), analyzes all containers,
 * and reports any validation errors.
 */
export function run(argv: string[], hooks?: ViewHooks): number | Promise<number> {
  if (isDoctorCommand(argv)) {
    return runDoctorCommand(argv.slice(1));
  }
  if (isBuildCommand(argv)) {
    return runBuildCommand(argv.slice(1));
  }
  const args = parseArgs(argv);
  const cwd = process.cwd();
  const early = usageOutcome(argv, args);
  if (early !== undefined) return early;

  const binding = selectCompiler(args);
  if (typeof binding === 'number') return binding;

  // `--retention-report` with no path, `--mermaid` and `--explain`: stdout holds
  // the document only, so every progress line goes to stderr.
  const info = (args.retentionReport === true || args.mermaid || args.explain !== undefined) ? console.error : console.log;

  return withCompilers((keep) => {
    keep(binding);
    const read = withProjectFile(args, cwd);
    if (typeof read === 'number') return read;
    return checkProject(binding, { args: read, cwd, info, keep }, hooks);
  });
}

/** Opens the project on one view, analyses it and closes the view. */
function checkProject(binding: CompilerBinding, context: RunContext, hooks?: ViewHooks): number {
  const project = openProject(binding, context);
  if (typeof project === 'number') return project;

  const view = binding.openView(project);
  try {
    const missing = project.fileNames.find((name) => view.sourceFile(name) === undefined);
    if (missing !== undefined) {
      reportFailure(context.args, `${project.configPath} lists a file that cannot be read: ${missing}.`, { filesAnalyzed: project.fileNames.length });
      return 1;
    }
    return analyseView(view, project, context, hooks);
  } finally {
    view.close();
  }
}

/** A positioned failure keeps `file:line:column`. Any other failure keeps its message. */
function describeUnexpected(error: unknown, cwd: string): string {
  const message = error instanceof Error ? error.message : String(error);
  if (typeof error === 'object' && error !== null) {
    const positioned = error as { fileName?: unknown; line?: unknown; character?: unknown };
    if (
      typeof positioned.fileName === 'string'
      && typeof positioned.line === 'number'
      && typeof positioned.character === 'number'
    ) {
      const file = path.relative(cwd, positioned.fileName).replace(/\\/g, '/');
      return `${file}:${positioned.line + 1}:${positioned.character + 1} ${message}`;
    }
  }
  return message;
}

/** True when `entry` is this module. A missing path is compared as text. */
export function cliEntryMatches(entry: string, modulePath: string): boolean {
  try {
    return realpathSync(entry) === realpathSync(modulePath);
  } catch {
    return path.resolve(entry) === path.resolve(modulePath);
  }
}

function isCliEntry(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return cliEntryMatches(entry, fileURLToPath(import.meta.url));
}

if (isCliEntry()) {
  void Promise.resolve()
    .then(() => run(process.argv.slice(2)))
    .then((code) => {
      exitWhenFlushed(code);
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error : String(error));
      exitWhenFlushed(1);
    });
}
