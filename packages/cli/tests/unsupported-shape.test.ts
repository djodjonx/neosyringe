import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A bare `return defineBuilderConfig({...})` is a positioned `NEO_CONFIG_UNSUPPORTED` from the built
 * binary. The assigned form keeps the missing-provider diagnostic of that container.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
// Each case spawns the built CLI, which loads TypeScript. These cases neared or exceeded Vitest's 5 s
// default under TypeScript 6 with the packages tested in parallel (CI run 47130680274,
// job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;

const HINT = 'Assign the container to a const, then return the const.';

const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Missing {}',
  'export class Service { constructor(public dep: Missing) {} }',
  'export function makeContainer() {',
  '  return defineBuilderConfig({ injections: [{ token: Service }] });',
  '}',
  '',
].join('\n');

const CALL_COLUMN = CONTAINER.split('\n')[4]!.indexOf('defineBuilderConfig') + 1;

const ASSIGNED = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Missing {}',
  'export class Service { constructor(public dep: Missing) {} }',
  'export function makeContainer() {',
  '  const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  '  return container;',
  '}',
  '',
].join('\n');

const OTHER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Missing {}',
  'export class Needs { constructor(public dep: Missing) {} }',
  'export const container = defineBuilderConfig({ injections: [{ token: Needs }] });',
  '',
].join('\n');

const PROVIDER = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'interface ILogger { log(): string }',
  "class L1 implements ILogger { log(): string { return 'one'; } }",
  "class L2 implements ILogger { log(): string { return 'two'; } }",
  'declare const prod: boolean;',
  'export const container = defineBuilderConfig({',
  '  injections: [{ token: useInterface<ILogger>(), provider: prod ? L1 : L2 }],',
  '});',
  '',
].join('\n');

const PROVIDER_LINE = PROVIDER.split('\n').findIndex((line) => line.includes('provider: prod')) + 1;
const PROVIDER_COLUMN = PROVIDER.split('\n')[PROVIDER_LINE - 1]!.indexOf('prod ? L1 : L2') + 1;

const UNKNOWN = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Db {}',
  'export const container = defineBuilderConfig({',
  "  injections: [{ token: Db, lifecyle: 'transient' }],",
  '});',
  '',
].join('\n');

const UNKNOWN_LINE = UNKNOWN.split('\n').findIndex((line) => line.includes('lifecyle')) + 1;
const UNKNOWN_COLUMN = UNKNOWN.split('\n')[UNKNOWN_LINE - 1]!.indexOf('lifecyle') + 1;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-f92-')));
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
  for (const [name, text] of Object.entries(files)) write(path.join(root, name), text);
  return root;
}

function check(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string; out: string } {
  const ran = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr, out: `${ran.stdout}${ran.stderr}` };
}

describe('unsupported container shape', { timeout: TEST_TIMEOUT }, () => {
  it('exits 1 with the position of the call', () => {
    const root = project({ 'src/container.ts': CONTAINER });
    const ran = check(root, []);
    expect(ran.status).toBe(1);
    expect(ran.out).toContain(`src/container.ts:5:${CALL_COLUMN} error NEO_CONFIG_UNSUPPORTED`);
    expect(ran.out).toContain('defineBuilderConfig() must be assigned to a variable');
    expect(ran.out).toContain(`Fix: ${HINT}`);
  });

  it('--json reports one positioned entry', () => {
    const root = project({ 'src/container.ts': CONTAINER });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as {
      errors: Array<{ code?: string; severity?: string; file: string; line: number; column: number; type: string; message: string; hint?: string }>;
    };
    expect(report.errors).toHaveLength(1);
    const error = report.errors[0];
    if (error === undefined) throw new Error('entry missing');
    expect(error.code).toBe('NEO_CONFIG_UNSUPPORTED');
    expect(error.severity).toBe('error');
    expect(error.message).toContain('defineBuilderConfig() must be assigned to a variable');
    expect(error.file).toBe('src/container.ts');
    expect(error.line).toBe(5);
    expect(error.column).toBe(CALL_COLUMN);
    expect(error.type).toBe('unsupported');
    expect(error.hint).toBe(HINT);
  });

  it('two bare returns give two entries', () => {
    const two = [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'export class Missing {}',
      'export class Service { constructor(public dep: Missing) {} }',
      'export function makeContainer() {',
      '  return defineBuilderConfig({ injections: [{ token: Service }] });',
      '}',
      'export function makeOther() {',
      '  return defineBuilderConfig({ injections: [{ token: Service }] });',
      '}',
      '',
    ].join('\n');
    const root = project({ 'src/container.ts': two });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string; line: number }> };
    expect(report.errors).toHaveLength(2);
    expect(report.errors.every((error) => error.code === 'NEO_CONFIG_UNSUPPORTED')).toBe(true);
    expect(report.errors.map((error) => error.line).sort((a, b) => a - b)).toEqual([5, 8]);
  });

  it('the assigned form reports only the missing provider', () => {
    const root = project({ 'src/container.ts': ASSIGNED });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as { errors: Array<{ code?: string }> };
    expect(report.errors.map((error) => error.code)).toEqual(['NEO_MISSING_PROVIDER']);
  });

  it('another file keeps its missing provider error', () => {
    const root = project({ 'src/container.ts': CONTAINER, 'src/other.ts': OTHER });
    const ran = check(root, []);
    expect(ran.status).toBe(1);
    expect(ran.out).toContain('NEO_CONFIG_UNSUPPORTED');
    expect(ran.out).toContain('NEO_MISSING_PROVIDER');
    expect(ran.out).toContain('src/other.ts');
  });

  it('an unreadable provider exits 1 with its line and column', () => {
    const root = project({ 'src/container.ts': PROVIDER });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as {
      errors: Array<{ code?: string; file: string; line: number; column: number; type: string; message: string }>;
    };
    expect(report.errors).toHaveLength(1);
    const error = report.errors[0];
    if (error === undefined) throw new Error('entry missing');
    expect(error.code).toBe('NEO_CONFIG_UNSUPPORTED');
    expect(error.type).toBe('unsupported');
    expect(error.message).toContain('provider must be a class name or a namespace member; a conditional expression is not read.');
    expect(error.file).toBe('src/container.ts');
    expect(error.line).toBe(PROVIDER_LINE);
    expect(error.column).toBe(PROVIDER_COLUMN);
    const text = check(root, []).out;
    expect(text).toContain(`src/container.ts:${PROVIDER_LINE}:${PROVIDER_COLUMN} error NEO_CONFIG_UNSUPPORTED`);
  });

  it('unknown key exits 1 at the key in text and JSON', () => {
    const root = project({ 'src/container.ts': UNKNOWN });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as {
      errors: Array<{ code?: string; file: string; line: number; column: number; type: string; message: string }>;
    };
    expect(report.errors).toHaveLength(1);
    const error = report.errors[0];
    if (error === undefined) throw new Error('entry missing');
    expect(error.code).toBe('NEO_CONFIG_UNSUPPORTED');
    expect(error.type).toBe('unsupported');
    expect(error.message).toContain("unknown registration key 'lifecyle'. Did you mean 'lifecycle'?");
    expect(error.file).toBe('src/container.ts');
    expect(error.line).toBe(UNKNOWN_LINE);
    expect(error.column).toBe(UNKNOWN_COLUMN);
    const text = check(root, []);
    expect(text.status).toBe(1);
    expect(text.out).toContain(`src/container.ts:${UNKNOWN_LINE}:${UNKNOWN_COLUMN} error NEO_CONFIG_UNSUPPORTED`);
  });
});
