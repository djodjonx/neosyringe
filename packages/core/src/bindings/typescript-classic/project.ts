import * as path from 'node:path';
import type { ProjectInput } from '../../compiler';
import type { ClassicDiagnostic, ClassicOptions, Compiler } from './types';

/** What the classic compiler read of a tsconfig, with its own diagnostics: `resolveProjectConfig` hands them out as they are. */
export interface ClassicProject {
  configPath: string;
  root: string;
  options: ClassicOptions;
  fileNames: string[];
  parseErrors: readonly ClassicDiagnostic[];
  /** Absolute paths of `references`. Empty when the tsconfig lists none. */
  references: string[];
}

/** Options that read a lone file: what a marker filter resolves modules with when the project has no tsconfig. */
export function probeOptions(compiler: Compiler): ClassicOptions {
  return {
    module: compiler.ModuleKind.ESNext,
    moduleResolution: compiler.ModuleResolutionKind.Bundler,
    target: compiler.ScriptTarget.ES2020,
  };
}

/**
 * The only tsconfig resolver. `project` is resolved from `cwd` and is not searched.
 * Without it, `tsconfig.json` is found from `cwd`. The parse base is the tsconfig directory.
 */
export function resolveClassicProject(compiler: Compiler, input: ProjectInput): ClassicProject {
  const { cwd, project, hint, fallback } = input;
  const configPath = project
    ? path.resolve(cwd, project)
    : compiler.findConfigFile(cwd, compiler.sys.fileExists, 'tsconfig.json');
  if (!configPath) {
    if (fallback === true) {
      return { configPath: '', root: cwd, options: probeOptions(compiler), fileNames: [], parseErrors: [], references: [] };
    }
    throw new Error(
      `[NeoSyringe] Could not find tsconfig.json in ${cwd}. ${hint ?? 'Pass project to select a tsconfig.'}`,
    );
  }
  // Invalid JSON diagnostics also require the same slash form as their SourceFile.
  const read = compiler.readConfigFile(configPath.replace(/\\/g, '/'), compiler.sys.readFile);
  if (read.error) {
    const tsMessage = compiler.flattenDiagnosticMessageText(read.error.messageText, '\n');
    throw new Error(`[NeoSyringe] Could not read ${configPath}: ${tsMessage}`);
  }
  const parsed = compiler.parseJsonConfigFileContent(read.config, compiler.sys, path.dirname(configPath));
  return {
    configPath,
    root: path.dirname(configPath),
    options: parsed.options,
    fileNames: parsed.fileNames,
    parseErrors: parsed.errors,
    references: (parsed.projectReferences ?? []).map((reference) => path.resolve(compiler.resolveProjectReferencePath(reference))),
  };
}
