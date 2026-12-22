// The packages that use core pin one exact version: `workspace:*` in the source.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'scripts/ci/core-pin.mjs');
const CORE = '@djodjonx/neosyringe-core';
const FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs.length = 0;
});

function fixture(manifests: Record<string, unknown>[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-core-pin-'));
  dirs.push(dir);
  manifests.forEach((manifest, index) => {
    const folder = path.join(dir, 'packages', `p${index}`);
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'package.json'), JSON.stringify(manifest));
  });
  return dir;
}

function run(args: string[], cwd = root) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

describe('core-pin', () => {
  it('every package manifest that names core uses workspace:*', () => {
    // No argument, from another folder: the default root is the repo of the script.
    const result = run([], tmpdir());
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout.split('\n').filter((line) => line !== '').sort()).toEqual([
      '@djodjonx/neosyringe-cli',
      '@djodjonx/neosyringe-lsp',
      '@djodjonx/neosyringe-plugin',
      '@djodjonx/neosyringe-ui',
      'neosyringe-vscode',
    ]);
  });

  it('a range other than workspace:* in any dependency field fails and names the package', () => {
    for (const field of FIELDS) {
      for (const range of ['^4.0.0', 'workspace:^']) {
        const dir = fixture([
          { name: 'pinned', dependencies: { [CORE]: 'workspace:*' } },
          { name: 'loose', [field]: { [CORE]: range } },
        ]);
        const result = run([dir]);
        expect(result.stderr, `${field} ${range}`).toBe(`loose depends on ${CORE} by ${range}\n`);
        expect(result.status, `${field} ${range}`).toBe(1);
      }
    }
  });

  it('a repo where no package names core fails', () => {
    const others = fixture([{ name: 'alone', dependencies: { typescript: '^5.9.3' } }]);
    for (const dir of [others, fixture([])]) {
      const result = run([dir]);
      expect(result.stderr).toBe(`no package names ${CORE}\n`);
      expect(result.status).toBe(1);
    }
  });
});
