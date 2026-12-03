import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Topic 10, `workspace-link`: the declaration files of the project that is analysed are its own, wherever the CLI is
 * started from. `-p packages/tokens/tsconfig.json` run from the monorepo root checks the producer in its folder: a
 * token declared in its own `.d.ts` is not a producer read through a link. Runs the built binary (needs `pnpm build`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
// Each case spawns the built CLI, which loads TypeScript. These cases neared or exceeded Vitest's 5 s
// default under TypeScript 6 with the packages tested in parallel (CI run 47130680274,
// job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** A monorepo root and `packages/tokens`: a producer that publishes a tokens manifest and declares `User` in its own `.d.ts`. */
function monorepo(): { root: string; producer: string } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-t10-cwd-')));
  scratch.push(root);
  const producer = path.join(root, 'packages/tokens');
  write(path.join(root, 'package.json'), JSON.stringify({ name: 'monorepo-root', private: true, version: '0.0.0' }));
  write(path.join(producer, 'package.json'), JSON.stringify({
    name: '@acme/tokens',
    version: '1.0.0',
    type: 'module',
    neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
  }));
  write(path.join(producer, 'tsconfig.json'), JSON.stringify({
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
    include: ['src'],
  }));
  write(path.join(producer, 'src/user.d.ts'), 'export interface User { id: string }\n');
  write(path.join(producer, 'src/container.ts'), [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    "import type { User } from './user';",
    'export const container = defineBuilderConfig({',
    '  injections: [{ token: useInterface<User>(), provider: () => ({ id: "1" }), dependencies: [] }],',
    '});',
    '',
  ].join('\n'));
  return { root, producer };
}

function check(cwd: string, args: string[]): { status: number | null; out: string } {
  const ran = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status: ran.status, out: `${ran.stdout}${ran.stderr}` };
}

describe('T10 workspace-link, where the CLI is started from', { timeout: TEST_TIMEOUT }, () => {
  it('T10-W6 the producer checked from its folder is not a workspace link', () => {
    const { producer } = monorepo();
    const ran = check(producer, ['--project', 'tsconfig.json']);
    expect(ran.out).not.toContain('workspace-link');
    expect(ran.status).toBe(0);
  });

  it('T10-W7 the producer checked from the monorepo root with -p is not a workspace link', () => {
    const { root } = monorepo();
    const ran = check(root, ['-p', 'packages/tokens/tsconfig.json']);
    expect(ran.out).not.toContain('workspace-link');
    expect(ran.status).toBe(0);
  });
});
