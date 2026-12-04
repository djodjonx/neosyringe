import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The page written by the built `neosyringe-check --graph` names files relative to the
 * working directory. Runs the built binary (needs `pnpm build`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-graph-page-')));
  scratch.push(root);
  write(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['src'],
  }));
  write(path.join(root, 'src/main.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class A {}',
    'export class B { constructor(public a: A) {} }',
    'export const container = defineBuilderConfig({ injections: [{ token: A }, { token: B }] });',
    '',
  ].join('\n'));
  write(path.join(root, 'src/nested/sub.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class C {}',
    'export const nested = defineBuilderConfig({ injections: [{ token: C }] });',
    '',
  ].join('\n'));
  return root;
}

describe('graph page paths', { timeout: TEST_TIMEOUT }, () => {
  it('built binary --graph writes relative paths', () => {
    const root = project();
    const ran = spawnSync(process.execPath, [cli, '--graph', 'graph.html'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    const file = readFileSync(path.join(root, 'graph.html'), 'utf8');
    expect(ran.status).toBe(0);
    expect(file).not.toContain(path.basename(root));
    expect(file).not.toContain(root);
    expect(file).toContain('"sourcePath":"src/main.ts"');
    expect(file).toContain('"sourcePath":"src/nested/sub.ts"');
  });
});
