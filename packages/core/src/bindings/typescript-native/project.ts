import * as path from 'node:path';
import type { NativeCompiler } from './api';
import { startProcess, type ProcessExits } from './process';

/** One tsconfig as the 7.1 API read it. `options` is the compiler's own object (numeric enums): only a session of this binding opens it. */
export interface NativeProjectConfig {
  options: unknown;
  fileNames: readonly string[];
  root: string;
}

/**
 * Reads a `tsconfig.json` with `api.parseConfigFile` in a process of its own, closed on return. No option is converted by hand.
 * The refusal of an option the compiler dropped shows later, in the diagnostics of the program a session builds.
 */
export function readNativeProject(compiler: NativeCompiler, configPath: string, exits: ProcessExits): NativeProjectConfig {
  const root = path.dirname(configPath).replace(/\\/g, '/');
  const api = startProcess(compiler, { cwd: root });
  try {
    const parsed = api.parseConfigFile(configPath.replace(/\\/g, '/'));
    if (parsed.errors.length > 0) {
      throw new Error(`Could not read ${configPath}: ${parsed.errors.map((error) => error.text).join('; ')}`);
    }
    return { options: parsed.options, fileNames: parsed.fileNames, root };
  } finally {
    exits.close(api);
  }
}
