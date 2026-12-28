import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/** #582: the built CLI refuses a registration that names a class imported as a type only. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const HEAD = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  "import type { A, IA } from './k';",
  'const port = useInterface<IA>();',
];
const REGISTRATIONS = [
  '{ token: A }',
  '{ token: port, provider: A }',
  "{ token: port, useFactory: true, dependencies: [A], provider: () => ({ id: 'x' }) }",
];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** `neosyringe-check --json` over one container: its exit code and what it reports, each at the text of its position. */
function check(registration: string): { status: number | null; errors: unknown[] } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-type-only-')));
  scratch.push(root);
  const source = [...HEAD, `export const box = defineBuilderConfig({ injections: [${registration}] });`, ''].join('\n');
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], noEmit: true, paths: { '@djodjonx/neosyringe': [neosyringeTypes] } },
    include: ['src'],
  }));
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src/k.ts'), "export interface IA { id: string }\nexport class A implements IA { id = 'a' }\n");
  writeFileSync(path.join(root, 'src/container.ts'), source);
  const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; line: number; column: number; message: string }> };
  const lines = source.split('\n');
  return { status: ran.status, errors: report.errors.map((error) => [error.code, lines[error.line - 1]!.slice(error.column - 1), error.message]) };
}

describe('a class imported as a type only on the command line', { timeout: TEST_TIMEOUT }, () => {
  it('A9 check fails', () => {
    for (const registration of REGISTRATIONS) {
      expect(check(registration), registration).toEqual({
        status: 1,
        errors: [[
          'NEO_TOKEN_UNSUPPORTED',
          `${registration}] });`,
          "NEO_TOKEN_UNSUPPORTED: type-only-class 'A' is imported as a type only, so this name holds no class at run time.",
        ]],
      });
    }
  });
});
