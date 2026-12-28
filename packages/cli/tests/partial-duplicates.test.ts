import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { containerFile, NEO, removeProjects, writeProject } from '../../core/tests/helpers/unresolvedProject';

// #578, A1 and A9 on the command line. Needs `pnpm build`.

const cli = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.mjs');

afterEach(removeProjects);

const PARTIALS = `${NEO}export class A {}
export const p1 = definePartialConfig({
  injections: [{ token: A }],
});
export const p2 = definePartialConfig({
  injections: [{ token: A }],
});
`;

/** A container that extends the two partials of `partials.ts`. */
const extending = (name: string): string => [
  NEO.trimEnd(),
  "import { p1, p2 } from './partials.js';",
  `export const ${name} = defineBuilderConfig({ name: '${name}', extends: [p1, p2], injections: [] });`,
  '',
].join('\n');

interface Reported {
  errorCount: number;
  errors: Array<{ code?: string; file: string; line: number; column: number; message: string; hint?: string }>;
}

function checked(files: Readonly<Record<string, string>>): { status: number | null; errors: unknown[] } {
  const root = writeProject(files);
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as Reported;
  return {
    status: ran.status,
    errors: report.errors.map(({ code, file, line, column, message, hint }) => ({ code, file, line, column, message, hint })),
  };
}

/** The one error of the pair: at the `token` of `p2`. */
const SECOND = {
  code: 'NEO_DUPLICATE_PROVIDER',
  file: 'src/partials.ts',
  line: 7,
  column: 18,
  message: "Duplicate registration: 'A' is already registered in partial 'p1'.",
  hint: "Keep one declaration of 'A': remove the duplicate.",
};

describe('duplicates between partials on the command line', () => {
  it('two partials', () => {
    expect(checked({ 'src/partials.ts': PARTIALS, 'src/container.ts': extending('App') })).toEqual({ status: 1, errors: [SECOND] });
  }, 60_000);

  it('once per place', () => {
    const acrossFiles = checked({ 'src/partials.ts': PARTIALS, 'src/one.ts': extending('One'), 'src/two.ts': extending('Two') });
    const oneFile = checked({
      'src/partials.ts': PARTIALS,
      'src/both.ts': `${extending('One')}export const Two = defineBuilderConfig({ name: 'Two', extends: [p1, p2], injections: [] });\n`,
    });
    // A container with a registration of its own, to show the helper of a single builder reads the same.
    const alone = checked({ 'src/container.ts': containerFile([], []) });

    expect({ acrossFiles, oneFile, alone }).toEqual({
      acrossFiles: { status: 1, errors: [SECOND] },
      oneFile: { status: 1, errors: [SECOND] },
      alone: { status: 0, errors: [] },
    });
  }, 120_000);
});
