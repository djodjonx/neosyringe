import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const TEST_TIMEOUT = 30_000;

const CLASSES = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export abstract class Base { abstract go(): string }',
  "export class Impl extends Base { go() { return 'ok' } }",
  'export interface IRunner { go(): string }',
  'export abstract class AbstractRunner implements IRunner { abstract go(): string }',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(container: string): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-abstract-')));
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
  write(path.join(root, 'src/container.ts'), `${CLASSES}\n${container}\n`);
  return root;
}

function check(cwd: string): { status: number | null; stdout: string } {
  const ran = spawnSync(process.execPath, [cli, '--json'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: ran.status, stdout: ran.stdout };
}

function expectStable(container: string, status: number, className?: string): void {
  const root = project(container);
  const first = check(root);
  const second = check(root);
  expect(first.status).toBe(status);
  expect(second.stdout).toBe(first.stdout);
  if (className === undefined) return;
  const report = JSON.parse(first.stdout) as { errors: Array<{ type: string; message: string }> };
  const error = report.errors.find((entry) => entry.type === 'type-mismatch');
  expect(error?.message).toContain(className);
  expect(error?.message).toContain('abstract');
}

describe('abstract provider', { timeout: TEST_TIMEOUT }, () => {
  it('CLI abstract token alone exits 1', () => {
    expectStable(
      'export const c = defineBuilderConfig({ injections: [{ token: Base }] });',
      1,
      'Base',
    );
  });

  it('CLI abstract provider for an interface exits 1', () => {
    expectStable(
      'export const c = defineBuilderConfig({ injections: [{ token: useInterface<IRunner>(), provider: AbstractRunner }] });',
      1,
      'AbstractRunner',
    );
  });

  it('CLI wrong shape of an abstract token exits 1', () => {
    const root = project(
      "export class Lost { run() { return 'no' } }\nexport const c = defineBuilderConfig({ injections: [{ token: Base, provider: Lost }] });",
    );
    const ran = check(root);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as { errors: Array<{ type: string; message: string }> };
    expect(report.errors.map((error) => [error.type, error.message])).toEqual([
      ['type-mismatch', "Type mismatch: Provider 'Lost' is not assignable to token type 'Base'."],
    ]);
  });

  it('CLI abstract token with a concrete provider exits 0', () => {
    expectStable(
      'export const c = defineBuilderConfig({ injections: [{ token: Base, provider: Impl }] });',
      0,
    );
  });

  it('CLI abstract token with a factory exits 0', () => {
    expectStable(
      'export const c = defineBuilderConfig({ injections: [{ token: Base, provider: () => new Impl(), useFactory: true, dependencies: [] }] });',
      0,
    );
  });
});
