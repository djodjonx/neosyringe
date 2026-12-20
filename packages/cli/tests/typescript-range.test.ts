import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Runs the built CLI (`packages/cli/dist/index.mjs`, needs `pnpm --filter ./packages/cli build`)
 * against a TypeScript that exports only a version.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const require = createRequire(import.meta.url);
const realTypeScript = require.resolve('typescript');
const MESSAGE = 'NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found 7.0.2. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2".';
const PRE_RELEASE_WARNING = '[neosyringe-check] typescript 6.1.0-beta is a pre-release: NeoSyringe cannot compare it with the supported range ~5.9.3 || ~6.0.3 || ~7.1.2.';
// Each case spawns the built CLI, which loads TypeScript. These cases neared or exceeded Vitest's 5 s
// default under TypeScript 6 with the packages tested in parallel (CI run 47130680274,
// job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;
const PRE_RELEASE_UNSUPPORTED = 'NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ~5.9.3 || ~6.0.3 || ~7.1.2; found 6.1.0-beta. Install a supported version: npm install -D "typescript@~5.9.3 || ~6.0.3 || ~7.1.2".';
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function layout(): { dir: string; bin: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-ts-range-cli-')));
  scratch.push(dir);
  const cliDir = path.join(dir, 'node_modules/@djodjonx/neosyringe-cli');
  mkdirSync(cliDir, { recursive: true });
  cpSync(path.join(repoRoot, 'packages/cli/package.json'), path.join(cliDir, 'package.json'));
  cpSync(path.join(repoRoot, 'packages/cli/dist'), path.join(cliDir, 'dist'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/core'), path.join(dir, 'node_modules/@djodjonx/neosyringe-core'));
  symlinkSync(path.join(repoRoot, 'packages/ui'), path.join(dir, 'node_modules/@djodjonx/neosyringe-ui'));
  const typescriptDir = path.join(dir, 'node_modules/typescript');
  mkdirSync(typescriptDir, { recursive: true });
  writeFileSync(path.join(typescriptDir, 'package.json'), JSON.stringify({ name: 'typescript', version: '7.0.2', main: 'index.js' }));
  writeFileSync(path.join(typescriptDir, 'index.js'), "exports.version = '7.0.2';\nexports.versionMajorMinor = '7.0';\n");
  return { dir, bin: path.join(cliDir, 'dist/index.mjs') };
}

/** Same CLI install, with a CJS `typescript` that is the real compiler and reports `6.1.0-beta`. */
function preReleaseLayout(): { dir: string; bin: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-ts-range-cli-')));
  scratch.push(dir);
  const cliDir = path.join(dir, 'node_modules/@djodjonx/neosyringe-cli');
  mkdirSync(cliDir, { recursive: true });
  cpSync(path.join(repoRoot, 'packages/cli/package.json'), path.join(cliDir, 'package.json'));
  cpSync(path.join(repoRoot, 'packages/cli/dist'), path.join(cliDir, 'dist'), { recursive: true });
  symlinkSync(path.join(repoRoot, 'packages/core'), path.join(dir, 'node_modules/@djodjonx/neosyringe-core'));
  symlinkSync(path.join(repoRoot, 'packages/ui'), path.join(dir, 'node_modules/@djodjonx/neosyringe-ui'));
  const typescriptDir = path.join(dir, 'node_modules/typescript');
  mkdirSync(typescriptDir, { recursive: true });
  writeFileSync(path.join(typescriptDir, 'package.json'), JSON.stringify({ name: 'typescript', version: '6.1.0-beta', main: 'index.js' }));
  writeFileSync(
    path.join(typescriptDir, 'index.js'),
    `module.exports = { ...require(${JSON.stringify(realTypeScript)}), version: '6.1.0-beta' };\n`,
  );
  return { dir, bin: path.join(cliDir, 'dist/index.mjs') };
}

function occurrences(text: string, line: string): number {
  return text.split(line).length - 1;
}

function run(dir: string, bin: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [bin, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: ran.status, stdout: ran.stdout ?? '', stderr: ran.stderr ?? '' };
}

describe('CLI typescript range', { timeout: TEST_TIMEOUT }, () => {
  it('neosyringe-check exits 1 with the message on 7.0.2, text and --json fatal', () => {
    const { dir, bin } = layout();
    const text = run(dir, bin, []);
    const json = run(dir, bin, ['--json']);
    const report = JSON.parse(json.stdout) as { fatal?: string };

    expect(text.status).toBe(1);
    expect(text.stderr).toContain(MESSAGE);
    expect(text.stderr).not.toContain('TypeError');
    expect(json.status).toBe(1);
    expect(report.fatal).toBe(MESSAGE);
  });

  it('CLI pre-release warns once and continues', () => {
    const { dir, bin } = preReleaseLayout();
    const text = run(dir, bin, []);
    const json = run(dir, bin, ['--json']);
    const report = JSON.parse(json.stdout) as { fatal?: string };

    expect(occurrences(text.stderr, PRE_RELEASE_WARNING)).toBe(1);
    expect(text.stderr).not.toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    expect(text.stdout).not.toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    expect(occurrences(json.stderr, PRE_RELEASE_WARNING)).toBe(1);
    expect(json.stderr).not.toContain('NEO_TYPESCRIPT_UNSUPPORTED');
    expect(report.fatal).not.toBe(PRE_RELEASE_UNSUPPORTED);
  });
});
