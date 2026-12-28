import { statSync } from 'node:fs';
import path from 'node:path';

/** The project files of a folder, in the order they are looked for. */
const PROJECT_FILES = ['tsconfig.json', 'deno.json', 'deno.jsonc'];

/** The path to read for `--project`, or why the folder given holds none. */
export type ProjectPath = { readonly project: string | undefined } | { readonly missing: string };

/**
 * `--project <folder>` names the project file of that folder, as `tsc -p` does. Any other value is returned as it is:
 * the compiler says why it cannot be read.
 */
export function projectPathOf(cwd: string, project: string | undefined): ProjectPath {
  if (project === undefined) return { project };
  const folder = path.resolve(cwd, project);
  try {
    if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return { project };
    const name = PROJECT_FILES.find((file) => statSync(path.join(folder, file), { throwIfNoEntry: false })?.isFile());
    if (name !== undefined) return { project: path.join(project, name) };
  } catch {
    return { project };
  }
  return { missing: `${folder} holds no project file: it has no tsconfig.json, deno.json or deno.jsonc.` };
}
