import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { Analyzer, collectTokenEntries, snapshotFor, type AnalysisError } from '../../../packages/core/src/analyzer/index';
import { normalizeDiagnostic } from '../../../packages/core/src/analyzer/errors/stableDiagnostic';
import { GraphValidator, Generator, snapshotOfFiles } from '../../../packages/core/src/generator/index';
import { TSContext } from '../../../packages/core/src/TSContext';
import { buildJsonReport } from '../../../packages/cli/src/report';
import { writeTokensManifest } from '../../../packages/core/src/generator/tokensManifest';
import {
  corpusOptions,
  entryOf,
  EXPECTED_DIR,
  GOLDEN_ROOT,
  portable,
  sourceDirOf,
  sourceFilesOf,
  storedPath,
  TSCONFIG,
  type Debug,
  type Emitter,
  type GoldenCase,
} from './golden-corpus';
import { assertDistFresh } from './execute-fixture';
import { bindingOfRun, closeView, openProgramView, projectOf } from './program-view';
import type { ProgramView } from '../../../packages/core/src/compiler';

/**
 * What the tool produces for one corpus case. Every function returns the text that is stored, with no absolute path:
 * a path is relative to the corpus root and written with `/`.
 */

/** The one case that is analysed in `compatible` mode: `NEO_CLOSED_REQUIRES_STRICT` fires nowhere else. */
export function validationOf(golden: GoldenCase): 'strict' | 'compatible' {
  return golden.name === 'diag-NEO_CLOSED_REQUIRES_STRICT' ? 'compatible' : 'strict';
}

const hostFiles = new Map<string, ts.SourceFile>();

/** A compiler host that reads the TypeScript lib once for the whole run. */
function sharedHost(options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
    if (!fileName.includes('/node_modules/typescript/')) return read(fileName, languageVersion, onError, shouldCreate);
    const key = `${fileName}@${String(languageVersion)}`;
    let file = hostFiles.get(key);
    if (file === undefined) {
      file = read(fileName, languageVersion, onError, shouldCreate);
      if (file !== undefined) hostFiles.set(key, file);
    }
    return file;
  };
  return host;
}

/**
 * The classic program of a case, for the hosts that are classic by nature (tests/ci runs on the classic workspace): the language
 * service plugin and the span checks. A test of tests/e2e hands core `viewOf`, never this.
 */
export function programOf(golden: GoldenCase): ts.Program {
  const options = corpusOptions();
  return ts.createProgram([entryOf(golden)], options, sharedHost(options));
}

/** The options of the corpus project in the form of the binding of this run. */
function corpusViewOptions(): unknown {
  return projectOf(TSCONFIG).options;
}

/**
 * The program of a case as the binding of the run reads it, which is what core gets in every host: a view the caller closes with
 * `closeView` when it is done (or the end of the file does).
 */
export function viewOf(golden: GoldenCase): ProgramView {
  return openProgramView({ files: {}, roots: [entryOf(golden)], options: corpusViewOptions() });
}

export function diagnosticsOf(golden: GoldenCase): string {
  const view = viewOf(golden);
  try {
    const errors = new Analyzer(view, { root: GOLDEN_ROOT, validation: validationOf(golden) }).extractAllErrors();
    return `${JSON.stringify(errors.map(diagnosticRow), null, 2)}\n`;
  } finally {
    closeView(view);
  }
}

/** One diagnostic as another compiler binding reported it, with the file as the compiler spelled it. */
export interface RawDiagnostic {
  code: string;
  severity: string;
  message: string;
  file: string;
  start: number;
  length: number;
}

/** The text stored in `diagnostics.json`, from the diagnostics of a binding that holds no `ts.Program`. */
export function diagnosticsText(rows: readonly RawDiagnostic[]): string {
  const stored = rows.map((row) => ({ code: row.code, severity: row.severity, message: portable(row.message), file: storedPath(row.file), start: row.start, length: row.length }));
  return `${JSON.stringify(stored, null, 2)}\n`;
}

function diagnosticRow(error: AnalysisError): Record<string, unknown> {
  const normalized = normalizeDiagnostic(error);
  const start = normalized.start;
  return {
    code: normalized.code,
    severity: normalized.severity,
    message: portable(error.message),
    file: storedPath(normalized.file),
    start,
    length: error.origin.length,
  };
}

interface Generated {
  code: string;
  copies: unknown[];
}

/** The output of every container of the case, in the order the analyzer finds them. A refusal is stored as a comment. */
export function generate(golden: GoldenCase, emitter: Emitter, debug: Debug): Generated {
  const view = viewOf(golden);
  try {
    return generateFrom(view, golden, emitter, debug);
  } finally {
    closeView(view);
  }
}

function generateFrom(view: ProgramView, golden: GoldenCase, emitter: Emitter, debug: Debug): Generated {
  const outputDir = path.join(EXPECTED_DIR, golden.name);
  const analyzer = new Analyzer(view, { root: GOLDEN_ROOT, validation: validationOf(golden) });
  const parts: string[] = [];
  const copies: unknown[] = [];
  // What the plugin holds for the build: the text of every file of the program. A graph has no tree to copy from.
  const snapshot = snapshotOfFiles(new Map(view.sourceFiles().map((file) => [view.syntax.fileNameOf(file), view.syntax.fullTextOf(file)])));
  let graphs: ReturnType<Analyzer['extractAll']> = [];
  try {
    graphs = analyzer.extractAll();
  } catch (error) {
    parts.push(`// refused: ${portable(messageOf(error)).split('\n')[0]}\n`);
  }
  for (const graph of graphs) {
    try {
      new GraphValidator().validate(graph);
      const rendered = new Generator(graph, {
        directSymbolNames: false,
        outputDir,
        debugHelpers: debug === 'on',
        testOverrides: false,
        emitter,
        identity: { root: GOLDEN_ROOT },
        provenance: { snapshot },
      }).generateRendered();
      parts.push(rendered.code);
      copies.push(...rendered.copies);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      parts.push(`// refused: ${portable(message).split('\n')[0]}\n`);
    }
  }
  return { code: portable(parts.join('\n')), copies: JSON.parse(portable(JSON.stringify(copies))) as unknown[] };
}

export function generatedCode(golden: GoldenCase, emitter: Emitter, debug: Debug): string {
  return generate(golden, emitter, debug).code;
}

export function copiesOf(golden: GoldenCase, emitter: Emitter): string {
  return `${JSON.stringify(generate(golden, emitter, 'off').copies, null, 2)}\n`;
}

interface BuildPlugin {
  transform(code: string, id: string): unknown;
  buildEnd(): void;
}
interface PluginModule {
  neoSyringePlugin: { vite: (options?: { project?: string; validation?: 'strict' | 'compatible' }) => BuildPlugin };
}
interface TransformerModule {
  default: (
    program: ts.Program,
    host: ts.CompilerHost | undefined,
    config: { project?: string },
    extras: { ts: typeof ts },
  ) => ts.Program;
}

async function builtPlugin(): Promise<PluginModule> {
  assertDistFresh(path.join(process.cwd(), 'packages/unplugin/dist/index.mjs'), path.join(process.cwd(), 'packages/unplugin/src'));
  return await import('../../../packages/unplugin/dist/index.mjs') as unknown as PluginModule;
}

async function builtTransformer(): Promise<TransformerModule> {
  assertDistFresh(path.join(process.cwd(), 'packages/unplugin/dist/transformer.mjs'), path.join(process.cwd(), 'packages/unplugin/src'));
  return await import('../../../packages/unplugin/dist/transformer.mjs') as unknown as TransformerModule;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A failed build is stored as a comment holding its first line, so the failure is locked as well. */
function refusal(error: unknown): string {
  return `// build failed: ${portable(messageOf(error)).split('\n')[0]}\n`;
}

function mapText(map: unknown): string {
  const value = (typeof map === 'string' ? JSON.parse(map) : map) as Record<string, unknown> | null;
  if (value === null || value === undefined) return 'null\n';
  const clean = JSON.parse(portable(JSON.stringify(value))) as Record<string, unknown>;
  if (Array.isArray(clean.sources)) clean.sources = (clean.sources as string[]).map((source) => storedPath(source));
  if (typeof clean.file === 'string') clean.file = storedPath(clean.file);
  return `${JSON.stringify(clean, null, 2)}\n`;
}

export interface PluginOutput {
  code: string;
  map: string;
}

/** What the plugin gave for a file, as a child process that ran it reports it: the text and the map, or the message of the error. */
export type RawPluginResult = { code: string; map: unknown } | { error: string } | null;

/** The stored `plugin.js` and `plugin.js.map` of a result: the same text `pluginOutputOf` stores, for a plugin that ran elsewhere. */
export function pluginOutputFrom(result: RawPluginResult): PluginOutput {
  if (result === null || (!('error' in result) && typeof result.code !== 'string')) return { code: '// not transformed\n', map: 'null\n' };
  if ('error' in result) return { code: refusal(new Error(result.error)), map: 'null\n' };
  return { code: portable(result.code), map: mapText(result.map) };
}

/** The bundler plugin on the entry of the case: the transformed text and its source map. */
export async function pluginOutputOf(golden: GoldenCase): Promise<PluginOutput> {
  const { neoSyringePlugin } = await builtPlugin();
  const entry = entryOf(golden);
  const plugin = neoSyringePlugin.vite({ project: TSCONFIG, validation: validationOf(golden) });
  try {
    const output = plugin.transform(readFileSync(entry, 'utf8'), entry) as { code?: string; map?: unknown } | string | null | undefined;
    plugin.buildEnd();
    if (typeof output === 'string') return { code: portable(output), map: 'null\n' };
    if (output === null || output === undefined || typeof output.code !== 'string') return { code: '// not transformed\n', map: 'null\n' };
    return { code: portable(output.code), map: mapText(output.map) };
  } catch (error) {
    return { code: refusal(error), map: 'null\n' };
  }
}

/** The ts-patch transformer on the entry of the case: the JavaScript tsc emits for it. */
export async function transformerOutputOf(golden: GoldenCase): Promise<string> {
  const { default: transformer } = await builtTransformer();
  const options: ts.CompilerOptions = { ...corpusOptions(), outDir: path.join(GOLDEN_ROOT, 'out'), rootDir: path.dirname(entryOf(golden)), declaration: false };
  const host = sharedHost(options);
  const entry = entryOf(golden);
  try {
    const program = transformer(ts.createProgram([entry], options, host), host, { project: TSCONFIG }, { ts });
    const emitted = new Map<string, string>();
    const result = program.emit(undefined, (fileName, text) => {
      emitted.set(storedPath(fileName), text);
    });
    const first = ts.flattenDiagnosticMessageText(program.getGlobalDiagnostics()[0]?.messageText ?? '', '\n');
    if (result.emitSkipped) return `// build failed: ${portable(first)}\n`;
    const js = [...emitted].find(([file]) => file.endsWith(`${path.basename(entry, '.ts')}.js`));
    return portable(js?.[1] ?? '// nothing emitted\n');
  } catch (error) {
    return refusal(error);
  } finally {
    TSContext.reset();
  }
}

/** `buildJsonReport` for the whole corpus project, as the CLI writes it. */
export function cliReportOf(): string {
  const project = projectOf(TSCONFIG);
  const view = openProgramView({ files: {}, roots: project.fileNames, options: project.options });
  try {
    const context = { root: GOLDEN_ROOT, validation: 'strict' } as const;
    const errors = new Analyzer(view, context).extractAllErrors();
    const report = buildJsonReport(errors, GOLDEN_ROOT, undefined, { filesAnalyzed: project.fileNames.length, containerCount: snapshotFor(view, context).collection().discovery.length });
    return portable(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    closeView(view);
  }
}

/** True when `file` is `dir` or below it. `pathModule` is a parameter so a test can speak for Windows. */
export function isInside(dir: string, file: string, pathModule: Pick<typeof path, 'relative' | 'isAbsolute'> = path): boolean {
  const relative = pathModule.relative(dir, file);
  // Another drive gives an absolute path (Windows), the parent gives `..`.
  return !relative.startsWith('..') && !pathModule.isAbsolute(relative);
}

/**
 * The manifest `writeTokensManifest` builds for one case, read as a package of its own, over the declarations tsc emits
 * for it. A case the manifest refuses (a token held in an exported object, a default export) stores the refusal.
 */
export function tokensManifestOf(golden: GoldenCase): string {
  const scratch = mkdtempSync(path.join(tmpdir(), 'neosyringe-golden-'));
  try {
    const options = { ...corpusOptions(), outDir: path.join(scratch, 'dist'), rootDir: sourceDirOf(golden), emitDeclarationOnly: true, declaration: true };
    // The declarations come from the test's own compiler (the emit is not a port of core); core reads the program with the binding.
    ts.createProgram(sourceFilesOf(golden), options, sharedHost(options)).emit(undefined, (fileName, text) => {
      // The packages the case imports through `paths` are outside rootDir: their declarations are not the case's.
      if (!isInside(scratch, fileName)) return;
      mkdirSync(path.dirname(fileName), { recursive: true });
      writeFileSync(fileName, text);
    }, undefined, true);
    writeFileSync(path.join(scratch, 'package.json'), readFileSync(path.join(GOLDEN_ROOT, 'package.json'), 'utf8'));
    // The same options as the emit above, in the form of the binding: the declaration paths of the program follow outDir and rootDir.
    const viewConfig = path.join(scratch, 'tsconfig.view.json');
    writeFileSync(viewConfig, JSON.stringify({
      extends: TSCONFIG.replace(/\\/g, '/'),
      compilerOptions: { outDir: path.join(scratch, 'dist'), rootDir: sourceDirOf(golden), emitDeclarationOnly: true, declaration: true },
    }));
    const view = openProgramView({ files: {}, roots: sourceFilesOf(golden), options: projectOf(viewConfig).options });
    try {
      const manifest = writeTokensManifest({ entries: collectTokenEntries(view, scratch, GOLDEN_ROOT, bindingOfRun().parseFile), packageRoot: scratch, contractVersion: 'tokens-v1' });
      return portable(`${JSON.stringify(manifest, null, 2)}\n`);
    } catch (error) {
      return `${JSON.stringify({ refused: portable(messageOf(error)).split('\n')[0] }, null, 2)}\n`;
    } finally {
      closeView(view);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export function sourceTextOf(golden: GoldenCase): string {
  return sourceFilesOf(golden).map((file) => readFileSync(file, 'utf8')).join('\n');
}
