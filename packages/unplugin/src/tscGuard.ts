import { SUPPORTED_TYPESCRIPT, checkTypeScript, unsupportedTypeScriptMessage } from '@djodjonx/neosyringe-core/context';

export interface TypeScriptGuardResult {
  exitCode: 0 | 1;
  stderr: string;
}

/**
 * The verdict of `neosyringe-tsc-guard` on an installed TypeScript version. `tsc` 7 is a native executable and never loads
 * the ts-patch transformer, so this check runs before it, in the documented build script. A pre-release warns and continues,
 * as `neosyringe-check` does.
 */
export function typescriptGuard(version: string): TypeScriptGuardResult {
  const support = checkTypeScript(version);
  if (support === 'unsupported') return { exitCode: 1, stderr: unsupportedTypeScriptMessage(version) };
  if (support === 'unknown') {
    return {
      exitCode: 0,
      stderr: `[neosyringe-tsc-guard] typescript ${version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`,
    };
  }
  return { exitCode: 0, stderr: '' };
}
