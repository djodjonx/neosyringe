import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const binary = path.join(repo, 'packages/cli/dist/index.mjs');
const types = path.join(repo, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-usage-'));
  scratch.push(dir);
  mkdirSync(path.join(dir, 'src'));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true,
      types: [], paths: { '@djodjonx/neosyringe': [types] },
    },
    include: ['src'],
  }));
  writeFileSync(path.join(dir, 'src', 'container.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class A {}',
    'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
  ].join('\n'));
  return dir;
}

function check(cwd: string, args: string[]) {
  return spawnSync(process.execPath, [binary, ...args], { cwd, encoding: 'utf8' });
}

describe('built CLI argument validation', () => {
  it('refuses equals form without analyzing the default project', () => {
    const result = check(project(), ['--project=tsconfig.build.json']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Write --project tsconfig.build.json');
    expect(result.stdout).not.toContain('Analyzing project');
  });

  it('returns just one fatal JSON report for an unknown flag', () => {
    const result = check(project(), ['--json', '--strict']);
    expect(result.status).toBe(2);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toMatchObject({ ok: false, fatal: expect.stringContaining('--strict') });
  });

  it('writes the default graph when the next argument is -p', () => {
    const dir = project();
    const result = check(dir, ['--graph', '-p', 'tsconfig.json']);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(path.join(dir, 'neosyringe-graph.html'))).toBe(true);
    expect(existsSync(path.join(dir, '-p'))).toBe(false);
  });
});
