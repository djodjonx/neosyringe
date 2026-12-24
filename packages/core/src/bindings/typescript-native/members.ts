import * as path from 'node:path';
import { diskFiles } from '../../app/diskFiles';
import type { ParsedFile, ProgramView, ProjectInput, ResolvedProject, SourceFiles } from '../../compiler';
import { findDenoConfig, isDenoConfig } from '../shared/denoConfig';
import { enumMember } from '../shared/reads';
import type { NativeCompiler, NativeFile, NativeNode, NativeSnapshot } from './api';
import { MissingCompilerPartError } from './process';
import type { SharedProcess } from './shared';
import { createSyntax } from './syntax';
import { createView } from './view';

/** What the members of the binding read with: the modules (loaded at the first read), the one process, and how a snapshot is released. */
export interface NativeHost {
  loaded(): NativeCompiler;
  readonly shared: SharedProcess;
}

/**
 * What a file parsed on its own is read with: no library, no imports followed, no type package. Without `allowJs` a program has no
 * source file for a JavaScript root.
 */
const PARSE_OPTIONS = { allowJs: true, noLib: true, noResolve: true, types: [] };
/** How many files parsed on their own stay readable: a tree dies with its snapshot, and the process keeps every snapshot until then. */
const PARSED_KEPT = 64;
/** The extensions of a JavaScript file: a program has no source file for one of them without `allowJs`. */
const JAVASCRIPT_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs'];
/** The extensions a module resolution can take from the file it starts at: another one is read as `.ts`. */
const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set(['.ts', '.tsx', '.mts', '.cts', ...JAVASCRIPT_EXTENSIONS]);
/** The name, beside the file a specifier is resolved from, of the text that holds the one import. No project has a file of that name. */
const PROBE_NAME = '__neosyringe_resolve__';
/** A diagnostic of the JSON itself (TS1xxx): the tsconfig cannot be read. The others are the parse errors of a tsconfig that was read. */
const isSyntaxError = (code: number): boolean => code >= 1000 && code < 2000;

const slashes = (file: string): string => file.replace(/\\/g, '/');

/** Releases a snapshot. One whose process is gone has nothing left to release. */
export function disposeSnapshot(snapshot: NativeSnapshot): void {
  try {
    snapshot.dispose();
  } catch {
    // The process of the snapshot is gone: nothing is left to release.
  }
}

/** The nearest `tsconfig.json` from `cwd` upward, with `/`, or `undefined`. */
export function findProject(cwd: string): string | undefined {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'tsconfig.json');
    if (diskFiles.exists(candidate)) return slashes(candidate);
    if (path.dirname(dir) === dir) return undefined;
  }
}

/** The options a lone file is read with, by the names of the compiler's own enums. */
export function defaultOptions(host: NativeHost): object {
  const { sync } = host.loaded();
  return {
    module: enumMember('typescript/sync ModuleKind', sync.ModuleKind, 'ESNext'),
    moduleResolution: enumMember('typescript/sync ModuleResolutionKind', sync.ModuleResolutionKind, 'Bundler'),
    target: enumMember('typescript/sync ScriptTarget', sync.ScriptTarget, 'ES2020'),
  };
}

/** The tsconfig a `references` entry names: the file, or `tsconfig.json` of the directory. */
function referencedConfig(root: string, entry: unknown): string | undefined {
  const reference = typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'path') : undefined;
  if (typeof reference !== 'string') return undefined;
  const absolute = path.resolve(root, reference);
  return absolute.endsWith('.json') ? absolute : path.join(absolute, 'tsconfig.json');
}

/** A Deno project is resolved with what `deno info` answers, which only the classic binding reads. */
function refuseDenoProject(configPath: string | undefined): void {
  if (configPath === undefined || !isDenoConfig(configPath)) return;
  throw new Error(`[NeoSyringe] ${configPath}: a project of a deno.json or a deno.jsonc is not read by TypeScript 7.1. Use TypeScript 5.9 or 6.0, or add a tsconfig.json.`);
}

/** `resolveProject` of the port: the messages are the ones of the classic binding. */
export function resolveProject(host: NativeHost, input: ProjectInput): ResolvedProject {
  const { cwd, project, hint, fallback } = input;
  const configPath = project ? path.resolve(cwd, project) : findProject(cwd);
  refuseDenoProject(configPath ?? (fallback === true ? undefined : findDenoConfig(cwd)));
  if (!configPath) {
    if (fallback === true) return { configPath: '', root: cwd, options: defaultOptions(host), fileNames: [], parseErrors: [], references: [] };
    throw new Error(`[NeoSyringe] Could not find tsconfig.json in ${cwd}. ${hint ?? 'Pass project to select a tsconfig.'}`);
  }
  const root = path.dirname(configPath);
  let config;
  try {
    config = host.shared.run('binding.resolveProject', {}, (api) => api.parseConfigFile(slashes(configPath)));
  } catch (error) {
    // The refusal of the compiler is not a failure to read this tsconfig: it keeps its code first.
    if (error instanceof MissingCompilerPartError) throw error;
    throw new Error(`[NeoSyringe] Could not read ${configPath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  const syntaxError = config.errors.find((error) => isSyntaxError(error.code));
  if (syntaxError) throw new Error(`[NeoSyringe] Could not read ${configPath}: ${syntaxError.text}`);
  const references: unknown = typeof config.raw === 'object' && config.raw !== null ? Reflect.get(config.raw, 'references') : undefined;
  return {
    configPath,
    root,
    options: config.options,
    fileNames: [...config.fileNames],
    parseErrors: config.errors.map((error) => ({ code: error.code, text: error.text })),
    references: (Array.isArray(references) ? references : []).flatMap((entry) => referencedConfig(root, entry) ?? []),
  };
}

/** `parseFile` of the port, and the snapshots it keeps: the newest `PARSED_KEPT` files stay readable, `release()` ends them all. */
export function createParser(host: NativeHost): { parseFile(fileName: string, text: string): ParsedFile; release(): void } {
  const kept: NativeSnapshot[] = [];
  let syntax: ReturnType<typeof createSyntax> | undefined;
  return {
    parseFile: (fileName, text) => {
      const name = slashes(path.resolve(fileName));
      const root = host.shared.run('binding.parseFile', { texts: new Map([[name, text]]) }, (api) => {
        const snapshot = api.createSnapshot({ createPrograms: [{ rootFiles: [name], compilerOptions: PARSE_OPTIONS }] });
        const file = snapshot.operation.createdPrograms[0]?.getSourceFile(name);
        if (file === undefined) {
          disposeSnapshot(snapshot);
          throw new Error(`The compiler process did not parse ${fileName}.`);
        }
        kept.push(snapshot);
        for (const old of kept.splice(0, Math.max(0, kept.length - PARSED_KEPT))) disposeSnapshot(old);
        return file;
      });
      return { syntax: (syntax ??= createSyntax(host.loaded())), root };
    },
    release: () => {
      for (const snapshot of kept.splice(0)) disposeSnapshot(snapshot);
    },
  };
}

/** The first `moduleSpecifier` a file declares: the node a program resolves. */
function firstModuleSpecifier(file: NativeFile): NativeNode | undefined {
  let found: NativeNode | undefined;
  file.forEachChild((child) => {
    const specifier: unknown = Reflect.get(child, 'moduleSpecifier');
    if (found === undefined && typeof specifier === 'object' && specifier !== null) found = specifier as NativeNode;
  });
  return found;
}

/**
 * `files` with every file but a `package.json` read as empty: the program of a resolution would otherwise load every file the
 * resolved module imports. A file that is not there stays not there.
 */
function withoutSources(files: SourceFiles): SourceFiles {
  const { directoryExists } = files;
  return {
    read: (fileName) => {
      if (path.basename(fileName) === 'package.json') return files.read(fileName);
      return files.exists(fileName) ? '' : undefined;
    },
    exists: (fileName) => files.exists(fileName),
    ...(directoryExists === undefined ? {} : { directoryExists: (name: string) => directoryExists.call(files, name) }),
  };
}

/**
 * `resolveModule` of the port: the process resolves the one import of a text served beside `fromFile`, with the extension of
 * `fromFile` so the module format is read the same way.
 */
export function resolveModule(
  host: NativeHost,
  specifier: string,
  fromFile: string,
  project: Pick<ResolvedProject, 'options'>,
  files: SourceFiles | undefined,
): string | undefined {
  const from = slashes(path.resolve(fromFile));
  const extension = path.extname(from);
  const probe = `${path.posix.dirname(from)}/${PROBE_NAME}${SCRIPT_EXTENSIONS.has(extension) ? extension : '.ts'}`;
  const texts = new Map([[probe, `import ${JSON.stringify(specifier)};\n`]]);
  return host.shared.run('binding.resolveModule', { files: withoutSources(files ?? diskFiles), texts }, (api) => {
    // A probe read as JavaScript has no source file without `allowJs`, and nothing would resolve from it.
    const javaScript = JAVASCRIPT_EXTENSIONS.includes(extension) ? { allowJs: true } : {};
    const options = { ...(project.options as object), noLib: true, types: [], ...javaScript };
    const snapshot = api.createSnapshot({ createPrograms: [{ rootFiles: [probe], compilerOptions: options }] });
    try {
      const program = snapshot.operation.createdPrograms[0];
      const file = program?.getSourceFile(probe);
      const node = file === undefined ? undefined : firstModuleSpecifier(file);
      const resolved = node === undefined ? undefined : program?.getResolvedModuleFromModuleSpecifier(node, probe)?.resolvedFileName;
      return resolved === undefined ? undefined : slashes(resolved);
    } finally {
      disposeSnapshot(snapshot);
    }
  });
}

/** `openView` of the port: one program on its own snapshot, which the view disposes when it is closed. */
export function openView(
  host: NativeHost,
  project: { options: unknown; fileNames: readonly string[] },
  files: SourceFiles | undefined,
): ProgramView {
  const snapshot = host.shared.run('binding.openView', { files }, (api) =>
    api.createSnapshot({ createPrograms: [{ rootFiles: [...project.fileNames], compilerOptions: project.options as object }] }),
  );
  const program = snapshot.operation.createdPrograms[0];
  if (program === undefined) {
    disposeSnapshot(snapshot);
    throw new Error('The compiler process built no program.');
  }
  return createView(host.loaded(), program, undefined, () => disposeSnapshot(snapshot), { refused: host.shared.refuse });
}

/** `configChain` of the port: the reads the compiler makes of the tsconfig and its `extends`, in order. */
export function configChain(host: NativeHost, configPath: string): { file: string; text: string }[] {
  const reads: { file: string; text: string }[] = [];
  try {
    host.shared.run('binding.configChain', { reads }, (api) => api.parseConfigFile(slashes(path.resolve(configPath))));
  } catch (error) {
    // A tsconfig that cannot be read still lists the reads it made: the caller watches them.
    if (error instanceof Error && /could not read file/.test(error.message) === false) throw error;
  }
  return reads.map((read) => ({ file: path.resolve(read.file), text: read.text }));
}
