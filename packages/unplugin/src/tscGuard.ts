import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SUPPORTED_TYPESCRIPT, selectBinding } from '@djodjonx/neosyringe-core/context';

export interface TypeScriptGuardResult {
  exitCode: 0 | 1;
  stderr: string;
}

/** ts-patch 3 and 4 start each file they patched with this line. `tsc` loads `_tsc.js`, `nest build` loads `typescript.js`. */
function isPatched(typescriptDir: string, file: string): boolean {
  try {
    return readFileSync(path.join(typescriptDir, 'lib', file), 'utf8').startsWith('/// tsp-module:');
  } catch {
    return false;
  }
}

/**
 * The verdict of `neosyringe-tsc-guard` on an installed TypeScript version. `tsc` 7 is a native executable and never loads
 * the ts-patch transformer, so this check runs before it, in the documented build script: on 7.1 it names the bundler plugin, the
 * way the build runs there. A pre-release of 7.1 stops too; any other pre-release warns and continues, as `neosyringe-check` does.
 * With `typescriptDir`, the folder of that TypeScript, a version it lets through also stops while ts-patch has not patched it:
 * the build would exit 0 and the program would throw at start.
 */
export function typescriptGuard(version: string, typescriptDir?: string): TypeScriptGuardResult {
  const selected = selectBinding({ version, nativeOnly: 'bundler-plugin' });
  if ('unsupported' in selected) return { exitCode: 1, stderr: selected.unsupported };
  const warning = selected.unknown
    ? `[neosyringe-tsc-guard] typescript ${version} is a pre-release: NeoSyringe cannot compare it with the supported range ${SUPPORTED_TYPESCRIPT}.`
    : '';
  if (typescriptDir !== undefined && !['_tsc.js', 'typescript.js'].every((file) => isPatched(typescriptDir, file))) {
    const major = version.startsWith('5.') ? 3 : 4;
    const unpatched = `[neosyringe-tsc-guard] typescript ${version} is not patched by ts-patch: it would compile without the NeoSyringe transformer. Install ts-patch@${major} and patch it: npm install -D ts-patch@${major} && npx ts-patch install`;
    return { exitCode: 1, stderr: [warning, unpatched].filter((line) => line !== '').join('\n') };
  }
  return { exitCode: 0, stderr: warning };
}
