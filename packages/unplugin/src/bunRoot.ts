import * as path from 'node:path';
import { bindingOf } from './compilerBinding';

/** What the root is read from in the config of a `Bun.build`: what the user wrote, relative to the working directory. */
export interface BunBuildConfig {
  readonly root?: string;
  readonly entrypoints?: readonly string[];
}

function isWithin(directory: string, candidate: string): boolean {
  const relative = path.relative(directory, candidate);
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

/** The deepest directory that holds every one of them, `undefined` when there is none (no entry, or two Windows drives). */
function commonDirectory(directories: readonly string[]): string | undefined {
  let common: string | undefined = directories[0];
  for (const directory of directories) {
    while (common !== undefined && !isWithin(common, directory)) {
      const parent: string = path.dirname(common);
      common = parent === common ? undefined : parent;
    }
  }
  return common;
}

/**
 * The bundler root of a `Bun.build`, which hands a plugin none: the directory of the nearest `tsconfig.json`, searched from
 * `root` of the build config, else from the common directory of the entry points. `undefined` when there is none: the working
 * directory is then the root.
 */
export function bunRoot(config: BunBuildConfig): string | undefined {
  const cwd = process.cwd();
  const start = config.root
    ? path.resolve(cwd, config.root)
    : commonDirectory((config.entrypoints ?? []).map((entry) => path.dirname(path.resolve(cwd, entry))));
  if (start === undefined) return undefined;
  const found = bindingOf().findProject(start);
  return found === undefined ? undefined : path.dirname(path.resolve(found));
}
