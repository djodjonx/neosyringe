import type { SelectedBinding } from '../../compiler';
import { checkTypeScript, nativeOnlyMessage, parseVersion, unsupportedTypeScriptMessage, type NativeOnlyHost } from '../../typescriptSupport';
import { installedNativeCompiler, createLazyNativeBinding, type NativeCompiler } from '../typescript-native';
import { createLazyClassicBinding } from './index';
import { installedCompiler } from './installed';
import type { Compiler } from './types';

/** What `selectBinding` is given. */
export interface InstalledTypeScript {
  version: string;
  /** The classic compiler module to read with (a transformer or an editor hands its own). */
  module?: Compiler;
  /** The modules of TypeScript 7.1, called at the first read of a native binding and never for another one. The installed ones when absent. */
  native?: () => NativeCompiler;
  /**
   * A file (path or file URL), as for `installedCompiler`: the 7.1 modules are then the ones it would `require`, read with
   * `installedNativeCompiler(from)` at the first read. `native` wins over it; a classic version ignores it.
   */
  from?: string;
  /** The host cannot read with TypeScript 7.1: a 7.1 version is then refused with the text that names the host that can. */
  nativeOnly?: NativeOnlyHost;
}

/** True for `7.1.x`, a pre-release of it included: the line the native binding reads. */
function isNativeLine(version: string): boolean {
  const parts = parseVersion(version);
  return parts !== undefined && parts[0] === 7 && parts[1] === 1;
}

/**
 * The binding to use for a TypeScript, or the text that says why there is none. The only place that reads the support
 * of a version (`checkTypeScript`): each tool gives it what it holds and acts on the verdict. 7.1 is native, 5.9 and 6.0 are classic.
 *
 * - no argument: the installed compiler gives the version and the module;
 * - `{ version }`: the module is the installed one, loaded at the first read (the tsc guard never reads it);
 * - `{ version, module }`: the classic binding reads with that module (a transformer or an editor hands its own);
 * - `{ native }`: where the 7.1 modules come from, instead of the installed TypeScript;
 * - `{ from }`: the file the installed 7.1 modules are resolved from, instead of core;
 * - `{ nativeOnly }`: the host that cannot read with 7.1 (`bundler-plugin`, `vscode-extension`) is refused on it, not on the range.
 */
export function selectBinding(installed?: InstalledTypeScript): SelectedBinding {
  const module = installed?.module ?? (installed === undefined ? installedCompiler() : undefined);
  const version = installed?.version ?? module?.version ?? installedCompiler().version;
  const support = checkTypeScript(version);
  if (support === 'unsupported') return { unsupported: unsupportedTypeScriptMessage(version) };
  if (isNativeLine(version)) {
    if (installed?.nativeOnly !== undefined) return { unsupported: nativeOnlyMessage(installed.nativeOnly, version) };
    const binding = createLazyNativeBinding(version, installed?.native ?? (() => installedNativeCompiler(installed?.from)));
    return support === 'unknown' ? { binding, unknown: true } : { binding };
  }
  const binding = createLazyClassicBinding(version, () => module ?? installedCompiler());
  return support === 'unknown' ? { binding, unknown: true } : { binding };
}
