import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveProjectConfig } from '../src/resolveProjectConfig';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it('reports malformed JSON through the public error even when the config path contains backslashes', () => {
  const read = vi.spyOn(ts.sys, 'readFile').mockReturnValue('{ "compilerOptions": ');
  try {
    expect(() => resolveProjectConfig(process.cwd(), 'C:\\virtual\\broken\\tsconfig.json'))
      .toThrow(/\[NeoSyringe\] Could not read .*tsconfig\.json:/);
  } finally {
    read.mockRestore();
  }
});

it('returns the absolute paths of the references', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'resolve-refs-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'a'), { recursive: true });
  mkdirSync(path.join(dir, 'b'), { recursive: true });
  writeFileSync(path.join(dir, 'a/tsconfig.json'), JSON.stringify({ compilerOptions: { composite: true }, include: ['*.ts'] }));
  writeFileSync(path.join(dir, 'b/tsconfig.json'), JSON.stringify({ compilerOptions: { composite: true }, include: ['*.ts'] }));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    files: [],
    references: [{ path: './a/tsconfig.json' }, { path: './b' }],
  }));
  const listed = resolveProjectConfig(dir, path.join(dir, 'tsconfig.json'));
  expect(listed.references).toEqual([
    path.resolve(dir, 'a/tsconfig.json'),
    path.resolve(dir, 'b/tsconfig.json'),
  ]);

  const empty = mkdtempSync(path.join(tmpdir(), 'resolve-refs-none-'));
  dirs.push(empty);
  writeFileSync(path.join(empty, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true }, include: ['*.ts'] }));
  expect(resolveProjectConfig(empty).references).toEqual([]);
});
