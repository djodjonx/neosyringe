import * as path from 'node:path';
import type { ClassicProject, Compiler } from './types';

/** The two reads of a configuration file the tsconfig and the `deno.json` of a project share. */

/** The object of a JSON file with comments, read as the compiler reads a tsconfig. */
export function readConfigObject(compiler: Compiler, configPath: string): unknown {
  // Invalid JSON diagnostics also require the same slash form as their SourceFile.
  const read = compiler.readConfigFile(configPath.replace(/\\/g, '/'), compiler.sys.readFile);
  if (read.error) {
    const tsMessage = compiler.flattenDiagnosticMessageText(read.error.messageText, '\n');
    throw new Error(`[NeoSyringe] Could not read ${configPath}: ${tsMessage}`);
  }
  return read.config;
}

/**
 * The project of the content of a configuration file, parsed from the directory of that file.
 *
 * Its options list no plugin. A TypeScript patched by ts-patch runs the program transformers of `plugins` in each
 * `createProgram`: the analysis would read the code the NeoSyringe transformer, or another tool, generates, and not the source.
 * The list is empty and not absent: inside a patched `tsc`, ts-patch fills an absent one from the nearest tsconfig.
 */
export function parseProject(compiler: Compiler, configPath: string, config: unknown, configFileName?: string): ClassicProject {
  const root = path.dirname(configPath);
  const parsed = compiler.parseJsonConfigFileContent(config, compiler.sys, root, undefined, configFileName);
  return {
    configPath,
    root,
    options: { ...parsed.options, plugins: [] },
    fileNames: parsed.fileNames,
    parseErrors: parsed.errors,
    references: (parsed.projectReferences ?? []).map((reference) => path.resolve(compiler.resolveProjectReferencePath(reference))),
  };
}
