import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HashUtils } from '@djodjonx/neosyringe-core/testing';
import { afterEach, describe, expect, it } from 'vitest';

/** What `neosyringe-check` says of a refused class of a built package (#639). Runs the built binary (needs `pnpm build`). */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const scratch: string[] = [];
const TEST_TIMEOUT = 60_000;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** An application beside `@acme/tokens`, whose `Secret` is not listed. The registration is on line 4 of `src/main.ts`. */
function project(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-package-class-cli-')));
  scratch.push(root);
  const descriptor = 'v1|named|pkg/@acme/tokens/dist/index.d.ts|Mailer|';
  write(root, {
    'package.json': JSON.stringify({ name: '@acme/app', version: '1.0.0', type: 'module' }),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, skipLibCheck: true, types: [] },
      include: ['src'],
    }),
    'src/main.ts': `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';
import { SecretMailer, type Mailer } from '@acme/tokens';
export const container = defineBuilderConfig({ injections: [
  { token: useInterface<Mailer>(), provider: SecretMailer },
] });
`,
    'node_modules/@acme/tokens/package.json': JSON.stringify({
      name: '@acme/tokens', version: '1.0.0', type: 'module', types: './dist/index.d.ts',
      dependencies: { '@djodjonx/neosyringe': '*' },
      neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    }),
    'node_modules/@acme/tokens/dist/index.d.ts': `export interface Mailer { send(message: string): void }
export interface Secret { key: string }
export declare class SecretMailer implements Mailer { constructor(secret: Secret); send(message: string): void }
`,
    'node_modules/@acme/tokens/dist/tokens-manifest.json': JSON.stringify({
      schemaVersion: 1,
      packageName: '@acme/tokens',
      contractVersion: '1',
      tokens: [{
        exportPath: 'dist/index.d.ts',
        exportName: 'MailerToken',
        runtimeKey: `Mailer_${HashUtils.hashDescriptor(descriptor)}`,
        descriptor,
        typeExport: { exportPath: 'dist/index.d.ts', exportName: 'Mailer' },
      }],
    }),
  });
  mkdirSync(path.join(root, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/neosyringe'), path.join(root, 'node_modules/@djodjonx/neosyringe'), 'junction');
  return root;
}

function check(cwd: string, ...args: string[]): { status: number | null; stdout: string; out: string } {
  const ran = spawnSync(process.execPath, [cli, '--project', 'tsconfig.json', ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status: ran.status, stdout: ran.stdout, out: `${ran.stdout}${ran.stderr}` };
}

const HEAD = 'NEO_TOKEN_BOUNDARY_UNSUPPORTED: token-not-listed @acme/tokens Secret. ';
const STACK = /^ {4}at /m;

/** The two ways that work for a constructor the application cannot edit. */
function expectWays(message: string): void {
  expect(message).toContain('useFactory: true) whose dependencies are tokens of this project or tokens a manifest lists, not Secret');
  expect(message).toContain('extends SecretMailer and declares its own constructor, with parameter types this project can use');
}

describe('the CLI on a refused class of a built package', { timeout: TEST_TIMEOUT }, () => {
  it('A2 check locates the refusal', () => {
    const ran = check(project());
    expect(ran.status, ran.out).toBe(1);
    expect(ran.out).toMatch(/src\/main\.ts:4:\d+ error /);
    expect(ran.out).toContain(HEAD);
    expectWays(ran.out);
    expect(ran.out).toMatch(/Fix: /);
    expect(ran.out).not.toMatch(STACK);
  });

  it('A2 check --json lists the refusal', () => {
    const ran = check(project(), '--json');
    expect(ran.status, ran.out).toBe(1);
    const report = JSON.parse(ran.stdout) as { errorCount: number; fatal?: string; errors: { code?: string; file?: string; line?: number; message: string; hint?: string }[] };
    expect({ errorCount: report.errorCount, fatal: report.fatal }).toEqual({ errorCount: 1, fatal: undefined });
    expect(report.errors[0]).toMatchObject({ code: 'NEO_TOKEN_BOUNDARY_UNSUPPORTED', file: 'src/main.ts', line: 4 });
    expect(report.errors[0]?.message.startsWith(HEAD), report.errors[0]?.message).toBe(true);
    expectWays(report.errors[0]?.message ?? '');
    expect(report.errors[0]?.hint).toBeTruthy();
    expect(ran.out).not.toMatch(STACK);
  });
});
