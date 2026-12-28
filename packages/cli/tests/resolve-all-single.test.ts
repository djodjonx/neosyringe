import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/** #577: the built CLI refuses a list read of a token registered without `multi: true`. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;
const CODE = 'NEO_MULTI_REQUIRES_RESOLVE_ALL';

const HEAD = "import { defineBuilderConfig, definePartialConfig } from '@djodjonx/neosyringe';\nexport class Thing { id = 1 }\nexport class Use {}\n";

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Reported {
  code?: string;
  line: number;
  column: number;
  message: string;
  hint?: string;
}

/** `neosyringe-check --json` over one file: its exit code and what it reports, each at the text of its position. */
function check(body: string): { status: number | null; errors: Array<Reported & { at: string }> } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-resolve-all-')));
  scratch.push(root);
  const source = HEAD + body;
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], noEmit: true, paths: { '@djodjonx/neosyringe': [neosyringeTypes] } },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src/container.ts'), source);
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Reported[] };
  const lines = source.split('\n');
  return { status: ran.status, errors: report.errors.map((error) => ({ ...error, at: lines[error.line - 1]!.slice(error.column - 1) })) };
}

describe('a list read of a token registered without multi on the command line', { timeout: TEST_TIMEOUT }, () => {
  it('check refuses the call', () => {
    const own = "export const box = defineBuilderConfig({ injections: [{ token: Thing }] });\n";
    const partial = 'export const part = definePartialConfig({ injections: [{ token: Thing }] });\nexport const box = defineBuilderConfig({ extends: [part], injections: [] });\n';
    const parent = 'export const parent = defineBuilderConfig({ injections: [{ token: Thing }] });\nexport const box = defineBuilderConfig({ useContainer: parent, injections: [] });\n';
    for (const [name, config] of Object.entries({ own, partial, parent })) {
      const { status, errors } = check(`${config}box.resolveAll(Thing);\n`);
      expect(status, name).toBe(1);
      expect(errors.map((error) => [error.code, error.at]), name).toEqual([[CODE, 'box.resolveAll(Thing);']]);
      expect(errors[0]!.message, name).toBe(`${CODE}: 'Thing' is registered without multi: true; the list is empty`);
      expect(errors[0]!.hint, name).toBe("Add multi: true to the registration of 'Thing'.");
    }
  });

  it('check refuses the call in a closed container', () => {
    const { errors } = check("export const box = defineBuilderConfig({ injections: [{ token: Thing }], optimization: { mode: 'closed', roots: [Thing] } });\nbox.resolveAll(Thing);\n");

    expect(errors.map((error) => [error.code, error.message])).toEqual([[CODE, `${CODE}: 'Thing' is registered without multi: true`]]);
    expect(errors[0]!.hint).toBe("Add multi: true to the registration of 'Thing', and list { all: 'Thing' } in optimization.roots of the closed container, not 'Thing'.");
  });

  it('check refuses the factory', () => {
    const { status, errors } = check(
      'export const box = defineBuilderConfig({ injections: [{ token: Thing }, { token: Use, provider: () => new Use(), useFactory: true, dependencies: [{ all: Thing }] }] });\n',
    );
    expect(status).toBe(1);
    expect(errors.map((error) => error.code)).toEqual([CODE]);
    expect(errors[0]!.at.startsWith('token: Use')).toBe(true);
    expect(errors[0]!.hint).toBe("Add multi: true to the registration of 'Thing'.");
  });
});
