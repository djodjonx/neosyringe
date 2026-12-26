import { textCallsResolve, type AnalysisError } from '@djodjonx/neosyringe-core/analyzer';
import { diskFiles } from '@djodjonx/neosyringe-core/context';
import { buildErrorOf } from './buildErrors';
import { rootDir, textsOf, type PluginHost } from './hostState';
import { liveSession, moduleExtension, openedSession, programFileName, shouldTransformId } from './session';

// webpack and Rspack. A build is a compilation there: it holds the modules, some taken from a cache with no loader run, and the
// errors. A hook that throws breaks the build itself: it ends a watch and the process with it.

const NAME = 'neosyringe-plugin';

interface Tap<Arguments extends unknown[], Result> {
  tap(name: string, handler: (...values: Arguments) => Result): void;
}

/** What this plugin reads of a compilation of webpack or Rspack. */
interface Compilation {
  readonly errors: { push(error: Error): unknown };
  readonly hooks: { readonly finishModules: Tap<[modules: Iterable<object>], void> };
}

/** What this plugin reads of a compiler of webpack or Rspack. */
interface Compiler {
  readonly watchMode?: boolean;
  readonly hooks: {
    readonly thisCompilation: Tap<[compilation: Compilation], void>;
    readonly compilation: Tap<[compilation: Compilation], void>;
    readonly shouldEmit: Tap<[], boolean | undefined>;
  };
}

/** The name in the program of the TypeScript file of a module, or undefined. */
function fileOfModule(module: object): string | undefined {
  if (!('resource' in module) || typeof module.resource !== 'string') return undefined;
  const extension = moduleExtension(module.resource);
  if (!shouldTransformId(module.resource) || (extension !== '.ts' && extension !== '.tsx')) return undefined;
  return programFileName(module.resource);
}

/** An error of the compilation, at the module and the position of the finding. Both bundlers title it with the file when there is no module. */
function compilationError(host: PluginHost, finding: AnalysisError, module: object | undefined): Error {
  const error = buildErrorOf([finding], rootDir(host), finding.origin.file);
  const { line, column } = error.loc;
  return Object.assign(error, { module, file: module ? undefined : error.file, loc: { start: { line, column } } });
}

/** Follows the compilations of a compiler: their modules, where the errors go, and whether the output is written. */
export function followCompiler(host: PluginHost, compiler: Compiler): void {
  compiler.hooks.thisCompilation.tap(NAME, (compilation) => {
    if (compiler.watchMode) host.flags.watching = true;
    const modules = new Map<string, object>();
    host.compiled = {
      modules,
      failed: false,
      fail(findings) {
        this.failed = true;
        for (const finding of findings) compilation.errors.push(compilationError(host, finding, modules.get(programFileName(finding.origin.file))));
      },
    };
  });
  // The compilations of the child compilers come here too.
  compiler.hooks.compilation.tap(NAME, (compilation) => {
    compilation.hooks.finishModules.tap(NAME, (modules) => {
      for (const module of modules) {
        const file = fileOfModule(module);
        if (file !== undefined) host.compiled?.modules.set(file, module);
      }
    });
  });
  // In development a compilation with errors is written, for a page to show them. A one-shot build leaves no bundle whose
  // resolve call fails.
  compiler.hooks.shouldEmit.tap(NAME, () => (host.compiled?.failed && !host.flags.watching ? false : undefined));
}

/**
 * Makes the texts of the resolve check those of the modules of the compilation. The file no module imports any more leaves
 * them, and is read again when a later build takes it back from a cache. A module a cache of the disk gave ran no loader: its
 * text is read here, and the session of the project opened when no transform did it, for the options of the tsconfig. A text
 * the check does not take yet is read again at the next build: a module may become a container meanwhile.
 */
export function readCompiledTexts(host: PluginHost): void {
  if (host.compiled === undefined) return;
  const { modules } = host.compiled;
  const texts = textsOf(host, undefined);
  for (const file of texts.keys()) if (!modules.has(file)) texts.delete(file);
  for (const file of host.readFiles) if (!modules.has(file)) host.readFiles.delete(file);
  const added = new Map<string, string>();
  let session = liveSession(host.state) !== undefined;
  let reached = session;
  for (const file of modules.keys()) {
    if (host.readFiles.has(file)) continue;
    const text = diskFiles.read(file) ?? '';
    reached ||= text.includes('@djodjonx/neosyringe');
    if (textCallsResolve(text)) added.set(file, text);
    else host.readFiles.add(file);
  }
  // No module of the build names NeoSyringe: none of these calls is one of a container.
  if (!reached || added.size === 0) return;
  try {
    if (!session) openedSession(host.state, rootDir(host), host.project);
    session = true;
  } catch {
    // The tsconfig does not read. A container built with it depends on it: its transform reports that.
  }
  if (!session) return;
  for (const [file, text] of added) {
    texts.set(file, text);
    host.readFiles.add(file);
  }
}
