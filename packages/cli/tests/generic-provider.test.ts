import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// #589 A2: `neosyringe-check`, from the built CLI, on one generic class that provides two forms of one interface.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 60_000;

const CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
export interface User { id: string; name: string }
export interface Order { id: string; total: number }
export interface Repo<T> { find(id: string): T | undefined }
export class MemoryRepo<T extends { id: string }> implements Repo<T> {
  private readonly items = new Map<string, T>();
  find(id: string): T | undefined { return this.items.get(id); }
}
export const c = defineBuilderConfig({
  injections: [
    { token: useInterface<Repo<User>>(), provider: MemoryRepo },
    { token: useInterface<Repo<Order>>(), provider: MemoryRepo },
  ],
});
`;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-generic-')));
  scratch.push(root);
  write(path.join(root, 'tsconfig.json'), JSON.stringify({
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
  write(path.join(root, 'src/container.ts'), CONTAINER);
  return root;
}

describe('a generic class for a generic interface', { timeout: TEST_TIMEOUT }, () => {
  it('two forms pass the check', () => {
    const ran = spawnSync(process.execPath, [cli, '--json'], { cwd: project(), encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const report = JSON.parse(ran.stdout) as { errors: Array<{ type: string; message: string }> };

    expect({ errors: report.errors.map((error) => [error.type, error.message]), status: ran.status }).toEqual({ errors: [], status: 0 });
  });
});
