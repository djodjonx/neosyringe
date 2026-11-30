import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

it('preserves historical bytes and LF sources even with Windows Git autocrlf enabled', () => {
  const root = process.cwd();
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe checkout '));
  const historical = 'audit/historical/audit-types.mjs';
  const original = readFileSync(path.join(root, historical));
  const source = 'export const ready = true;\n';
  const git = (...args: string[]): void => {
    const ran = spawnSync('git', ['-c', 'core.autocrlf=true', ...args], { cwd: dir, encoding: 'utf8' });
    expect(ran.error).toBeUndefined();
    expect(ran.status, ran.stderr).toBe(0);
  };
  try {
    git('init');
    mkdirSync(path.join(dir, 'audit/historical'), { recursive: true });
    writeFileSync(path.join(dir, '.gitattributes'), readFileSync(path.join(root, '.gitattributes')));
    writeFileSync(path.join(dir, historical), original);
    writeFileSync(path.join(dir, 'source.ts'), source);
    git('add', '.');
    rmSync(path.join(dir, historical));
    rmSync(path.join(dir, 'source.ts'));
    git('checkout-index', '--all');
    expect(readFileSync(path.join(dir, historical))).toEqual(original);
    expect(readFileSync(path.join(dir, 'source.ts'), 'utf8')).toBe(source);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
