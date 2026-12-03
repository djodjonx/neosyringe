import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * A piped stdout or stderr only keeps the first 64 KiB when the process calls `process.exit` before the
 * pipe has accepted the rest. These tests run the built binary (needs `pnpm build`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
const children: ChildProcess[] = [];
// Each case starts the built CLI, which loads TypeScript on a generated project. Above Vitest's 5 s default.
const TEST_TIMEOUT = 120_000;

afterEach(() => {
  for (const child of children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** `gen.mjs` from the pipe-output spec: N `Dep` / `Service` pairs. Invalid registers services only. */
function containerSource(count: number, kind: 'valid' | 'invalid'): string {
  let source = "import { defineBuilderConfig } from '@djodjonx/neosyringe';\n";
  for (let i = 0; i < count; i++) {
    source += `export class Dep${i} {}\nexport class Service${i} { constructor(public dep: Dep${i}) {} }\n`;
  }
  const tokens = Array.from({ length: count }, (_, i) => (
    kind === 'valid' ? `{ token: Dep${i} }, ` : '') + `{ token: Service${i} }`);
  source += `export const container = defineBuilderConfig({ injections: [${tokens.join(', ')}] });\n`;
  return source;
}

function project(count: number, kind: 'valid' | 'invalid'): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-pipe-')));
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
  write(path.join(root, 'src/container.ts'), containerSource(count, kind));
  return root;
}

function runPiped(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 1e9,
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: ran.status, stdout: ran.stdout ?? '', stderr: ran.stderr ?? '' };
}

/** Same argv, with stdout and stderr redirected to files. The fds are closed before the bytes are read. */
function runToFiles(cwd: string, args: string[]): { status: number | null; stdout: Buffer; stderr: Buffer } {
  const stdoutPath = path.join(cwd, 'stdout.txt');
  const stderrPath = path.join(cwd, 'stderr.txt');
  const stdoutFd = openSync(stdoutPath, 'w');
  const stderrFd = openSync(stderrPath, 'w');
  let status: number | null = null;
  try {
    const ran = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      stdio: ['ignore', stdoutFd, stderrFd],
      maxBuffer: 1e9,
      env: { ...process.env, NO_COLOR: '1' },
    });
    status = ran.status;
  } finally {
    closeSync(stdoutFd);
    closeSync(stderrFd);
  }
  return { status, stdout: readFileSync(stdoutPath), stderr: readFileSync(stderrPath) };
}

function errorCountOf(text: string): number | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && 'errorCount' in value && typeof value.errorCount === 'number') {
      return value.errorCount;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** `containers` is the array `renderRetentionReport` prints (`RetentionReport`). */
function containerCountOf(text: string): number | undefined {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && 'containers' in value && Array.isArray(value.containers)) {
      return value.containers.length;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

describe('piped CLI output', { timeout: TEST_TIMEOUT }, () => {
  it('--json through a pipe is complete above 64 KiB', () => {
    const cwd = project(300, 'invalid');
    const piped = runPiped(cwd, ['--json']);
    const filed = runToFiles(cwd, ['--json']);
    expect(errorCountOf(piped.stdout)).toBe(300);
    expect(Buffer.byteLength(piped.stdout)).toBe(filed.stdout.length);
    expect(piped.status).toBe(1);
    expect(piped.status).toBe(filed.status);
  });

  it('--json through a pipe below 64 KiB', () => {
    const cwd = project(1, 'invalid');
    const piped = runPiped(cwd, ['--json']);
    const filed = runToFiles(cwd, ['--json']);
    expect(errorCountOf(piped.stdout)).toBe(1);
    expect(Buffer.byteLength(piped.stdout)).toBe(filed.stdout.length);
    expect(piped.status).toBe(1);
    expect(piped.status).toBe(filed.status);
  });

  it('--retention-report through a pipe is complete above 64 KiB', () => {
    const cwd = project(400, 'valid');
    const piped = runPiped(cwd, ['--retention-report']);
    const filed = runToFiles(cwd, ['--retention-report']);
    expect(containerCountOf(piped.stdout)).toBe(1);
    expect(Buffer.byteLength(piped.stdout)).toBe(filed.stdout.length);
    expect(piped.status).toBe(0);
    expect(piped.status).toBe(filed.status);
  });

  it('the text report on a piped stderr is complete with 300 errors', () => {
    const cwd = project(300, 'invalid');
    const piped = runPiped(cwd, []);
    const filed = runToFiles(cwd, []);
    expect(piped.stderr).toContain('Service299');
    expect(Buffer.byteLength(piped.stderr)).toBe(filed.stderr.length);
    expect(piped.status).toBe(1);
    expect(piped.status).toBe(filed.status);
  });

  it('a reader that closes the pipe early still ends the CLI', async () => {
    const cwd = project(400, 'valid');
    const filed = runToFiles(cwd, ['--retention-report']);
    const child = spawn(process.execPath, [cli, '--retention-report'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, NO_COLOR: '1' },
    });
    children.push(child);
    // The reader closes stdout before the CLI writes. The run must still end with
    // the code of the same run written to a file. The CLI exits through the `error`
    // listener or ends by itself because `process.exitCode` is already set.
    child.stdout?.destroy();
    const status = await new Promise<number | null>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve(child.exitCode);
        return;
      }
      child.once('close', (code) => resolve(code));
    });
    expect(status).not.toBeNull();
    expect(status).toBe(filed.status);
    expect(status).toBe(0);
  });
});
