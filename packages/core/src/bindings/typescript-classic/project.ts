import * as path from 'node:path';
import type { ProjectInput } from '../../compiler';
import { findDenoConfig, isDenoConfig } from '../shared/denoConfig';
import { readDenoProject } from './denoProject';
import { parseProject, readConfigObject } from './readConfig';
import type { ClassicOptions, ClassicProject, Compiler } from './types';

export type { ClassicProject } from './types';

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
 * Without it, `tsconfig.json` is found from `cwd`, then `deno.json`. The parse base is the directory of that file.
 */
export function resolveClassicProject(compiler: Compiler, input: ProjectInput): ClassicProject {
  const { cwd, project, hint, fallback } = input;
  const configPath = project
    ? path.resolve(cwd, project)
    : compiler.findConfigFile(cwd, compiler.sys.fileExists, 'tsconfig.json') ?? findDenoConfig(cwd);
  if (configPath && isDenoConfig(configPath)) return readDenoProject(compiler, configPath);
  if (!configPath) {
    if (fallback === true) {
      return { configPath: '', root: cwd, options: probeOptions(compiler), fileNames: [], parseErrors: [], references: [] };
    }
    throw new Error(
      `[NeoSyringe] Could not find tsconfig.json in ${cwd}. ${hint ?? 'Pass project to select a tsconfig.'}`,
    );
  }
  return parseProject(compiler, configPath, readConfigObject(compiler, configPath));
}
