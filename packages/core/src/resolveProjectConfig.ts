import * as path from 'node:path';
import { installedCompiler, resolveClassicProject, type ClassicProject } from './bindings/typescript-classic';

export { toTsDiagnostic } from './bindings/typescript-classic/tsDiagnostic';

export type ResolvedProjectConfig = ClassicProject;

/**
 * The only tsconfig resolver: a thin call to the classic binding over the installed compiler. `project` is resolved from `cwd`
 * and is not searched. Without it, `tsconfig.json` is found from `cwd`. The parse base is the tsconfig directory.
 */
export function resolveProjectConfig(cwd: string, project?: string, hint?: string): ResolvedProjectConfig {
  return resolveClassicProject(installedCompiler(), { cwd, project, hint });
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
 * A reference that cannot be read does not list it. `filesOf` reads a reference with the compiler of the caller: the default
 * is the classic one, which TypeScript 7.1 does not give.
 */
export function referenceListing(
  references: readonly string[],
  file: string,
  filesOf: (reference: string) => readonly string[] = (reference) => resolveProjectConfig(path.dirname(reference), reference).fileNames,
): string | undefined {
  const wanted = slash(file);
  for (const reference of references) {
    try {
      if (filesOf(reference).some((name) => slash(name) === wanted)) return reference;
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
