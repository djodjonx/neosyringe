import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A constructor that takes an interface the old container declares would receive a text the old container does not
 * know. The built CLI refuses it at the registration of the consumer.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const SOURCE = [
  "import { declareContainerTokens, defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export interface ILog { log(): void }',
  'const legacy = declareContainerTokens<{ ILog: ILog }>({});',
  'export class Audit { constructor(readonly log: ILog) {} }',
  'export const container = defineBuilderConfig({ useContainer: legacy, injections: [',
  '  { token: Audit },',
  '] });',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-declared-')));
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

describe('a declared interface on the command line', { timeout: TEST_TIMEOUT }, () => {
  it('CLI refuses', () => {
    const root = project({ 'src/container.ts': SOURCE });
    const ran = spawnSync(process.execPath, [cli, '--json'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    const report = JSON.parse(ran.stdout) as {
      ok: boolean;
      errors: Array<{ code?: string; file: string; line: number; message: string; hint?: string }>;
    };
    expect(report.errors.map((error) => error.code)).toEqual(['NEO_TOKEN_UNSUPPORTED']);
    expect(ran.status).toBe(1);
    const [error] = report.errors;
    expect(error?.file).toBe('src/container.ts');
    expect(error?.line).toBe(SOURCE.split('\n').findIndex((text) => text.includes('{ token: Audit }')) + 1);
    for (const text of ["'ILog'", "'Audit'", "parameter 'log'", 'useFactory: true']) expect(error?.message).toContain(text);
    expect(error?.hint).toContain('factory');
  });
});
