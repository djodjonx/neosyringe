import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A required constructor parameter whose token only has `multi: true` registrations would receive `undefined`.
 * The built CLI refuses it with one coded error at the registration of the consumer.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const MULTI_ONLY = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export interface IPlugin { name: string }',
  "export class P1 implements IPlugin { name = 'p1'; }",
  'export class One { constructor(public p: IPlugin) {} }',
  'export const container = defineBuilderConfig({ injections: [',
  '  { token: useInterface<IPlugin>(), provider: P1, multi: true },',
  '  { token: One },',
  '] });',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-multi-only-')));
  scratch.push(root);
  writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      types: [],
      noEmit: true,
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['src'],
  }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return root;
}

describe('a multi-only constructor parameter on the command line', { timeout: TEST_TIMEOUT }, () => {
  it('neosyringe-check --json exits 1 with NEO_MULTI_REQUIRES_RESOLVE_ALL', () => {
    const root = project({ 'src/container.ts': MULTI_ONLY });
    const ran = spawnSync(process.execPath, [cli, '--json'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as {
      ok: boolean;
      errors: Array<{ code?: string; file: string; line: number; column: number; message: string; hint?: string }>;
      fatal?: string;
    };
    expect(report.ok).toBe(false);
    expect(report.fatal).toBeUndefined();
    expect(report.errors.map((error) => error.code)).toEqual(['NEO_MULTI_REQUIRES_RESOLVE_ALL']);
    const [error] = report.errors;
    const line = MULTI_ONLY.split('\n').findIndex((text) => text.includes('{ token: One }')) + 1;
    expect(error.file).toBe('src/container.ts');
    expect(error.line).toBe(line);
    expect(error.column).toBe(MULTI_ONLY.split('\n')[line - 1]!.indexOf('token: One') + 1);
    for (const text of ["'One'", "'p'", "'IPlugin'", 'resolveAll']) expect(error.message).toContain(text);
    expect(error.hint).toContain('resolveAll');
    expect(error.hint).toContain('single provider');
  });
});
