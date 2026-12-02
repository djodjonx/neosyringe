import * as path from 'node:path';
import * as ts from 'typescript';

export interface ResolvedProjectConfig {
  configPath: string;
  root: string;
  options: ts.CompilerOptions;
  fileNames: string[];
  parseErrors: readonly ts.Diagnostic[];
  /** Absolute paths of `references`. Empty when the tsconfig lists none. */
  references: string[];
}

/**
 * The only tsconfig resolver. `project` is resolved from `cwd` and is not searched.
 * Without it, `tsconfig.json` is found from `cwd`. The parse base is the tsconfig directory.
 */
export function resolveProjectConfig(cwd: string, project?: string, hint?: string): ResolvedProjectConfig {
  const configPath = project
    ? path.resolve(cwd, project)
    : ts.findConfigFile(cwd, ts.sys.fileExists, 'tsconfig.json');
  if (!configPath) {
    throw new Error(
      `[NeoSyringe] Could not find tsconfig.json in ${cwd}. ${hint ?? 'Pass project to select a tsconfig.'}`,
    );
  }
  // Invalid JSON diagnostics also require the same slash form as their SourceFile.
  const read = ts.readConfigFile(configPath.replace(/\\/g, '/'), ts.sys.readFile);
  if (read.error) {
    const tsMessage = ts.flattenDiagnosticMessageText(read.error.messageText, '\n');
    throw new Error(`[NeoSyringe] Could not read ${configPath}: ${tsMessage}`);
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(configPath));
  return {
    configPath,
    root: path.dirname(configPath),
    options: parsed.options,
    fileNames: parsed.fileNames,
    parseErrors: parsed.errors,
    references: (parsed.projectReferences ?? []).map((reference) => path.resolve(ts.resolveProjectReferencePath(reference))),
  };
}

function slash(file: string): string {
  return path.resolve(file).replace(/\\/g, '/');
}

/** Path of `target` relative to `base`, with `/` separators, so it can be copied into `project`. */
function shown(base: string, target: string): string {
  const relative = path.relative(base, target).split(path.sep).join('/');
  return relative.length === 0 ? '.' : relative;
}

/**
 * The first reference, in order, whose own file list contains `file`.
 * A reference that cannot be read does not list it.
 */
export function referenceListing(references: readonly string[], file: string): string | undefined {
  const wanted = slash(file);
  for (const reference of references) {
    try {
      const resolved = resolveProjectConfig(path.dirname(reference), reference);
      if (resolved.fileNames.some((name) => slash(name) === wanted)) return reference;
    } catch {
      // A reference that fails to read counts as not listing the file.
    }
  }
  return undefined;
}

export function projectReferencesMessage(input: {
  configPath: string;
  references: readonly string[];
  file: string;
  listing: string | undefined;
  base: string;
}): string {
  const names = input.references.map((reference) => shown(input.base, reference)).join(', ');
  const head = `NEO_PROJECT_REFERENCES_UNSUPPORTED: ${shown(input.base, input.configPath)} lists no files and references ${names}. The plugin analyses one project.`;
  if (input.listing !== undefined) {
    return `${head} Set the plugin option project to "${shown(input.base, input.listing)}".`;
  }
  return `${head} None of them lists ${shown(input.base, input.file)}.`;
}
