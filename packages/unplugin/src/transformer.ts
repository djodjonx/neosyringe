import * as ts from 'typescript';
import type { PluginConfig, ProgramTransformerExtras } from 'ts-patch';
import {
  Analyzer,
  resolveProjectConfig,
  textCallsResolve,
  toTsDiagnostic,
  UnsupportedContainerShapeError,
  type AnalysisError,
} from '@djodjonx/neosyringe-core/analyzer';
import { checkScopeTypes, type ScopeTypes } from '@djodjonx/neosyringe-core/app';
import { selectBinding, TSContext } from '@djodjonx/neosyringe-core/context';
import { resolveDebugFlag, resolveTestOverridesFlag } from '@djodjonx/neosyringe-core/generator';
import { hasNeoSyringeMarkers } from './markerUtils';
import { isResolutionUsageError } from './buildEndUsages';
import { composeSourceDiagnostics, type CreateSource } from './sourceDiagnostics';
import { blockingConfigMessage, rewriteEmittedOutput, runCompilationSession, sessionRoot, type SessionFileMap, type SessionState } from './session';

/**
 * Sets `version` on a source file the transformer made, as TypeScript's own incremental host does
 * (`setGetSourceFileAsHashVersioned`): the hash of the text, from `host.createHash`, else the djb2 hash.
 * A builder program refuses a source file with no `version`, and keeps a file out of its emit while the version stays.
 */
function withVersion(
  sourceFile: ts.SourceFile,
  host: Pick<ts.CompilerHost, 'createHash'>,
  tsInstance: typeof ts,
): ts.SourceFile {
  const djb2 = (tsInstance as { generateDjb2Hash?: (data: string) => string }).generateDjb2Hash;
  const computeHash = host.createHash?.bind(host) ?? djb2;
  if (computeHash === undefined) throw new Error('[neosyringe-transformer] TypeScript offers no hash for a source file version');
  // The incremental host sets `version` on the same object; the public typings of SourceFile do not declare it.
  (sourceFile as ts.SourceFile & { version: string }).version = computeHash(sourceFile.text);
  return sourceFile;
}

/** A source file parsed as the compiler host parses one, its parents set. */
function parsedSource(
  tsInstance: typeof ts,
  fileName: string,
  text: string,
  languageVersion: ts.ScriptTarget | ts.CreateSourceFileOptions,
): ts.SourceFile {
  return tsInstance.createSourceFile(fileName, text, languageVersion, true);
}

/**
 * ts-patch–compatible TypeScript **Program** transformer for NeoSyringe.
 *
 * Runs as a Program transformer (transformProgram: true) so that
 * TypeScript's type checker sees the already-transformed source text.
 * This avoids symbol-binding issues that arise when returning freshly-created
 * source files from a before-transformer.
 *
 * Performs the same two transformations as the bundler plugin:
 * 1. Replaces `defineBuilderConfig(...)` with generated container code
 * 2. Replaces `useInterface<T>()` calls with their tokenId strings
 *
 * Configure in tsconfig.json (requires ts-patch):
 * ```json
 * {
 *   "compilerOptions": {
 *     "plugins": [
 *       { "transform": "@djodjonx/neosyringe-plugin/transformer", "transformProgram": true }
 *     ]
 *   }
 * }
 * ```
 */
function programWithHostTexts(
  program: ts.Program,
  options: ts.CompilerOptions,
  tsInstance: typeof ts,
): ts.Program {
  const texts = new Map<string, string>();
  for (const sourceFile of program.getSourceFiles()) {
    if (!sourceFile.isDeclarationFile) texts.set(sourceFile.fileName, sourceFile.text);
  }
  const host = tsInstance.createCompilerHost(options);
  const readSource = host.getSourceFile.bind(host);
  const readFile = host.readFile.bind(host);
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (fileName) => texts.has(fileName) || fileExists(fileName);
  host.readFile = (fileName) => texts.get(fileName) ?? readFile(fileName);
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) => {
    const text = texts.get(fileName);
    if (text !== undefined) return withVersion(parsedSource(tsInstance, fileName, text, languageVersion), host, tsInstance);
    return readSource(fileName, languageVersion, onError, shouldCreateNewSourceFile);
  };
  return tsInstance.createProgram(program.getRootFileNames(), options, host);
}

/**
 * True inside the TypeScript server of an editor, which completes `sys` to a `ServerHost`: `setImmediate` is one of the members
 * it adds. A language service of a build tool (ts-loader) emits, and keeps the transformer.
 */
function runsInEditor(tsInstance: typeof ts): boolean {
  // TypeScript 7.1 has no `sys`: the version check that follows refuses it by name.
  const sys: object | undefined = tsInstance.sys;
  return sys !== undefined && 'setImmediate' in sys;
}

export default function neoSyringeTransformer(
  program: ts.Program,
  host: ts.CompilerHost | undefined,
  config: PluginConfig,
  { ts: tsInstance }: ProgramTransformerExtras,
): ts.Program {
  // An editor shows the source: over the generated text it finds no hover and reports errors at positions the file does not have.
  if (runsInEditor(tsInstance)) return program;
  // The compiler that runs this transformer is the one whose version is checked.
  const selected = selectBinding({ version: tsInstance.version, module: tsInstance, nativeOnly: 'bundler-plugin' });
  if ('unsupported' in selected) throw new Error(selected.unsupported);
  const compilerOptions = program.getCompilerOptions();
  // Reads a `debug` key from the plugin's own tsconfig.json entry, e.g.
  // { "transform": "@djodjonx/neosyringe-plugin/transformer", "debug": false }.
  // Shares resolveDebugFlag with the bundler entry points (index.ts) so the
  // "forced off in production, no escape hatch" behavior is identical
  // regardless of which one a project uses.
  const emitDebugHelpers = resolveDebugFlag(config.debug);
  const testOverrides = resolveTestOverridesFlag(config.testOverrides);
  const observation = config.observation === true;
  const project = typeof config.project === 'string' && config.project.length > 0 ? config.project : undefined;

  let analysisProgram = program;
  let analysisOptions = compilerOptions;
  let referencesOnly = false;
  if (project) {
    const resolved = resolveProjectConfig(process.cwd(), project);
    const messages = blockingConfigMessage(resolved.parseErrors, tsInstance);
    if (messages !== undefined) {
      throw new Error(`[neosyringe-transformer]\n  ${messages}`);
    }
    referencesOnly = resolved.fileNames.length === 0 && resolved.references.length > 0;
    analysisOptions = resolved.options;
    analysisProgram = programWithHostTexts(program, analysisOptions, tsInstance);
  }

  reportedShapeKeys.clear();
  shapeProgram = analysisProgram;

  const transformedSources = new Map<string, string>();
  const sessionMaps = new Map<string, SessionFileMap>();
  const state = newSessionState();

  // A program in which no file has a marker or a resolve call has nothing to analyse: it is returned as it came.
  const diagnostics: ts.Diagnostic[] = [];
  let canReachNeoSyringe = false;
  const scopeTypes = scopeTypesOf(program);
  for (const sourceFile of analysisProgram.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    if (textCallsResolve(sourceFile.text)) canReachNeoSyringe = true;
    if (!hasNeoSyringeMarkers(sourceFile.text, selected.binding)) continue;
    canReachNeoSyringe = true;
    const id = sourceFile.fileName;
    let output: ReturnType<typeof runCompilationSession>;
    try {
      output = runCompilationSession({
        code: scopeTypes().ignored.get(id) ?? sourceFile.text,
        id,
        project,
        cwd: process.cwd(),
        emitDebugHelpers,
        testOverrides,
        observation,
        devtools: false,
        state,
        errorPrefix: '[neosyringe-transformer]',
        hostProgram: analysisProgram,
        typedTokens: true,
        compilerOptions,
      });
    } catch (error: unknown) {
      if (referencesOnly) throw error;
      diagnostics.push(...diagnosticsOfFailure(error, sourceFile, tsInstance));
      continue;
    }
    if (output.map) {
      const { code, map, layout, copied } = output;
      sessionMaps.set(sourceFile.fileName, { map, originalText: sourceFile.text, code, layout, copied });
    }
    if (output.code !== sourceFile.text) transformedSources.set(sourceFile.fileName, output.code);
  }

  // A resolve / resolveAll / resolveMany call is checked against its container once every file is known,
  // as the bundler plugin does at buildEnd. The same snapshot answers for the whole program.
  const usageErrors = canReachNeoSyringe ? resolutionUsageErrors(analysisProgram, sessionRoot(state, analysisProgram.getCurrentDirectory())) : [];
  for (const error of usageErrors) {
    diagnostics.push(toTsDiagnostic(tsInstance, error, fileNamed(analysisProgram, error.origin.file)));
  }

  if (canReachNeoSyringe) addScopeTypes(scopeTypes(), diagnostics, transformedSources);

  return compiledProgram({ program, compilerOptions, host }, tsInstance, { canReachNeoSyringe, diagnostics, transformedSources, sessionMaps });
}

/**
 * The program the compiler is given: the one that reports the errors of NeoSyringe, the one it came with when no file is
 * rewritten, else the one that reads the transformed texts. Its errors are those of the source. A program that reaches
 * NeoSyringe and reads no rewritten file is given that too: a builder program can hold, from an earlier build, errors that
 * were kept out of its cache. One that reaches it in no file is returned untouched.
 */
function compiledProgram(
  given: { program: ts.Program; compilerOptions: ts.CompilerOptions; host: ts.CompilerHost | undefined },
  tsInstance: typeof ts,
  made: {
    canReachNeoSyringe: boolean;
    diagnostics: readonly ts.Diagnostic[];
    transformedSources: ReadonlyMap<string, string>;
    sessionMaps: ReadonlyMap<string, SessionFileMap>;
  },
): ts.Program {
  const { canReachNeoSyringe, diagnostics, transformedSources, sessionMaps } = made;
  if (diagnostics.length > 0) {
    return withSourcePositions(withNeoDiagnostics(given.program, given.compilerOptions, diagnostics), new Map(), tsInstance);
  }
  if (transformedSources.size === 0) {
    return canReachNeoSyringe ? withSourcePositions(given.program, new Map(), tsInstance) : given.program;
  }
  const rewritten = programWithTransformedTexts(given, tsInstance, transformedSources, sessionMaps);
  return withSourcePositions(rewritten, sessionMaps, tsInstance);
}

/** `program`, its errors given in the source (`sourceDiagnostics.ts`). */
function withSourcePositions(program: ts.Program, records: ReadonlyMap<string, SessionFileMap>, tsInstance: typeof ts): ts.Program {
  const create: CreateSource = (like, text) => {
    const { fileName, languageVersion } = like as ts.SourceFile;
    return parsedSource(tsInstance, fileName, text, languageVersion);
  };
  composeSourceDiagnostics(program, records, create);
  return program;
}

/** The scope check of the program the compiler gave, made at the first ask: once a file of it can reach NeoSyringe. */
function scopeTypesOf(program: ts.Program): () => ScopeTypes {
  let made: ScopeTypes | undefined;
  return () => (made ??= checkScopeTypes(TSContext.view(program)));
}

/**
 * The errors of the source program inside its scope calls are listed: the rewritten program has other types there. A file whose
 * only change is an accepted `@ts-expect-error` is given to the compiler too.
 */
function addScopeTypes(scopes: ScopeTypes, diagnostics: ts.Diagnostic[], transformedSources: Map<string, string>): void {
  diagnostics.push(...scopes.errors.map((error) => error.source as ts.Diagnostic));
  for (const [name, text] of scopes.ignored) {
    if (!transformedSources.has(name)) transformedSources.set(name, text);
  }
}

/**
 * The program whose files named in `transformedSources` carry the transformed text, with an emit that composes the session maps.
 * The base host (which may be an incremental host) serves the files that are not transformed: they keep its versions.
 * The files this function serves carry the version of their transformed text, so a builder program that reuses the previous
 * program sees which of them changed.
 * The root files of the new program are those of `program`, and its options are `compilerOptions`, the ones the caller already holds:
 * the program is not asked for them again: the transformer reads them once, from the program it was given.
 * Its host is the custom host built here, over `host` when there is one.
 */
function programWithTransformedTexts(
  { program, compilerOptions, host }: { program: ts.Program; compilerOptions: ts.CompilerOptions; host: ts.CompilerHost | undefined },
  tsInstance: typeof ts,
  transformedSources: ReadonlyMap<string, string>,
  sessionMaps: ReadonlyMap<string, SessionFileMap>,
): ts.Program {
  const baseHost = host ?? tsInstance.createCompilerHost(compilerOptions);
  const originalGetSourceFile = baseHost.getSourceFile.bind(baseHost);

  const customHost: ts.CompilerHost = {
    ...baseHost,
    getSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile) {
      const transformedText = transformedSources.get(fileName);
      if (transformedText !== undefined) {
        // The version is the hash of the transformed text: the base host's own wrapper only sets it on the
        // files it read, and a builder program refuses a source file with none.
        return withVersion(tsInstance.createSourceFile(fileName, transformedText, languageVersion, true), baseHost, tsInstance);
      }
      return originalGetSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile);
    },
  };

  // The type checker binds symbols against the transformed text.
  const created = tsInstance.createProgram(program.getRootFileNames(), compilerOptions, customHost);
  return withComposedEmit(created, sessionMaps, customHost);
}

function resolutionUsageErrors(program: ts.Program, root: string): AnalysisError[] {
  const analyzer = new Analyzer(program, { root, validation: 'strict' });
  const errors: AnalysisError[] = [];
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile) continue;
    for (const error of analyzer.extractForFile(sourceFile.fileName).errors) {
      if (isResolutionUsageError(error)) errors.push(error);
    }
  }
  return errors;
}

type CarriedFailure = Error & { analysisErrors?: AnalysisError[] };

const reportedShapeKeys = new Set<string>();
let shapeProgram: ts.Program | undefined;

function diagnosticsOfFailure(error: unknown, sourceFile: ts.SourceFile, tsInstance: typeof ts): ts.Diagnostic[] {
  if (!(error instanceof Error)) throw error;
  if (error instanceof UnsupportedContainerShapeError) {
    const shapeKey = `${error.fileName}:${error.line}:${error.character}`;
    if (reportedShapeKeys.has(shapeKey)) return [];
    reportedShapeKeys.add(shapeKey);
    const owner = shapeProgram?.getSourceFile(error.fileName) ?? sourceFile;
    const start = owner.getPositionOfLineAndCharacter(error.line, error.character);
    const length = Math.max(0, error.endOffset - start);
    return [positionedDiagnostic(tsInstance, { file: owner, message: error.message, code: 9994, start, length })];
  }
  const carried = (error as CarriedFailure).analysisErrors;
  if (carried && carried.length > 0 && carried.every((item) => item.origin !== undefined)) {
    return carried.map((item) => toTsDiagnostic(tsInstance, item, item.origin.file === sourceFile.fileName ? sourceFile : fileNamed(shapeProgram, item.origin.file)));
  }
  return [positionedDiagnostic(tsInstance, { file: sourceFile, message: error.message, code: 9999, start: 0, length: 0 })];
}

function positionedDiagnostic(
  tsInstance: typeof ts,
  { file, message, code, start, length }: { file: ts.SourceFile; message: string; code: number; start: number; length: number },
): ts.Diagnostic {
  return {
    file,
    start,
    length,
    messageText: message.startsWith('[NeoSyringe] ') ? message : `[NeoSyringe] ${message}`,
    category: tsInstance.DiagnosticCategory.Error,
    code,
  };
}

/**
 * The program that reports `list` and writes nothing. `noEmitOnError` leaves the refusal to the compiler: a builder program
 * (`incremental`, `--watch`) then keeps the files it owes, and the build after the fix writes them. An `emit` of our own that
 * writes nothing would tell it those files are up to date.
 */
function withNeoDiagnostics(program: ts.Program, compilerOptions: ts.CompilerOptions, list: readonly ts.Diagnostic[]): ts.Program {
  const readGlobalDiagnostics = program.getGlobalDiagnostics.bind(program);
  // A copy: the caller holds the options of the program, and reads them again for its next build.
  const options: ts.CompilerOptions = { ...compilerOptions, noEmitOnError: true };
  Object.assign(program, {
    getCompilerOptions: () => options,
    getGlobalDiagnostics: (cancellationToken?: ts.CancellationToken) => [
      ...readGlobalDiagnostics(cancellationToken),
      ...list,
    ],
  });
  return program;
}

/**
 * The write callback of an emit: `sink` gets what TypeScript passes, the text of an inline map composed with the session maps.
 * TypeScript fixes the six parameters of `ts.WriteFileCallback`, so they are read from the rest of the arguments.
 */
function rewritingWriter(sink: ts.WriteFileCallback, sessions: ReadonlyMap<string, SessionFileMap>): ts.WriteFileCallback {
  return (...args) => {
    const [fileName, text, writeByteOrderMark, onError, sourceFiles, data] = args;
    sink(fileName, rewriteEmittedOutput(fileName, text, sourceFiles, sessions), writeByteOrderMark, onError, sourceFiles, data);
  };
}

function withComposedEmit(
  program: ts.Program,
  sessions: ReadonlyMap<string, SessionFileMap>,
  host: ts.CompilerHost,
): ts.Program {
  const emit = program.emit.bind(program);
  const composed: ts.Program['emit'] = (targetSourceFile, writeFile, cancellationToken, emitOnlyDtsFiles, customTransformers) => {
    const sink: ts.WriteFileCallback = writeFile ?? ((fileName, text, writeByteOrderMark) => {
      host.writeFile(fileName, text, writeByteOrderMark);
    });
    return emit(
      targetSourceFile,
      rewritingWriter(sink, sessions),
      cancellationToken,
      emitOnlyDtsFiles,
      customTransformers,
    );
  };
  // Same program object: callers compare it with ===. Only emit is replaced.
  Object.assign(program, { emit: composed });
  return program;
}

/** The file of an error: the one the program holds under the name of its origin. */
function fileNamed(program: ts.Program | undefined, name: string): ts.SourceFile {
  const file = program?.getSourceFile(name);
  if (file === undefined) throw new Error(`no source file ${name} for the error`);
  return file;
}

/** The state of one program: no token is registered or used, nothing is cached. */
function newSessionState(): SessionState {
  return {
    registeredTokens: new Set(),
    usedTokens: new Map(),
    generatedContainerVars: new Set(),
    devtoolsGraphs: new Map(),
    cachedSources: new Map(),
    filesParsed: 0,
    graphsBuilt: 0,
    declarationSources: new Map(),
  };
}
