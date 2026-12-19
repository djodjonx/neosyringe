import type { SelectedBinding } from '../../compiler';
import { checkTypeScript, unsupportedTypeScriptMessage } from '../../typescriptSupport';
import { createLazyClassicBinding } from './index';
import { installedCompiler } from './installed';
import type { Compiler } from './types';

/**
 * The binding to use for a TypeScript, or the text that says why there is none. The only place that reads the support
 * of a version (`checkTypeScript`): each tool gives it what it holds and acts on the verdict.
 *
 * - no argument: the installed compiler gives the version and the module;
 * - `{ version }`: the module is the installed one, loaded at the first read (the tsc guard never reads it);
 * - `{ version, module }`: the binding reads with that module (a transformer or an editor hands its own).
 */
export function selectBinding(installed?: { version: string; module?: Compiler }): SelectedBinding {
  const module = installed?.module ?? (installed === undefined ? installedCompiler() : undefined);
  const version = installed?.version ?? module?.version ?? installedCompiler().version;
  const support = checkTypeScript(version);
  if (support === 'unsupported') return { unsupported: unsupportedTypeScriptMessage(version) };
  const binding = createLazyClassicBinding(version, () => module ?? installedCompiler());
  return support === 'unknown' ? { binding, unknown: true } : { binding };
}
