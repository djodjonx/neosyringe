import type * as ts from 'typescript';
import { diskFiles } from '../../app/diskFiles';
import type { ModuleResolution, NodeRef, SourceFiles, Syntax } from '../../compiler';
import { graphOf } from './denoProject';
import { resolveLiterals, resolveName } from './resolution';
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
  const graph = graphOf(options);
  const host = files === undefined ? compiler.sys : hostOver(compiler, files);
  const found = graph === undefined
    ? resolveName(compiler, specifier, fromFile, { options: options as ClassicOptions, host, mode })
    : graph.resolve(specifier, fromFile, options as ClassicOptions, { mode });
  return found.resolvedModule?.resolvedFileName;
}

/** The mode a specifier of the program is written with, and what the program recorded for it. */
export function recordedClassicResolution(
  program: ClassicProgram,
  syntax: Syntax,
  specifier: NodeRef,
): { mode: ClassicResolutionMode; resolution: ModuleResolution | undefined } {
  const literal = specifier as ts.StringLiteral;
  const sourceFile = syntax.sourceFileOf(literal) as ts.SourceFile;
  const mode = program.getModeForUsageLocation(sourceFile, literal);
  // A program object a caller made may have no `getResolvedModule`.
  const lookup = program as ClassicProgram & {
    getResolvedModule?(file: ts.SourceFile, moduleName: string, mode: ClassicResolutionMode): { resolvedModule?: unknown } | undefined;
  };
  const recorded = typeof lookup.getResolvedModule === 'function' ? lookup.getResolvedModule(sourceFile, syntax.literalTextOf(literal) ?? '', mode) : undefined;
  if (recorded === undefined) return { mode, resolution: undefined };
  return { mode, resolution: recorded.resolvedModule === undefined ? 'unresolved' : 'resolved' };
}

/** A program over the files of a project; the disk, or `files` when given. A Deno project reads the cache of Deno too. */
export function classicProgramOf(
  compiler: Compiler,
  project: { options: unknown; fileNames: readonly string[] },
  files: SourceFiles | undefined,
): ClassicProgram {
  const options = project.options as ClassicOptions;
  const graph = graphOf(options);
  if (files === undefined && graph === undefined) return compiler.createProgram([...project.fileNames], options);
  const source = files ?? diskFiles;
  const host = compiler.createCompilerHost(options);
  host.fileExists = (fileName) => source.exists(fileName);
  host.readFile = (fileName) => source.read(fileName);
  if (graph !== undefined) {
    resolveLiterals(compiler, host, (text, { fileName, mode, options: given }) => graph.resolve(text, fileName, given, { mode, host }));
  }
  host.getSourceFile = (fileName, languageVersion) => {
    const text = source.read(fileName);
    return text === undefined ? undefined : compiler.createSourceFile(fileName, text, languageVersion, true);
  };
  return compiler.createProgram([...project.fileNames], options, host);
}
