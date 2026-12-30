import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { containerFile, didYouMean, removeProjects, unresolvedNameAt, writeProject } from '../../core/tests/helpers/unresolvedProject';

/** #637: the command line refuses a provider or a `resolve` argument with no value at run time. Needs `pnpm build`. */

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');
const R = 'export class Reel { run(): number { return 1; } }\nexport class Other {}\n';

/** The fix of each error of the last run. */
let hints: unknown[] = [];

afterEach(removeProjects);

/** The errors of `neosyringe-check --json` on a project of `r.ts` and `main.ts`: code, file, line, column, message. */
function errorsOf(main: string): unknown[] {
  const root = writeProject({ 'src/r.ts': R, 'src/main.ts': main });
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number; column: number; message: string; hint?: string }> };
  hints = report.errors.map((error) => error.hint);
  return report.errors.map(({ code, file, line, column, message }) => ({ code, file, line, column, message }));
}

/** The one error a test expects, at the first `at` of `main`. */
function one(main: string, code: string, at: string, message: string) {
  const before = main.slice(0, main.indexOf(at)).split('\n');
  return [{ code, file: 'src/main.ts', line: before.length, column: before.at(-1)!.length + 1, message }];
}

const nameRefusal = (main: string, code: string): string =>
  unresolvedNameAt('src/main.ts', main, 'Reell', main.indexOf('Reell'), didYouMean('./r.js', 'Reell', 'Reel'))
    .replace('NEO_TOKEN_UNSUPPORTED', code);

describe('a name with no value at run time on the command line', () => {
  it('A1 provider', () => {
    const main = containerFile(
      ["import { Reell } from './r.js';", 'interface Base { run(): number }'],
      ['{ token: useInterface<Base>(), provider: Reell }'],
    );

    expect(errorsOf(main)).toEqual(one(main, 'NEO_CONFIG_UNSUPPORTED', '{ token', nameRefusal(main, 'NEO_CONFIG_UNSUPPORTED')));
    expect(hints).toEqual(['Declare the name here, or import it from a module that exports it.']);
  }, 60_000);

  it('A2 resolve', () => {
    const main = `${containerFile(["import { Reel } from './r.js';", "import { Reell } from './r.js';"], ['{ token: Reel }'])}export const answer = App.resolve(Reell);\n`;

    expect(errorsOf(main)).toEqual(one(main, 'NEO_TOKEN_UNSUPPORTED', 'App.resolve', nameRefusal(main, 'NEO_TOKEN_UNSUPPORTED')));
  }, 60_000);

  it('A3 type only', () => {
    const main = `${containerFile(["import type { Reel as A } from './r.js';", "import { Reel } from './r.js';"], ['{ token: Reel }'])}export const answer = App.resolve(A);\n`;

    expect(errorsOf(main)).toEqual(one(
      main,
      'NEO_TOKEN_UNSUPPORTED',
      'App.resolve',
      "NEO_TOKEN_UNSUPPORTED: type-only-class 'A' is imported as a type only, so this name holds no class at run time.",
    ));
  }, 60_000);
});
