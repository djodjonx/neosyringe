import type { SelectedBinding } from '../../compiler';
import {
  SUPPORTED_TYPESCRIPT,
  checkTypeScript,
  nativeOnlyMessage,
  parseVersion,
  supportIn,
  unsupportedTypeScriptMessage,
  type NativeOnlyHost,
} from '../../typescriptSupport';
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
  /** The runtime the tool runs on. Read from `process.versions` when absent. */
  runtime?: Runtime;
}

interface Runtime {
  name: 'Node' | 'Bun' | 'Deno';
  version: string;
}

/** Bun and Deno also give a `node` version: their own key is read first. */
export function runtimeOf(versions: { readonly node?: string; readonly bun?: string; readonly deno?: string }): Runtime {
  if (versions.bun !== undefined) return { name: 'Bun', version: versions.bun };
  if (versions.deno !== undefined) return { name: 'Deno', version: versions.deno };
  return { name: 'Node', version: versions.node ?? '' };
}

/** `SUPPORTED_TYPESCRIPT` without its TypeScript 7 part: what Bun and Deno run. Its parts are written lowest first. */
const WITHOUT_SEVEN = SUPPORTED_TYPESCRIPT.split('||').map((part) => part.trim()).filter((part) => !/^\D*7\./.test(part));

const ADD_TYPESCRIPT: Record<'Bun' | 'Deno', (range: string) => string> = {
  Bun: (range) => `bun add -d "typescript@${range}"`,
  Deno: (range) => `deno add -D "npm:typescript@${range}"`,
};

/** The text that refuses a version on Bun or Deno, or `undefined`. Node has no range of its own. */
function runtimeRefusal(version: string, runtime: Runtime): string | undefined {
  const { name } = runtime;
  if (name === 'Node') return undefined;
  const range = WITHOUT_SEVEN.join(' || ');
  if (supportIn(version, range) !== 'unsupported') return undefined;
  const install = ADD_TYPESCRIPT[name](WITHOUT_SEVEN.at(-1) ?? range);
  return `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${range} on ${name}; found ${version} on ${name} ${runtime.version}. Install a supported version: ${install}.`;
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
 * - `{ nativeOnly }`: the host that cannot read with 7.1 (`bundler-plugin`, `vscode-extension`) is refused on it, not on the range;
 * - `{ runtime }`: Bun and Deno refuse every version outside 5.9 and 6.0, before the other refusals.
 */
export function selectBinding(installed?: InstalledTypeScript): SelectedBinding {
  const module = installed?.module ?? (installed === undefined ? installedCompiler() : undefined);
  const version = installed?.version ?? module?.version ?? installedCompiler().version;
  const refusal = runtimeRefusal(version, installed?.runtime ?? runtimeOf(process.versions));
  if (refusal !== undefined) return { unsupported: refusal };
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
