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
import * as ts from 'typescript';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Analyzer, containerLookupOf, resolveProjectConfig, snapshotFor } from '@djodjonx/neosyringe-core/analyzer';
import { TSContext, SUPPORTED_TYPESCRIPT, checkTypeScript, unsupportedTypeScriptMessage } from '@djodjonx/neosyringe-core/context';
import { parseArgs, buildJsonReport, buildFatalReport, findUsageError, findDoctorUsageError, isDoctorCommand, CLI_USAGE } from './report';
import { renderTextReport } from './diagnostics';
import { buildDoctorReport, doctorResult, probeMarkerBuild, renderDoctorText, runDoctor } from './doctor';
import type { AnalysisError, ContainerLookup, DependencyGraph } from '@djodjonx/neosyringe-core/analyzer';
import { renderRetentionReport, runExplain, writeRetentionReport } from './explain';
import { exportGraphHtml, exportMermaid } from './graphExport';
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
  const first = runDoctor({ cwd: process.cwd(), project: args.project });
  // Opt-in: one more check that builds a marker of its own with the project's plugin and esbuild.
  const result = argv.includes('--probe-build')
    ? doctorResult([...first.checks, await probeMarkerBuild(process.cwd())])
    : first;
  console.log(args.json ? JSON.stringify(buildDoctorReport(result)) : renderDoctorText(result));
  return result.exitCode;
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

/**
 * CLI entry point.
 * Reads tsconfig.json (or --project override), analyzes all containers,
 * and reports any validation errors.
 */
function run(argv: string[]): number | Promise<number> {
  if (isDoctorCommand(argv)) {
    return runDoctorCommand(argv.slice(1));
  }
  const args = parseArgs(argv);
  const { project: projectArg, json, graph, mermaid } = args;
  const cwd = process.cwd();

  if (args.help) {
    console.log(CLI_USAGE);
    return 0;
  }

  const usageError = findUsageError(argv, args);
  if (usageError) {
    if (json) {
      console.log(JSON.stringify(buildFatalReport(usageError)));
    } else {
      console.error(`❌ ${usageError}\n   Run with --help for the flags.`);
    }
    return 2;
  }

  if (checkTypeScript(ts.version) === 'unsupported') {
    const message = unsupportedTypeScriptMessage(ts.version);
    if (json) {
      console.log(JSON.stringify(buildFatalReport(message)));
    } else {
      console.error(`❌ ${message}`);
    }
    return 1;
  }

  if (checkTypeScript(ts.version) === 'unknown') {
    console.error(`[neosyringe-check] typescript ${ts.version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`);
  }

  // `--retention-report` with no path, `--mermaid` and `--explain`: stdout holds
  // the document only, so every progress line goes to stderr.
  const info = (args.retentionReport === true || mermaid || args.explain !== undefined) ? console.error : console.log;

  let tsconfigPath: string;
  let projectRoot: string;
  let options: ts.CompilerOptions;
  let fileNames: string[];
  let parseErrors: readonly ts.Diagnostic[];
  let references: string[];
  try {
    const resolved = resolveProjectConfig(cwd, projectArg, 'Use --project <path>.');
    tsconfigPath = resolved.configPath;
    projectRoot = resolved.root;
    options = resolved.options;
    fileNames = resolved.fileNames;
    parseErrors = resolved.parseErrors;
    references = resolved.references;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (json) {
      console.log(JSON.stringify(buildFatalReport(message)));
    } else {
      console.error(`❌ ${message}`);
    }
    return 1;
  }

  if (!json) info(`Analyzing project: ${tsconfigPath}`);

  if (parseErrors.length > 0) {
    const messages = parseErrors.map(e => ts.flattenDiagnosticMessageText(e.messageText, '\n'));
    if (json) {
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
    if (json) {
      console.log(JSON.stringify(buildFatalReport(message, { filesAnalyzed: 0 })));
    } else {
      console.error(`❌ ${message}`);
    }
    return 1;
  }

  if (references.length > 0) {
    console.error(`NEO_PROJECT_REFERENCES_UNSUPPORTED: ${tsconfigPath} lists "references" that are not followed: ${references.join(', ')}. Run neosyringe-check -p <path> for each project, or list their files in "include". The root project is still analysed.`);
  }

  // The project is the tsconfig that is analysed, not the folder the CLI was started from: the declaration files of
  // this project are its own, and its ids are relative to it, as the plugin reads them.
  return TSContext.runWithProjectRoot(projectRoot, () => {
    const program = ts.createProgram(fileNames, options);
    const missing = fileNames.find((name) => program.getSourceFile(name) === undefined);
    if (missing !== undefined) {
      const message = `${tsconfigPath} lists a file that cannot be read: ${missing}.`;
      if (json) {
        console.log(JSON.stringify(buildFatalReport(message, { filesAnalyzed: fileNames.length })));
      } else {
        console.error(`❌ ${message}`);
      }
      return 1;
    }
    const analyzer = new Analyzer(program);

    const filesAnalyzed = fileNames.length;
    let containerCount: number | undefined;
    try {
      containerCount = snapshotFor(program, 'strict').collection().discovery.length;
      // Explain reads the recorded retention. It does not validate.
      if (args.explain !== undefined) {
        const run = runExplain(analyzer.extractAll(), args.explain, { container: args.container, json, cwd });
        console.log(run.output);
        return run.exitCode;
      }

      if (!json) info('🔍 Validating all dependency containers...');
      const errors = analyzer.extractAllErrors();
      if (!json) info(`Analysed ${filesAnalyzed} file(s), ${containerCount} container(s).`);
      if (errors.length === 0 && containerCount === 0 && !args.allowEmpty) {
        const message = `No container found in ${filesAnalyzed} file(s) of ${tsconfigPath}: nothing was validated. Pass --allow-empty if this project has none.`;
        if (json) {
          console.log(JSON.stringify(buildFatalReport(message, { filesAnalyzed, containerCount })));
        } else {
          console.error(`❌ ${message}`);
        }
        return 1;
      }

      let cachedGraphs: DependencyGraph[] | undefined;
      const graphsOnce = (): DependencyGraph[] => (cachedGraphs ??= analyzer.extractAll());

      // The retention report never skips validation: the file is written, then the normal flow continues.
      if (args.retentionReport === true) {
        console.log(renderRetentionReport(graphsOnce(), cwd));
      } else if (args.retentionReport !== false) {
        const written = writeRetentionReport(graphsOnce(), args.retentionReport, cwd);
        if (!json) info(`retention report written to: ${written}`);
      }

      const writeManifest = (): boolean => {
        if (args.tokensManifest === undefined && args.contractVersion === undefined) return false;
        if (errors.length > 0) return false;
        try {
          const written = emitTokensManifest({
            tokensManifest: args.tokensManifest,
            contractVersion: args.contractVersion,
            project: projectArg,
            cwd,
            program,
          });
          if (!json) info(`tokens manifest written to: ${written}`);
          return false;
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          if (json) {
            console.log(JSON.stringify(buildFatalReport(message, { filesAnalyzed, containerCount })));
          } else {
            console.error(`❌ ${message}`);
          }
          return true;
        }
      };

      // Graph export — runs independently of validation output
      if (graph !== false || mermaid) {
        const allGraphs = graphsOnce();
        if (graph !== false) {
          const filePath = exportGraphHtml(allGraphs, graph, cwd, errors);
          if (!json) info(`📊 Graph written to: ${filePath}`);
        }
        if (mermaid) {
          console.log(exportMermaid(allGraphs));
        }
      }

      if (json) {
        if (writeManifest()) return 1;
        console.log(JSON.stringify(buildJsonReport(errors, cwd, lookupFor(errors, graphsOnce), { filesAnalyzed, containerCount })));
        return errors.length > 0 ? 1 : 0;
      }

      if (errors.length > 0) {
        console.error(`\n❌ Validation failed — ${errors.length} error(s) found:\n`);
        console.error(renderTextReport(errors, cwd, lookupFor(errors, graphsOnce)));
        console.error('');
        return 1;
      }

      if (writeManifest()) return 1;
      info('✅ Validation passed! No errors found.');
      return 0;
    } catch (e: unknown) {
      const message = describeUnexpected(e, cwd);
      if (json) {
        console.log(JSON.stringify(buildFatalReport(message, {
          filesAnalyzed,
          ...(containerCount !== undefined ? { containerCount } : {}),
        })));
      } else {
        console.error(`\n❌ Unexpected error: ${message}`);
      }
      return 1;
    }
  });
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
