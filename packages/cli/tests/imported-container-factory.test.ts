import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/** #581: the built CLI refuses a factory that resolves from a container of another file. */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];

const KERNEL = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "export class Db { q = 'row' }",
  "export const kernel = defineBuilderConfig({ name: 'Kernel', injections: [{ token: Db }] });",
  '',
].join('\n');
const REGISTRATION = '{ token: S, useFactory: true, dependencies: [], provider: () => new S(kernel.resolve(Db).q) }';
const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { Db, kernel } from './k';",
  'class S { constructor(readonly q: string) {} }',
  `export const app = defineBuilderConfig({ name: 'App', injections: [${REGISTRATION}] });`,
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('an imported container on the command line', { timeout: 30_000 }, () => {
  it('the check fails at the registration that resolves an imported container', () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-imported-container-')));
    scratch.push(root);
    writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, types: [], noEmit: true, paths: { '@djodjonx/neosyringe': [neosyringeTypes] } },
      include: ['src'],
    }));
    mkdirSync(path.join(root, 'src'));
    writeFileSync(path.join(root, 'src/k.ts'), KERNEL);
    writeFileSync(path.join(root, 'src/container.ts'), CONTAINER);

    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; file: string; line: number; column: number; message: string }> };
    const lines = CONTAINER.split('\n');
    const errors = report.errors.map((error) => [
      error.code, path.basename(error.file), lines[error.line - 1]!.slice(error.column - 1), error.message,
    ]);

    expect({ status: ran.status, errors }).toEqual({
      status: 1,
      errors: [[
        'NEO_UNDECLARED_FACTORY_DEP',
        'container.ts',
        `${REGISTRATION}] });`,
        "NEO_UNDECLARED_FACTORY_DEP: factory 'S' resolves a captured container instead of its context.",
      ]],
    });
  });
});
