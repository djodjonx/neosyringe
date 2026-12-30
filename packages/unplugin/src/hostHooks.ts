import { existsSync, readFileSync, realpathSync } from 'node:fs';
import * as path from 'node:path';
import { textCallsResolve, type AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { diskFiles, SUPPORTED_TYPESCRIPT, type CompilerSession, type ParsedFile } from '@djodjonx/neosyringe-core/context';
import { canonicalPath, configChainOf as readChainOf, releaseGraphCache } from './analysisCache';
import { usageErrorsAtBuildEnd, type BuildEndUsageReport } from './buildEndUsages';
import {
  buildErrorOf,
  firstLocation,
  formatBuildErrors,
  isNeoBuildError,
  keepFileOfLine,
  repeatedErrorOf,
  type BuildLocation,
  type NeoBuildError,
} from './buildErrors';
import { readCompiledTexts } from './bundlerCompilation';
import { unsupportedRollupPlugin } from './bundlerSupport';
import { bindingOf, projectWithoutTsconfig, selectedBinding } from './compilerBinding';
import { callsCanReachNeoSyringe, hasNeoSyringeMarkers } from './markerUtils';
import { missingImportFiles } from './missingImports';
import {
  applyWatchChange,
  isComponentScript,
  isRawComponent,
  liveSession,
  moduleExtension,
  normalizeModuleId,
  plainJavaScriptExtension,
  programFileName,
  refreshSession,
  refusedScriptExtension,
  resolvedProject,
  revalidateSessions,
  runCompilationSession,
  trackSourceText,
} from './session';
import {
  closeSession,
  devtoolsActive,
  ensureFilterMemo,
  environmentName,
  forgetDevtoolsFile,
  hardInvalidateDependents,
  rootDir,
  serverEnvironments,
  textsOf,
  type CompiledBuild,
  type PluginHost,
} from './hostState';
import { componentScript } from './vueScripts';

// The hooks of the plugin. Each takes the host of its instance first: the state and the flags of the build are in it.

export interface TransformHost {
  addWatchFile?(file: string): void;
  /** webpack and Rspack: a file that does not exist, whose creation builds the module again. */
  addMissingFile?(file: string): void;
  warn?(message: string): void;
  /** Rollup and Vite throw from it. esbuild records the error and returns. Absent: the hook runs with no bundler context. */
  error?(error: { message: string; id: string; loc?: BuildLocation; analysisErrors?: AnalysisError[]; meta?: unknown }): void;
}

export interface BundlerLoaderContext {
  resource: string;
  addDependency(file: string): void;
  addMissingDependency(file: string): void;
  emitWarning(error: Error): void;
}

/** True when the hook context says the build is a watch build (Rollup and Vite: `this.meta.watchMode`). */
function isWatchBuild(context: object | undefined): boolean {
  if (typeof context !== 'object' || context === null || !('meta' in context)) return false;
  const meta = context.meta;
  return typeof meta === 'object' && meta !== null && 'watchMode' in meta && meta.watchMode === true;
}

/** `warn` of a hook context, bound to it: Vite's dev PluginContext.warn reads `this` (`_formatLog`), a bare method loses it. */
function boundWarn(context: object | undefined): ((message: string) => void) | undefined {
  const host = context as { warn?: (message: string) => void } | undefined;
  const hostWarn = host?.warn;
  return typeof hostWarn === 'function' ? (message: string) => hostWarn.call(host, message) : undefined;
}

/**
 * The buildEnd failure and its warnings. Dev and build share this text.
 * Warnings stay out of the thrown error. `analysisErrors` on the error omits warnings.
 * webpack and Rspack throw nothing: their compilation takes the errors.
 */
function reportUsageFindings(
  warnings: readonly string[],
  analysisErrors: readonly AnalysisError[],
  root: string,
  warn: ((message: string) => void) | undefined,
  compiled?: CompiledBuild,
): void {
  for (const warning of warnings) {
    if (typeof warn === 'function') warn(warning);
    else console.warn(warning);
  }
  const errors = analysisErrors.filter((error) => error.severity !== 'warning');
  if (errors.length > 0) {
    if (compiled) {
      compiled.fail(errors);
      return;
    }
    const failure = new Error(
      `\n${'='.repeat(60)}\n` +
      `NEO-SYRINGE: ${errors.length} invalid resolve call(s) found!\n` +
      `${'='.repeat(60)}\n\n` +
      formatBuildErrors(errors, root) +
      `\n\n${'='.repeat(60)}\n`
    ) as Error & { analysisErrors?: AnalysisError[] };
    failure.analysisErrors = errors;
    throw failure;
  }
}

// ---------------------------------------------------------------------------
// buildStart, buildEnd, watchChange
// ---------------------------------------------------------------------------

/** The pre-release warning of the TypeScript in use: through the context of the hook, else on the console. */
function warnPreRelease(context: object | undefined, version: string): void {
  const message = `[neosyringe-plugin] typescript ${version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`;
  const host = context as { warn?: (message: string) => void } | undefined;
  if (typeof host?.warn === 'function') host.warn(message);
  else console.warn(message);
}

export function startBuild(host: PluginHost, context: object | undefined, inputOptions?: unknown): void {
  // Rollup hands the input options to the hook: `@rollup/plugin-typescript` would compile the file before this plugin reads it.
  const unsupportedPlugin = unsupportedRollupPlugin(host.framework, inputOptions);
  if (unsupportedPlugin !== undefined) throw new Error(unsupportedPlugin);
  const selected = selectedBinding();
  if ('unsupported' in selected) throw new Error(selected.unsupported);
  if (selected.unknown && !host.flags.warnedTypeScript) {
    host.flags.warnedTypeScript = true;
    warnPreRelease(context, selected.binding.version);
  }
  if (isWatchBuild(context)) host.flags.watching = true;
  host.flags.transformFailed = false;
  host.reported.clear();
  // One revalidation of every file per build: the watcher events are not trusted alone.
  revalidateSessions(host.state);
  endResolutionBuild(host);
}

/** The resolutions that last one build (`filterResolutions.ts`) are asked of the compiler again after this. */
function endResolutionBuild(host: PluginHost): void {
  const resolutions = host.state.filterMemo?.resolutions;
  if (resolutions) resolutions.build += 1;
}

/** What makes two findings the same one. */
function findingKey(error: AnalysisError): string {
  return `${error.code ?? error.type}\0${error.origin.file}\0${error.origin.start}\0${error.message}`;
}

/** Adds the findings of one environment to the lists. The same finding is reported once. */
function addFindings(report: BuildEndUsageReport, warnings: string[], analysisErrors: AnalysisError[], seen: Set<string>): void {
  for (const text of report.warnings) if (!warnings.includes(text)) warnings.push(text);
  for (const error of report.analysisErrors) {
    const key = findingKey(error);
    if (seen.has(key)) continue;
    seen.add(key);
    analysisErrors.push(error);
  }
}

/** The usage findings of every environment, and the end of the session of a build that is not a watch build. */
function collectUsageFindings(host: PluginHost, failed: boolean): { warnings: string[]; analysisErrors: AnalysisError[] } {
  const warnings: string[] = [];
  const analysisErrors: AnalysisError[] = [];
  try {
    // Each environment is checked on its own session and its own texts. The same finding is reported once.
    const seen = new Set<string>();
    for (const [name, texts] of failed ? [] : host.sourceTexts) {
      const report = usageErrorsAtBuildEnd(texts, host.state, host.options.validation ?? 'strict', name === '' ? undefined : name);
      addFindings(report, warnings, analysisErrors, seen);
    }
  } finally {
    releaseGraphCache(host.state);
    host.state.registeredTokens.clear();
    host.state.usedTokens.clear();
    host.state.generatedContainerVars.clear();
    // A build that is not a watch build is over once buildEnd has run: webpack and esbuild have no
    // closeBundle, so the session would otherwise live as long as the process.
    if (!host.flags.watching) closeSession(host, 'keep');
  }
  return { warnings, analysisErrors };
}

/** Re-checks resolve / resolveAll / resolveMany against each call's container once every file is known. */
export function endBuild(host: PluginHost, context: object | undefined, error?: unknown): void {
  // A build that already failed (a bundler passes its error, or a transform threw) reports that failure only.
  // The failed file was never registered: checking the other files against it would report it as unknown.
  const failed = error !== undefined || host.flags.transformFailed;
  if (!failed) readCompiledTexts(host);
  const { warnings, analysisErrors } = collectUsageFindings(host, failed);
  if (!failed) reportUsageFindings(warnings, analysisErrors, rootDir(host), boundWarn(context), host.compiled);
}

/** A deleted file leaves the devtools, the graph cache, the collisions and the usage texts. */
function forgetDeletedFile(host: PluginHost, id: string): void {
  forgetDevtoolsFile(host, id);
  releaseGraphCache(host.state);
  // bind drops this file's keys. The published class has no public release yet.
  host.state.collisions?.bind(programFileName(id));
  for (const texts of host.sourceTexts.values()) texts.delete(programFileName(id));
}

/**
 * A Vite dev server calls the hook for its client environment alone, or for each one with
 * `server.perEnvironmentWatchChangeDuringDev`: the client call does the work of every environment, another does nothing.
 */
export function handleWatchChange(host: PluginHost, context: object, id: string, change: { event: Parameters<typeof applyWatchChange>[2] }): void {
  const environments = serverEnvironments(host, context);
  if ('client' in environments && environmentName(context) !== 'client') return;
  host.flags.watching = true;
  if (change.event === 'delete') forgetDeletedFile(host, id);
  // A file that appears or goes can change an answer in a folder no lookup named.
  if (change.event !== 'update') host.state.filterMemo?.resolutions?.kept.clear();
  applyWatchChange(host.state, normalizeModuleId(id), change.event, rootDir(host), host.project);
  // Vite runs watchChange before hotUpdate, and also when hmr is false
  // (packages/unplugin/node_modules/vite/dist/node/chunks/node.js:24955, :24979).
  hardInvalidateDependents(host, environments, id, Date.now());
}

// ---------------------------------------------------------------------------
// transform
// ---------------------------------------------------------------------------

/** The file a transform reads: its name, its bundler environment and whether buildEnd checks it. */
interface SourceFileRead {
  readonly code: string;
  readonly fileName: string;
  readonly environment: string | undefined;
  readonly markers: boolean;
  readonly usageFile: boolean;
  readonly parsed: ParsedFile;
}

/** The folder of the package a path belongs to: the nearest one at or above `dir` whose `package.json` names a package. */
function packageFolderOf(dir: string): string | undefined {
  const manifest = path.join(dir, 'package.json');
  if (existsSync(manifest)) {
    try {
      const { name } = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: unknown };
      if (typeof name === 'string' && name !== '') return realpathSync(dir);
    } catch {
      // A package.json that does not parse names no package: the walk goes on.
    }
  }
  const parent = path.dirname(dir);
  return parent === dir ? undefined : packageFolderOf(parent);
}

/**
 * True when `owner` is the package of the tsconfig, or one that holds a file the tsconfig lists (one tsconfig at a monorepo
 * root). The folder the build starts in says nothing of the project: `project` can name a tsconfig below it.
 */
function isProjectPackage(host: PluginHost, owner: string): boolean {
  const config = configPathOf(host);
  if (owner === packageFolderOf(config === undefined ? path.resolve(rootDir(host)) : path.dirname(config))) return true;
  if (config === undefined) return false;
  const listed = resolvedProject(host.state, rootDir(host), host.project).fileNames ?? [];
  return listed.some((name) => packageFolderOf(path.dirname(name)) === owner);
}

/** Why a script is refused: a JavaScript file of another package is compiled by the transformer, not read by the build. */
function scriptRefusal(host: PluginHost, file: string, extension: string): string {
  const owner = packageFolderOf(path.dirname(path.resolve(rootDir(host), file)));
  const elsewhere = plainJavaScriptExtension(extension) && owner !== undefined && !isProjectPackage(host, owner);
  const remedy = elsewhere
    ? 'It belongs to another package: compile the package with the transformer.'
    : 'Supported extensions: .ts, .tsx.';
  return `[NeoSyringe] ${extension} is not supported: ${file}. ${remedy}`;
}

/** A script extension the plugin does not support: refused when a call can reach NeoSyringe, left alone otherwise. */
function refuseScript(host: PluginHost, code: string, id: string, extension: string): undefined {
  if (plainJavaScriptExtension(extension) && !code.includes('@djodjonx/neosyringe')) return undefined;
  const lone = { binding: bindingOf(), files: diskFiles, project: { options: {} }, memo: ensureFilterMemo(host.state) };
  if (callsCanReachNeoSyringe(code, programFileName(id), lone)) {
    throw new Error(scriptRefusal(host, programFileName(id), extension));
  }
  return undefined;
}

/** Keeps the text of the file for the session and, when it carries a marker or a resolve call, for buildEnd. */
function readSourceFile(host: PluginHost, context: TransformHost, code: string, id: string): SourceFileRead {
  const environment = environmentName(context);
  const fileName = programFileName(id);
  trackSourceText(host.state, rootDir(host), fileName, code, environment);
  const parsed = bindingOf().parseFile(fileName, code);
  const markers = hasNeoSyringeMarkers(parsed);
  // No resolve call of a component is checked while Vite serves, nor in a script the Vue plugin serves as a module of its
  // own (`lang="tsx"`). A build checks that module.
  const usageFile = !(host.flags.serve && isComponentScript(id)) && (markers || textCallsResolve(code));
  // A file that stops matching leaves the check: a text kept from an earlier build of a watch would be judged.
  if (usageFile) {
    textsOf(host, environment).set(fileName, code);
  } else {
    textsOf(host, environment).delete(fileName);
  }
  return { code, fileName, environment, markers, usageFile, parsed };
}

/**
 * A Vite dev server reaches buildEnd only when it closes. The same check runs on this file while it serves.
 * The guard returns for every other caller, including a test that invokes the hook as a plain function.
 * A Vite dev transform always has a context, so the warning goes through `this.warn`.
 */
function guardDevUsage(host: PluginHost, context: TransformHost, file: SourceFileRead): void {
  if (!host.flags.devServer || !file.usageFile) return;
  refreshSession(host.state, rootDir(host), host.project, file.environment);
  const report = usageErrorsAtBuildEnd(
    new Map([[file.fileName, file.code]]),
    host.state,
    host.options.validation ?? 'strict',
    file.environment,
  );
  const hostWarn = context.warn;
  const warn = typeof hostWarn === 'function' ? (message: string) => hostWarn.call(context, message) : undefined;
  reportUsageFindings(report.warnings, report.analysisErrors, rootDir(host), warn);
}

/** The real path of each name read, for the program of a session: every module that depends on a file resolves it once. */
const realPaths = new WeakMap<CompilerSession, { programs: number; paths: Map<string, string> }>();

function realPathIn(session: CompilerSession): (file: string) => string {
  const { programsBuilt: programs } = session.stats();
  let kept = realPaths.get(session);
  if (kept?.programs !== programs) {
    kept = { programs, paths: new Map() };
    realPaths.set(session, kept);
  }
  const { paths } = kept;
  return (file) => {
    const known = paths.get(file) ?? canonicalPath(file);
    paths.set(file, known);
    return known;
  };
}

/**
 * The module ids that depend on each file the session read for `id`, and the files the bundler must watch.
 * `moduleName` is the name the session holds the module under, when it is not the file of `id`: no file has it.
 */
function recordDependencies(host: PluginHost, context: TransformHost, id: string, environment: string | undefined, moduleName?: string): void {
  const session = liveSession(host.state, environment);
  if (!session) return;
  const byFile = host.dependents.get(environment ?? '') ?? new Map<string, Set<string>>();
  host.dependents.set(environment ?? '', byFile);
  for (const ids of byFile.values()) ids.delete(id);
  const configPath = host.state.resolved?.configPath;
  const read = session.dependenciesOf(moduleName ?? programFileName(id)).filter((name) => name !== moduleName);
  const realPath = realPathIn(session);
  for (const name of new Set([...read, ...readChainOf(configPath)])) {
    const absolute = realPath(name);
    context?.addWatchFile?.(absolute);
    const ids = byFile.get(absolute) ?? new Set<string>();
    ids.add(id);
    byFile.set(absolute, ids);
  }
}

/** The configuration file of the project, as the session finds it. No content is read: a file that does not parse is found. */
function configPathOf(host: PluginHost): string | undefined {
  return host.project ? path.resolve(rootDir(host), host.project) : bindingOf().findProject(rootDir(host));
}

/** A failure is often fixed in the configuration: a transform that fails watches its chain, or a watch build never runs again. */
function watchConfiguration(host: PluginHost, context: TransformHost): void {
  const configPath = configPathOf(host);
  if (configPath === undefined) return;
  let files: string[];
  try {
    files = readChainOf(configPath);
  } catch {
    // A file that does not parse names no chain.
    files = [configPath];
  }
  for (const file of files) context?.addWatchFile?.(canonicalPath(file));
}

/**
 * What a module that failed was read from: the configuration, the files of its errors (such as a partial the container
 * extends), and the files of its container. The bundler follows no import of it, so it knows none of these files, and an edit
 * of one of them would not build the module again. webpack and Rspack also take the files a refused import could be.
 */
function watchFailed(
  host: PluginHost,
  context: TransformHost,
  { error, id, environment, moduleName }: { error: unknown; id: string; environment: string | undefined; moduleName?: string },
): void {
  const watched = new Set<string>();
  // Both lists hold the configuration: each file is given once.
  const once: TransformHost = {
    addWatchFile(file) {
      if (watched.has(file)) return;
      watched.add(file);
      context?.addWatchFile?.(file);
    },
  };
  watchConfiguration(host, once);
  const errors = isNeoBuildError(error) ? error.analysisErrors : [];
  for (const { origin } of errors) {
    if (origin.file !== programFileName(id)) once.addWatchFile?.(canonicalPath(origin.file));
  }
  if (context?.addMissingFile) for (const file of missingImportFiles(errors)) context.addMissingFile(file);
  try {
    recordDependencies(host, once, id, environment, moduleName);
  } catch {
    // A configuration that does not read names no chain, and a compiler process that ended no file. The first error is the one to report.
  }
}

/**
 * A build prints a block once: the module of a partial and each container that extends it find the same refused registration.
 * A later module fails too, and names the files. A dev server has one build for its whole life: each of its transforms says all.
 */
function printedOnce(host: PluginHost, failure: NeoBuildError, id: string, environment: string | undefined): NeoBuildError {
  if (host.flags.devServer) return failure;
  const fresh = failure.analysisErrors.filter((error) => {
    const key = `${environment ?? ''}\0${findingKey(error)}`;
    const printer = host.reported.get(key) ?? id;
    host.reported.set(key, printer);
    return printer === id;
  });
  if (fresh.length === failure.analysisErrors.length) return failure;
  if (fresh.length === 0) return repeatedErrorOf(failure, rootDir(host), id);
  return buildErrorOf(fresh, rootDir(host), id, failure.name);
}

/** The compilation of a module that carries a marker. A failure watches what the module is read from. */
function compileFile(
  host: PluginHost,
  context: TransformHost,
  file: Pick<SourceFileRead, 'code' | 'environment' | 'parsed'>,
  id: string,
  component?: { code: string; id: string },
): ReturnType<typeof runCompilationSession> {
  const compile = () => runCompilationSession({
    component,
    code: file.code,
    id,
    project: host.project,
    cwd: rootDir(host),
    emitDebugHelpers: host.emitDebugHelpers,
    testOverrides: host.testOverrides,
    observation: host.observation,
    devtools: devtoolsActive(host),
    state: host.state,
    errorPrefix: '[neosyringe-plugin]',
    environment: file.environment,
    foldSources: host.flags.foldSources,
    keepLines: host.framework === 'bun',
    direct: host.framework === 'node' || host.framework === 'deno' ? host.framework : undefined,
    filterSource: file.parsed,
    warn: (message) => {
      if (typeof context.warn === 'function') context.warn(message);
      else console.warn(message);
    },
  });
  try {
    return compile();
  } catch (error) {
    const moduleId = component?.id ?? id;
    watchFailed(host, context, { error, id: moduleId, environment: file.environment, moduleName: component && id });
    throw isNeoBuildError(error) ? printedOnce(host, error, moduleId, file.environment) : error;
  }
}

/** Missing tsconfig is an error only when a call can reach a marker: true when there is none and no call can. */
function reachesNothingWithoutTsconfig(host: PluginHost, parsed: ParsedFile, fileName: string): boolean {
  const lone = host.project || host.state.resolved ? undefined : projectWithoutTsconfig(rootDir(host));
  return lone !== undefined && !callsCanReachNeoSyringe(parsed, fileName, { binding: bindingOf(), files: diskFiles, project: lone, memo: host.state.filterMemo });
}

/**
 * In a Vite dev server the Vue plugin compiles a component from `X.vue`: the token calls of its TypeScript scripts are
 * replaced there. No resolve call of a component is checked: it is none of the texts of `guardDevUsage` and buildEnd.
 */
function transformComponent(host: PluginHost, context: TransformHost, code: string, id: string) {
  if (!host.flags.serve) return undefined;
  const script = componentScript(code);
  if (script === undefined) return undefined;
  // The scripts as a TypeScript module beside the component: its imports resolve from the same folder.
  const moduleName = `${programFileName(id)}?lang.${script.lang}`;
  const parsed = bindingOf().parseFile(moduleName, script.text);
  if (!hasNeoSyringeMarkers(parsed)) return undefined;
  ensureFilterMemo(host.state);
  if (reachesNothingWithoutTsconfig(host, parsed, moduleName)) return undefined;
  const environment = environmentName(context);
  const output = compileFile(host, context, { code: script.text, environment, parsed }, moduleName, { code, id });
  if (output.map == null) return undefined;
  recordDependencies(host, context, id, environment, moduleName);
  return { code: output.code, map: output.map };
}

export function transformModule(host: PluginHost, context: TransformHost, code: string, id: string) {
  // A dev server starts one build for its whole life: each of its transforms counts as one.
  if (host.flags.devServer) endResolutionBuild(host);
  if (isRawComponent(id)) return transformComponent(host, context, code, id);
  const extension = moduleExtension(id);
  if (refusedScriptExtension(extension)) return refuseScript(host, code, id, extension);
  if (extension !== '.ts' && extension !== '.tsx') return undefined;
  if (devtoolsActive(host)) forgetDevtoolsFile(host, id);
  const file = readSourceFile(host, context, code, id);
  if (!file.markers) {
    guardDevUsage(host, context, file);
    return;
  }
  ensureFilterMemo(host.state);

  if (reachesNothingWithoutTsconfig(host, file.parsed, file.fileName)) {
    guardDevUsage(host, context, file);
    return undefined;
  }

  const output = compileFile(host, context, file, id);
  if (output.code === code && output.map == null) {
    guardDevUsage(host, context, file);
    return undefined;
  }
  recordDependencies(host, context, id, file.environment);
  if (output.folded) host.foldedModules.set(id, { id, layout: output.folded });
  else host.foldedModules.delete(id);
  guardDevUsage(host, context, file);
  return { code: output.code, map: output.map };
}

/** esbuild keeps what `this.error` records only when the transform returns code: one error per block. */
function recordEsbuildErrors(host: PluginHost, context: TransformHost, failure: NeoBuildError, id: string): void {
  if (failure.repeated) {
    context.error?.({ message: failure.message, id, meta: { analysisErrors: failure.analysisErrors } });
    return;
  }
  for (const analysisError of failure.analysisErrors) {
    context.error?.({
      message: formatBuildErrors([analysisError], rootDir(host)),
      id,
      loc: firstLocation([analysisError]),
      // esbuild hands `meta` back as `detail` of its error: the analysis error stays reachable.
      meta: { analysisErrors: [analysisError] },
    });
  }
}

/**
 * esbuild drops the watch list of a hook that throws. It reads a tsconfig itself, not a `deno.json`: the failure of such a
 * project is recorded and the code returned, so the watch of the `deno.json` stays.
 */
function recordedForDenoWatch(host: PluginHost, context: TransformHost, error: unknown, id: string): boolean {
  if (host.framework !== 'esbuild' || typeof context?.error !== 'function') return false;
  if (!(error instanceof Error) || !/^deno\.jsonc?$/.test(path.basename(configPathOf(host) ?? ''))) return false;
  context.error({ message: error.message, id, meta: error });
  return true;
}

/** The `transform` hook of a bundler that has one: the module, and the failure told to the bundler. */
export function transformHook(host: PluginHost, context: TransformHost, code: string, id: string) {
  try {
    return transformModule(host, context, code, id);
  } catch (error) {
    // Set before `this.error`: Rollup and Vite throw from it, and buildEnd must not add usage errors about this file.
    host.flags.transformFailed = true;
    if (!isNeoBuildError(error) || typeof context?.error !== 'function') {
      if (recordedForDenoWatch(host, context, error, id)) return { code, map: null };
      throw error;
    }
    if (host.framework === 'esbuild') {
      recordEsbuildErrors(host, context, error, id);
      return { code, map: null };
    }
    // Rollup keeps the module as `id`: it prints the file of `loc`.
    if (host.framework === 'vite' || host.framework === 'rolldown') keepFileOfLine(error, id);
    // Rollup and Vite throw from here. A host that returns keeps the error as it is, with the same blocks.
    context.error(error);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// webpack and Rspack loader
// ---------------------------------------------------------------------------

/** What the loader of webpack and Rspack runs for one module. */
export function runInLoader(host: PluginHost, loader: BundlerLoaderContext, source: string, map: unknown): { code: string; map: unknown } {
  const context: TransformHost = {
    warn: (message) => loader.emitWarning(new Error(message)),
    addWatchFile: (file) => loader.addDependency(path.resolve(file)),
    addMissingFile: (file) => loader.addMissingDependency(file),
  };
  host.readFiles.add(programFileName(loader.resource));
  let result: ReturnType<typeof transformModule>;
  try {
    result = transformModule(host, context, source, loader.resource);
  } catch (error) {
    host.flags.transformFailed = true;
    throw error;
  }
  if (result == null) return { code: source, map };
  return { code: result.code, map: result.map };
}
