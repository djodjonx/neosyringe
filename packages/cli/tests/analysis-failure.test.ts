import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * An unresolved token is a positioned error next to the other diagnostics of the project.
 * A failure that still stops the run names its file, line and column.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
// Each case spawns the built CLI, which loads TypeScript. These cases neared or exceeded Vitest's 5 s
// default under TypeScript 6 with the packages tested in parallel (CI run 47130680274,
// job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;

const CONTAINER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Missing {}',
  'export class Service { constructor(public dep: Missing) {} }',
  'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  '',
].join('\n');

const OTHER = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  "import { Repo } from './not-written-yet';",
  'export const other = defineBuilderConfig({ injections: [{ token: Repo }] });',
  '',
].join('\n');

// The error of `other.ts` is at the import that names no module.
const OTHER_COLUMN = OTHER.split('\n')[1]!.indexOf("'./not-written-yet'") + 1;

const VALID_A = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class A {}',
  'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
  '',
].join('\n');

const VALID_B = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class B {}',
  'export const other = defineBuilderConfig({ injections: [{ token: B }] });',
  '',
].join('\n');

const BAD = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Service {}',
  'export function make() {',
  '  return defineBuilderConfig({ injections: [{ token: Service }] });',
  '}',
  '',
].join('\n');

const BARE_INTERFACE = [
  "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
  'export class A {}',
  'export const container = defineBuilderConfig({ injections: [{ token: useInterface(), provider: A }] });',
  '',
].join('\n');

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function project(files: Record<string, string>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-f96-')));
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

describe('analysis failures on the command line', { timeout: TEST_TIMEOUT }, () => {
  it('lists both errors with their positions', () => {
    const root = project({ 'src/container.ts': CONTAINER, 'src/other.ts': OTHER });
    const ran = check(root, []);
    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain(`src/other.ts:2:${OTHER_COLUMN} error NEO_TOKEN_UNSUPPORTED`);
    expect(ran.stderr).toContain('src/container.ts:4:');
  });

  it('--json has two positioned errors and no fatal', () => {
    const root = project({ 'src/container.ts': CONTAINER, 'src/other.ts': OTHER });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(1);
    const report = JSON.parse(ran.stdout) as {
      errors: Array<{ code?: string; file: string; line: number; column: number }>;
      fatal?: string;
    };
    expect(report.errors).toHaveLength(2);
    expect(report.errors.map((error) => error.code).sort()).toEqual(['NEO_MISSING_PROVIDER', 'NEO_TOKEN_UNSUPPORTED']);
    const unresolved = report.errors.find((error) => error.file === 'src/other.ts');
    if (unresolved === undefined) throw new Error('other.ts entry missing');
    expect(unresolved.line).toBe(2);
    expect(unresolved.column).toBe(OTHER_COLUMN);
    expect(report.fatal).toBeUndefined();
  });

  it('--json on two valid containers is ok', () => {
    const root = project({ 'src/container.ts': VALID_A, 'src/other.ts': VALID_B });
    const ran = check(root, ['--json']);
    expect(ran.status).toBe(0);
    const report = JSON.parse(ran.stdout) as { ok: boolean; errors: unknown[] };
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
  });

  it('an unexpected positioned error names file, line and column', () => {
    const root = project({ 'src/bad.ts': BAD });
    const text = check(root, ['--retention-report']);
    expect(text.status).toBe(1);
    const marker = '❌ Unexpected error: ';
    const at = text.stderr.indexOf(marker);
    expect(at).toBeGreaterThanOrEqual(0);
    const positioned = text.stderr.slice(at + marker.length).split('\n')[0]?.trim() ?? '';
    expect(positioned.startsWith('src/bad.ts:4:10 defineBuilderConfig() must be assigned')).toBe(true);

    const json = check(root, ['--json', '--retention-report', 'out.json']);
    expect(json.status).toBe(1);
    const report = JSON.parse(json.stdout) as { fatal?: string };
    expect(report.fatal).toBe(positioned);
  });

  it('the retention report prints the stored useInterface error', () => {
    const root = project({ 'src/container.ts': BARE_INTERFACE });
    const text = check(root, ['--retention-report']);
    expect(text.status).toBe(1);
    expect(text.out).toContain('useInterface() must have a type argument');
    expect(text.out).not.toContain('must be assigned');
  });
});
