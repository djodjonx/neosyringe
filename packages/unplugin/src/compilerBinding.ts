import { selectBinding, type CompilerBinding, type ResolvedProject } from '@djodjonx/neosyringe-core/context';

let selected: CompilerBinding | undefined;

/**
 * The binding of the installed compiler, selected once. A compiler outside the supported range is refused here with the same
 * message as the version check of `buildStart`: nothing reads a file with it.
 */
export function bindingOf(): CompilerBinding {
  if (selected) return selected;
  const picked = selectBinding();
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  selected = picked.binding;
  return selected;
}

/**
 * The options a lone file is read with, when no tsconfig is found from `cwd`. `undefined` when there is one: the session reads it,
 * and a tsconfig that cannot be read is the session's error to report.
 */
export function projectWithoutTsconfig(cwd: string): ResolvedProject | undefined {
  try {
    const found = bindingOf().resolveProject({ cwd, fallback: true });
    return found.configPath === '' ? found : undefined;
  } catch {
    return undefined;
  }
}
