import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Topic 86: `neosyringe-check --json` on a project that uses one type from two versions of a package.
 * Runs the built binary (needs `pnpm build`, and `packages/core/dist` after a core edit).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const V1_DTS = 'export interface Client { query(sql: string): number }\nexport declare class Pool implements Client { constructor(); query(sql: string): number }\n';
const V2_DTS = 'export interface Client { queryV2(sql: string, params: unknown[]): Promise<number> }\n';

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** The spec tree: fakelib 1.0.0 at the top, fakelib 2.0.0 nested under `@scope/otherlib`, plus a container. */
function project(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t86-cli-')));
  scratch.push(root);
  write(path.join(root, 'node_modules/fakelib/package.json'), JSON.stringify({
    name: 'fakelib', version: '1.0.0', main: 'index.js', types: 'index.d.ts',
  }));
  write(path.join(root, 'node_modules/fakelib/index.d.ts'), V1_DTS);
  write(path.join(root, 'node_modules/fakelib/index.js'), 'export class Pool { query() { return 1; } }\n');
  const other = path.join(root, 'node_modules/@scope/otherlib');
  write(path.join(other, 'package.json'), JSON.stringify({
    name: '@scope/otherlib', version: '1.0.0', main: 'index.js', types: 'index.d.ts',
  }));
  write(path.join(other, 'index.d.ts'), "export type { Client as NestedClient } from 'fakelib';\n");
  write(path.join(other, 'index.js'), 'export {};\n');
  write(path.join(other, 'node_modules/fakelib/package.json'), JSON.stringify({
    name: 'fakelib', version: '2.0.0', main: 'index.js', types: 'index.d.ts',
  }));
  write(path.join(other, 'node_modules/fakelib/index.d.ts'), V2_DTS);
  write(path.join(other, 'node_modules/fakelib/index.js'), 'export {};\n');
  write(path.join(root, 'container.ts'), [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    "import { Pool, type Client } from 'fakelib';",
    "import type { NestedClient } from '@scope/otherlib';",
    'class NeedsV2 { constructor(readonly c: NestedClient) {} run() { return this.c.queryV2(\'x\', []); } }',
    'export const container = defineBuilderConfig({ name: \'A\', injections: [',
    '  { token: useInterface<Client>(), provider: Pool }, { token: NeedsV2 },',
    '] });',
    '',
  ].join('\n'));
  write(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['container.ts'],
  }));
  return root;
}

function check(cwd: string): { status: number | null; stdout: string } {
  const ran = spawnSync(process.execPath, [cli, '--json', '-p', 'tsconfig.json'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: ran.status, stdout: ran.stdout };
}

describe('T86 package version', { timeout: TEST_TIMEOUT }, () => {
  it('T86-P5 neosyringe-check --json reports NEO_TOKEN_BOUNDARY_UNSUPPORTED for two versions', () => {
    const root = project();
    const first = check(root);
    const second = check(root);
    expect(first.status).toBe(1);
    const report = JSON.parse(first.stdout) as { errors: Array<{ code?: string; message?: string }> };
    expect(report.errors[0]?.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(report.errors[0]?.message).toContain('package-version');
    expect(second.stdout).toBe(first.stdout);
  });
});
