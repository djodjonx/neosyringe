import { fixHintOfError, toStableDiagnostic, type AnalysisError, type ContainerLookup, type DiagnosticCode } from '@djodjonx/neosyringe-core/analyzer';
import { relative } from 'node:path';

export interface CliArgs {
  project: string | undefined;
  json: boolean;
  /** Path to write HTML output, true for default filename, false if not requested. */
  graph: string | true | false;
  mermaid: boolean;
  /** Output path for protocol v1. Requires `--contract-version`. */
  tokensManifest: string | undefined;
  /** Explicit token contract. Not the package version. */
  contractVersion: string | undefined;
  /** Token to explain (`--explain <token>`). */
  explain: string | undefined;
  /** Container key or name that narrows `--explain` (`--container <name|key>`). */
  container: string | undefined;
  /** Path to write the retention report, true for stdout, false if not requested. */
  retentionReport: string | true | false;
  /** Exit 0 when the project holds no container. */
  allowEmpty: boolean;
  help: boolean;
}

/** Usage text printed by `--help`. */
export const CLI_USAGE = `Usage: neosyringe-check [options]

Validates the dependency injection graph of a TypeScript project.

Options:
  -p, --project <path>          tsconfig.json or deno.json to analyze, or a folder (default: ./tsconfig.json)
  --json                        machine-readable output, schemaVersion 1
  --allow-empty                 exit 0 when the project holds no container
  --graph [path]                write the HTML dependency graph
  --mermaid                     print the Mermaid diagrams on stdout, as Markdown (validation still runs)
  --tokens-manifest <path>      write the tokens manifest (needs --contract-version)
  --contract-version <version>  explicit token contract version (needs --tokens-manifest)
  --explain <token>             tell why a token is kept (simple name or full token id)
  --container <name|key>        narrow --explain to one container (containerKey first, then name)
  --retention-report [path]     write the versioned retention report to path, or print it to stdout
  --help                        print this text

Commands:
  build [-p, --project <path>]  compile a tsc-only project on TypeScript 7.1: validates the containers, generates them
                                in the JavaScript it writes under the tsconfig outDir, with source maps on the original
                                sources. A container error prints the report of the check and writes no file. A type error
                                follows noEmitOnError and exits 1. Exit 1 on TypeScript 5.9 and 6.0: build with ts-patch there.
  doctor [--json] [--probe-build] [-p, --project <path>]
                                check the environment: typescript, NeoSyringe packages, package exports,
                                the tsconfig and the integration declared in the bundler config.
                                Read-only. Exit 1 when a check is an error, 0 otherwise (warning and unknown
                                are printed, they do not fail). A flag other than --json, --project,
                                --probe-build, --help is a usage error (exit 2).
                                --probe-build (opt-in) builds a generated marker, in a temporary directory, with the
                                plugin and esbuild the project resolves: it proves the installed plugin, not the
                                wiring of your config, and runs no code of the project but those two packages.

--explain exits 0 when the token is found, 1 when it is absent or when --container matches no container
(that result carries containerFound: false). --explain is exclusive: with --retention-report, --graph or
--mermaid it is a usage error (exit 2).
--retention-report <path> writes the file and still validates. --retention-report alone prints only the
report on stdout (banner and errors go to stderr) and cannot be combined with --json or --mermaid.
--mermaid prints Markdown on stdout: one title and one Mermaid code block per container.
Validation still runs (exit 1 on errors, else 0).
--mermaid cannot be combined with --json (exit 2).
A flag without its value, or --container without --explain, is a usage error (exit 2).
An unknown argument, a positional argument or a --name=value form is a usage error (exit 2).
The retention report gives causes and paths only: no size attribution.
`;

/** Ends a usage error that has to name `--help` in the `fatal` of `--json` too. */
export const HELP_HINT = 'Run with --help for the flags.';

/** True when `value` is a flag value: present and not another flag (`--x` or `-x`). */
function isValue(value: string | undefined): value is string {
  return value !== undefined && !value.startsWith('-');
}

/** Parses CLI arguments. Pure and side-effect free — easy to unit test. */
export function parseArgs(argv: string[]): CliArgs {
  let project: string | undefined;
  let json = false;
  let graph: string | true | false = false;
  let mermaid = false;
  let tokensManifest: string | undefined;
  let contractVersion: string | undefined;
  let explain: string | undefined;
  let container: string | undefined;
  let retentionReport: string | true | false = false;
  let allowEmpty = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--project' || argv[i] === '-p') && argv[i + 1]) {
      project = argv[i + 1];
    }
    if (argv[i] === '--json') {
      json = true;
    }
    if (argv[i] === '--graph') {
      const next = argv[i + 1];
      graph = isValue(next) ? next : true;
    }
    if (argv[i] === '--mermaid') {
      mermaid = true;
    }
    if (argv[i] === '--tokens-manifest' && argv[i + 1]) {
      tokensManifest = argv[i + 1];
    }
    if (argv[i] === '--contract-version' && argv[i + 1]) {
      contractVersion = argv[i + 1];
    }
    if (argv[i] === '--explain' && isValue(argv[i + 1])) {
      explain = argv[i + 1];
    }
    if (argv[i] === '--container' && isValue(argv[i + 1])) {
      container = argv[i + 1];
    }
    if (argv[i] === '--retention-report') {
      const next = argv[i + 1];
      retentionReport = isValue(next) ? next : true;
    }
    if (argv[i] === '--allow-empty') {
      allowEmpty = true;
    }
    if (argv[i] === '--help') {
      help = true;
    }
  }

  if (tokensManifest?.startsWith('--')) tokensManifest = '';
  if (contractVersion?.startsWith('--')) contractVersion = undefined;
  return { project, json, graph, mermaid, tokensManifest, contractVersion, explain, container, retentionReport, allowEmpty, help };
}

/**
 * The first misuse of the new flags, or undefined. Pure: the caller prints it and exits 2.
 * `argv` is needed because `parseArgs` drops a flag that has no value.
 */
export function findUsageError(argv: string[], args: CliArgs): string | undefined {
  const unknown = findUnknownArgument(argv);
  if (unknown !== undefined) return unknown;
  if (argv.includes('--explain') && args.explain === undefined) {
    return '--explain needs a token (a simple name or a full token id).';
  }
  if (argv.includes('--container') && args.container === undefined) {
    return '--container needs a container name or key.';
  }
  if (args.container !== undefined && args.explain === undefined) {
    return '--container only narrows --explain; it has no effect alone.';
  }
  if (args.explain !== undefined && (args.retentionReport !== false || args.graph !== false || args.mermaid)) {
    return '--explain cannot be combined with --retention-report, --graph or --mermaid.';
  }
  if (args.retentionReport === true && (args.json || args.mermaid)) {
    return '--retention-report without a path prints the report to stdout; give it a path to combine it with --json or --mermaid.';
  }
  if (args.json && args.mermaid) {
    return '--mermaid prints the diagram on stdout; it cannot be combined with --json.';
  }
  // `--explain` reads neither manifest option. An empty value is no value.
  if (args.explain === undefined && Boolean(args.tokensManifest) !== Boolean(args.contractVersion)) {
    const [given, missing] = args.tokensManifest ? ['--tokens-manifest', '--contract-version'] : ['--contract-version', '--tokens-manifest'];
    return `${given} needs ${missing}. ${HELP_HINT}`;
  }
  return undefined;
}

/** True when the first argument selects the `doctor` command. */
export function isDoctorCommand(argv: string[]): boolean {
  return argv[0] === 'doctor';
}

/** True when the first argument selects the `build` command. */
export function isBuildCommand(argv: string[]): boolean {
  return argv[0] === 'build';
}

/**
 * The first misuse of `build`, or undefined. `argv` is what follows `build`. Pure: the caller prints it and exits 2.
 * `build` takes `--help` and `--project <path>` (or `-p`) and nothing else.
 */
export function findBuildUsageError(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i] ?? '';
    if (argument === '--help') continue;
    if (argument === '--project' || argument === '-p') {
      if (!isValue(argv[i + 1])) return `build: ${argument} needs a tsconfig path.`;
      i += 1;
      continue;
    }
    return `build: unknown argument ${argument}. It takes --project <path>.`;
  }
  return undefined;
}

/**
 * The first misuse of `doctor`, or undefined. `argv` is what follows `doctor`. Pure: the caller prints it and exits 2.
 * `doctor` takes `--json`, `--help`, `--probe-build` and `--project <path>` (or `-p`) and nothing else.
 */
export function findDoctorUsageError(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i] ?? '';
    if (argument === '--json' || argument === '--help' || argument === '--probe-build') continue;
    if (argument === '--project' || argument === '-p') {
      if (!isValue(argv[i + 1])) return `doctor: ${argument} needs a tsconfig path.`;
      i += 1;
      continue;
    }
    return `doctor: unknown argument ${argument}. It takes --json, --probe-build and --project <path>.`;
  }
  return undefined;
}

const NO_VALUE = new Set(['--json', '--mermaid', '--help', '--allow-empty']);
const REQUIRED = new Set(['--project', '-p', '--tokens-manifest', '--contract-version']);
const CONSUMED = new Set(['--explain', '--container']);
const OPTIONAL = new Set(['--graph', '--retention-report']);
const VALUE_TAKING = new Set(['--project', '-p', '--tokens-manifest', '--contract-version', '--explain', '--container', '--graph', '--retention-report']);

function missingRequired(flag: string): string {
  if (flag === '-p' || flag === '--project') return `${flag} needs a tsconfig path.`;
  return `${flag} needs a value.`;
}

/**
 * The first argument the main command does not take, or undefined.
 * `--explain` and `--container` without a value are left to `findUsageError`, so those messages stay as they are.
 */
export function findUnknownArgument(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i] ?? '';
    const equals = argument.indexOf('=');
    if (equals !== -1 && argument.startsWith('-')) {
      const name = argument.slice(0, equals);
      const value = argument.slice(equals + 1);
      if (VALUE_TAKING.has(name)) return `unknown argument ${argument}. Write ${name} ${value}.`;
      return `unknown argument ${argument}.`;
    }
    if (NO_VALUE.has(argument)) continue;
    if (REQUIRED.has(argument)) {
      const next = argv[i + 1];
      if (!isValue(next)) return missingRequired(argument);
      i += 1;
      continue;
    }
    if (OPTIONAL.has(argument) || CONSUMED.has(argument)) {
      if (isValue(argv[i + 1])) i += 1;
      continue;
    }
    return `unknown argument ${argument}.`;
  }
  return undefined;
}

/** Version of the `--json` report. Bump on a breaking change of its shape. Adding a field is not one. */
export const REPORT_SCHEMA_VERSION = 1;

export interface JsonReportError {
  /** Stable machine contract. Absent only for errors that have no code yet. */
  code?: DiagnosticCode;
  severity: 'error' | 'warning';
  file: string;
  line: number;
  column: number;
  type: string;
  message: string;
  containerId?: string;
  /** Name of that container, when known. */
  containerName?: string;
  /** Source file of that container, relative to the working directory, when known. */
  containerFile?: string;
  token?: string;
  chain?: string[];
  /** One targeted fix, from the same converter as the text report. Absent when the error has no code. */
  hint?: string;
}

export interface JsonReport {
  schemaVersion: 1;
  ok: boolean;
  errorCount: number;
  errors: JsonReportError[];
  /** Root names of the tsconfig. Absent when no tsconfig was read. */
  filesAnalyzed?: number;
  /** Builders found. Absent when the program was not built. */
  containerCount?: number;
}

/** Counts known when the run stops. `containerCount` is set only after the program exists. */
export interface ReportCounts {
  filesAnalyzed: number;
  containerCount?: number;
}

/** Report for a failure that stops the run before any validation. */
export function buildFatalReport(message: string, counts?: ReportCounts): JsonReport & { fatal: string } {
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    ok: false,
    errorCount: 0,
    errors: [],
    fatal: message,
    ...(counts?.filesAnalyzed !== undefined ? { filesAnalyzed: counts.filesAnalyzed } : {}),
    ...(counts?.containerCount !== undefined ? { containerCount: counts.containerCount } : {}),
  };
}

/**
 * Builds a machine-readable report for `--json` mode, suitable for CI
 * integration (e.g. `neosyringe-check --json | jq '.errors'`).
 * Code and severity come from the shared stable diagnostic, never from the message.
 */
export function buildJsonReport(errors: AnalysisError[], cwd: string, lookup?: ContainerLookup, counts?: ReportCounts): JsonReport {
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    ok: errors.length === 0,
    errorCount: errors.length,
    errors: errors.map(err => {
      const diagnostic = toStableDiagnostic(err, lookup);
      const hint = fixHintOfError(err, lookup);
      return {
        ...(diagnostic.code !== undefined ? { code: diagnostic.code } : {}),
        severity: diagnostic.severity,
        file: relative(cwd, diagnostic.file).replace(/\\/g, '/'),
        line: diagnostic.line,
        column: diagnostic.column,
        type: diagnostic.type,
        message: diagnostic.message,
        ...(diagnostic.containerId !== undefined ? { containerId: diagnostic.containerId } : {}),
        ...(diagnostic.containerName !== undefined ? { containerName: diagnostic.containerName } : {}),
        ...(diagnostic.containerFile !== undefined ? { containerFile: relative(cwd, diagnostic.containerFile).replace(/\\/g, '/') } : {}),
        ...(diagnostic.token !== undefined ? { token: diagnostic.token } : {}),
        ...(diagnostic.chain !== undefined ? { chain: diagnostic.chain } : {}),
        ...(hint !== undefined ? { hint } : {}),
      };
    }),
    ...(counts !== undefined ? { filesAnalyzed: counts.filesAnalyzed, containerCount: counts.containerCount } : {}),
  };
}
