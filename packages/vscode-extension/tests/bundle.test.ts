import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

/**
 * The package list and the activation file are the built extension, not a stub.
 */

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIZE_LIMIT = 50_000;

function underLimit(size: number): boolean {
  return size <= SIZE_LIMIT;
}

function activationEvents(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || !('activationEvents' in value)) {
    throw new Error('package.json has no activationEvents');
  }
  const events = value.activationEvents;
  if (!Array.isArray(events) || !events.every((item) => typeof item === 'string')) {
    throw new Error('activationEvents is not a string list');
  }
  return events;
}

it('the package lists no source map', () => {
  const map = path.join(packageRoot, 'dist/extension.js.map');
  expect(existsSync(map)).toBe(true);
  const vsce = path.join(packageRoot, 'node_modules/@vscode/vsce/vsce');
  const result = spawnSync(process.execPath, [vsce, 'ls', '--no-dependencies'], {
    cwd: packageRoot,
    encoding: 'utf8',
    timeout: 25_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  expect(result.status, result.stderr).toBe(0);
  const lines = result.stdout.split(/\r?\n/).map((line) => line.replaceAll('\\', '/'));
  expect(lines.some((line) => line.includes('dist/extension.js'))).toBe(true);
  expect(lines.some((line) => line.endsWith('.map'))).toBe(false);
}, 30_000);

it('the package has the page of the panel and no graph library', () => {
  const vsce = path.join(packageRoot, 'node_modules/@vscode/vsce/vsce');
  const result = spawnSync(process.execPath, [vsce, 'ls', '--no-dependencies'], { cwd: packageRoot, encoding: 'utf8', timeout: 25_000, stdio: ['ignore', 'pipe', 'pipe'] });
  const media = result.stdout.split(/\r?\n/).map((line) => line.replaceAll('\\', '/')).filter((line) => line.startsWith('media/'));
  expect(media.sort()).toEqual(['media/codicon.ttf', 'media/map.css', 'media/map.js']);
}, 30_000);

it('dist/extension.js holds no compiler and is under 50,000 bytes', () => {
  const file = path.join(packageRoot, 'dist/extension.js');
  expect(underLimit(statSync(file).size)).toBe(true);
  expect(readFileSync(file, 'utf8')).not.toContain('getDefaultLibFilePath');
});

it('the size check accepts the limit and refuses one byte more', () => {
  expect(underLimit(0)).toBe(true);
  expect(underLimit(50_000)).toBe(true);
  expect(underLimit(50_001)).toBe(false);
});

it('activation waits for a TypeScript file', () => {
  const raw: unknown = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  expect(activationEvents(raw)).toEqual(['onLanguage:typescript']);
});
