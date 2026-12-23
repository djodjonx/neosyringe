import { installedCompiler, selectBinding, type CompilerBinding, type ResolvedProject, type SelectedBinding } from '@djodjonx/neosyringe-core/context';

let kept: { version: string; picked: SelectedBinding } | undefined;

/**
 * The selection for the installed compiler, made once per version: the binding, or the refusal, and the `unknown` verdict of a
 * pre-release. `buildStart` reads the verdict from it, the transform and the session read the binding from it.
 */
export function selectedBinding(): SelectedBinding {
  const { version } = installedCompiler();
  if (kept?.version !== version) kept = { version, picked: selectBinding({ version }) };
  return kept.picked;
}

/**
 * The binding of the installed compiler. A compiler outside the supported range is refused here with the same message as the
 * version check of `buildStart`: nothing reads a file with it.
 */
export function bindingOf(): CompilerBinding {
  const picked = selectedBinding();
  if ('unsupported' in picked) throw new Error(picked.unsupported);
  return picked.binding;
}

/**
 * The options a lone file is read with, when no tsconfig is found from `cwd`. `undefined` when there is one: the session reads it,
 * and a tsconfig that cannot be read is the session's error to report.
 */
export function projectWithoutTsconfig(cwd: string): ResolvedProject | undefined {
  try {
    const binding = bindingOf();
    // Where the tsconfig is reads nothing: reading it here would read it twice in each build.
    return binding.findProject(cwd) === undefined ? binding.resolveProject({ cwd, fallback: true }) : undefined;
  } catch {
    return undefined;
  }
}
