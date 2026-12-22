import type { SourceFiles } from '../../compiler';
import type { ClassicOptions, ClassicProgram, ClassicResolutionMode, Compiler } from './types';

/** The module resolution host and the compiler host over `files`: a file the port does not know is not there. */
function hostOver(compiler: Compiler, files: SourceFiles) {
  const { sys } = compiler;
  return {
    fileExists: (fileName: string): boolean => files.exists(fileName),
    readFile: (fileName: string): string | undefined => files.read(fileName),
    directoryExists: sys.directoryExists,
    getDirectories: sys.getDirectories,
    realpath: sys.realpath,
    getCurrentDirectory: sys.getCurrentDirectory,
  };
}

/** The file a specifier names from a file, or `undefined` when these options cannot read it. */
export function resolveClassicModule(
  compiler: Compiler,
  specifier: string,
  fromFile: string,
  options: unknown,
  /** `files` serves the reads, the disk without it. `mode`: how the specifier is written (`import` or `require`), for `exports`. */
  { files, mode }: { files?: SourceFiles; mode?: ClassicResolutionMode },
): string | undefined {
  const host = files === undefined ? compiler.sys : hostOver(compiler, files);
  return compiler.resolveModuleName(specifier, fromFile, options as ClassicOptions, host, undefined, undefined, mode).resolvedModule?.resolvedFileName;
}

/** A program over the files of a project; the disk, or `files` when given. */
export function classicProgramOf(
  compiler: Compiler,
  project: { options: unknown; fileNames: readonly string[] },
  files: SourceFiles | undefined,
): ClassicProgram {
  const options = project.options as ClassicOptions;
  if (files === undefined) return compiler.createProgram([...project.fileNames], options);
  const host = compiler.createCompilerHost(options);
  host.fileExists = (fileName) => files.exists(fileName);
  host.readFile = (fileName) => files.read(fileName);
  host.getSourceFile = (fileName, languageVersion) => {
    const text = files.read(fileName);
    return text === undefined ? undefined : compiler.createSourceFile(fileName, text, languageVersion, true);
  };
  return compiler.createProgram([...project.fileNames], options, host);
}
