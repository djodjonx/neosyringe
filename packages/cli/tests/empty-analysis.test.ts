import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A check that analysed nothing fails and says why. Runs the built binary
 * (`packages/cli/dist/index.mjs`, needs `pnpm --filter "./packages/cli" build`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const scratch: string[] = [];
// Each case spawns the built CLI, which loads TypeScript. These cases neared or exceeded Vitest's 5 s
// default under TypeScript 6 with the packages tested in parallel (CI run 47130680274,
// job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;

const STUB = `import { defineBuilderConfig } from '@djodjonx/neosyringe';
function defineBuilderConfig(config: any) { return config; }
`;

const MISSING_PROVIDER = `${STUB}
export class Missing {}
export class Service { constructor(public dep: Missing) {} }
export const container = defineBuilderConfig({ injections: [{ token: Service }] });
`;

const ONE_CONTAINER = `${STUB}
class Repo {}
class Service { constructor(repo: Repo) {} }
export const container = defineBuilderConfig({ injections: [{ token: Service }, { token: Repo }] });
`;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
}

function run(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: ran.status, stdout: ran.stdout ?? '', stderr: ran.stderr ?? '' };
}

/** Root `files: []` plus `tsconfig.app.json` whose container misses a provider. */
function referencesRoot(): string {
  const dir = temp('neo-empty-refs-');
  write(path.join(dir, 'tsconfig.json'), JSON.stringify({
    files: [],
    references: [{ path: './tsconfig.app.json' }],
  }));
  write(path.join(dir, 'tsconfig.app.json'), JSON.stringify({
    compilerOptions: { composite: true, strict: true, types: [], outDir: 'out' },
    include: ['src'],
  }));
  write(path.join(dir, 'src/container.ts'), MISSING_PROVIDER);
  return dir;
}

function oneFile(prefix: string, source: string, files: string[]): string {
  const dir = temp(prefix);
  write(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, types: [], noEmit: true },
    files,
  }));
  return dir;
}

describe('empty analysis', { timeout: TEST_TIMEOUT }, () => {
  it('references-only root exits 1 and names each reference and -p', () => {
    const dir = referencesRoot();
    const ran = run(dir, []);

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
    expect(ran.stderr).toContain('includes no file and its "references" are not followed');
    expect(ran.stderr).toContain(path.join(dir, 'tsconfig.app.json'));
    expect(ran.stderr).toContain('Run neosyringe-check -p <path> for each project, or list their files in "include".');
  });

  it('-p on the referenced project reports its errors', () => {
    const dir = referencesRoot();
    const ran = run(dir, ['-p', 'tsconfig.app.json']);

    expect(ran.status).toBe(1);
    expect(`${ran.stdout}${ran.stderr}`).toContain('NEO_MISSING_PROVIDER');
  });

  it('missing listed file exits 1 and names it', () => {
    const dir = oneFile('neo-empty-gone-', '', ['src/gone.ts']);
    const ran = run(dir, []);

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('src/gone.ts');
    expect(ran.stderr).toContain('cannot be read');
  });

  it('no container exits 1', () => {
    const dir = oneFile('neo-empty-none-', '', ['src/app.ts']);
    write(path.join(dir, 'src/app.ts'), 'export const x = 1;\n');
    const ran = run(dir, []);

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('nothing was validated');
  });

  it('no container with --allow-empty --json exits 0 with containerCount 0', () => {
    const dir = oneFile('neo-empty-allow-', '', ['src/app.ts']);
    write(path.join(dir, 'src/app.ts'), 'export const x = 1;\n');
    const ran = run(dir, ['--allow-empty', '--json']);
    const report = JSON.parse(ran.stdout) as { filesAnalyzed?: number; containerCount?: number };

    expect(ran.status).toBe(0);
    expect(report.containerCount).toBe(0);
    expect(report.filesAnalyzed).toBe(1);
  });

  it('--json success reports one file, one container', () => {
    const dir = oneFile('neo-empty-one-', '', ['src/app.ts']);
    write(path.join(dir, 'src/app.ts'), ONE_CONTAINER);
    const ran = run(dir, ['--json']);
    const report = JSON.parse(ran.stdout) as { schemaVersion?: number; filesAnalyzed?: number; containerCount?: number };

    expect(ran.status).toBe(0);
    expect(report.filesAnalyzed).toBe(1);
    expect(report.containerCount).toBe(1);
    expect(report.schemaVersion).toBe(1);
  });

  it('--json fatal on references root holds the code and filesAnalyzed 0', () => {
    const dir = referencesRoot();
    const ran = run(dir, ['--json']);
    const report = JSON.parse(ran.stdout) as { schemaVersion?: number; filesAnalyzed?: number; fatal?: string };

    expect(ran.status).toBe(1);
    expect(report.fatal).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
    expect(report.fatal).toContain('includes no file');
    expect(report.filesAnalyzed).toBe(0);
    expect(report.schemaVersion).toBe(1);
  });

  it('root with one file and one reference: exit 0, notice once', () => {
    const dir = temp('neo-empty-notice-');
    write(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { strict: true, types: [], noEmit: true },
      files: ['src/root.ts'],
      references: [{ path: './tsconfig.app.json' }],
    }));
    write(path.join(dir, 'tsconfig.app.json'), JSON.stringify({
      compilerOptions: { composite: true, strict: true, types: [], outDir: 'out' },
      include: ['src'],
    }));
    write(path.join(dir, 'src/root.ts'), ONE_CONTAINER);
    write(path.join(dir, 'src/container.ts'), 'export const other = 1;\n');
    const ran = run(dir, []);
    const notices = ran.stderr.split('NEO_PROJECT_REFERENCES_UNSUPPORTED').length - 1;

    expect(ran.status).toBe(0);
    expect(notices).toBe(1);
  });

  it('directory reference is named as its tsconfig.json and -p on it runs', () => {
    const dir = temp('neo-empty-dirref-');
    write(path.join(dir, 'tsconfig.json'), JSON.stringify({
      files: [],
      references: [{ path: './app' }],
    }));
    write(path.join(dir, 'app/tsconfig.json'), JSON.stringify({
      compilerOptions: { composite: true, strict: true, types: [], outDir: 'out' },
      include: ['src'],
    }));
    write(path.join(dir, 'app/src/container.ts'), MISSING_PROVIDER);
    const appConfig = path.join(dir, 'app', 'tsconfig.json');
    const ran = run(dir, []);

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain(appConfig);

    const followed = run(dir, ['-p', appConfig]);
    expect(followed.status).toBe(1);
    expect(`${followed.stdout}${followed.stderr}`).toContain('NEO_MISSING_PROVIDER');
  });

  it('--json fatal on a tsconfig parse error carries filesAnalyzed', () => {
    const dir = temp('neo-empty-parse-');
    write(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { strict: true, types: [], noEmit: true },
      exclude: 5,
      files: ['src/app.ts'],
    }));
    write(path.join(dir, 'src/app.ts'), 'export const x = 1;\n');
    const ran = run(dir, ['--json']);
    const report = JSON.parse(ran.stdout) as { fatal?: string; filesAnalyzed?: number };

    expect(ran.status).toBe(1);
    expect(typeof report.fatal).toBe('string');
    expect(report.fatal?.length).toBeGreaterThan(0);
    expect(report.filesAnalyzed).toBe(1);
  });

  it('--json fatal on a tokens-manifest failure carries the counts', () => {
    const dir = oneFile('neo-empty-tokens-', '', ['src/app.ts']);
    write(path.join(dir, 'src/app.ts'), ONE_CONTAINER);
    // The path of the manifest is a directory: the write fails.
    write(path.join(dir, 'package.json'), JSON.stringify({ name: '@acme/empty', version: '1.0.0' }));
    const ran = run(dir, ['--json', '--tokens-manifest', 'src', '--contract-version', 'v1']);
    const report = JSON.parse(ran.stdout) as { fatal?: string; filesAnalyzed?: number; containerCount?: number };

    expect(ran.status).toBe(1);
    expect(report.fatal).toContain('EISDIR');
    expect(report.filesAnalyzed).toBe(1);
    expect(report.containerCount).toBe(1);
  });
});
