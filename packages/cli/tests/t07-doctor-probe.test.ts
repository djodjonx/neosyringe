import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Topic 07, doctor. `doctor --probe-build` builds a generated marker with the plugin and the bundler the project
 * resolves, so a green doctor can mean "the installed plugin transforms", not only "a config file names it". It is
 * opt-in: `doctor` alone still runs no code of the project. These tests run the built binary (needs `pnpm build`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const scratch: string[] = [];
// Each case starts a real CLI process; the marker cases also load TypeScript and build with esbuild.
// These exceeded Vitest's 5 s unit-test default under Node 20 coverage (CI run 46422912906).
const TEST_TIMEOUT = 30_000;
const PROCESS_TIMEOUT = 20_000;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  scratch.push(dir);
  return dir;
}

function link(target: string, at: string): void {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
}

interface Options {
  /** `real`: the plugin of this repository. `inert`: a plugin that transforms nothing. `throws`: a plugin whose main file throws on load. `options`: the esbuild factory throws the compiler option keys. */
  plugin: 'real' | 'inert' | 'throws' | 'options';
  bundler: boolean;
}

/** A project whose node_modules hold the built packages of this repository, or a plugin that does nothing. */
function project({ plugin, bundler }: Options): string {
  const dir = temp('t07-probe-project-');
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'probe-app', version: '1.0.0' }));
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true }, include: ['src'] }));
  const modules = path.join(dir, 'node_modules');
  link(path.join(repoRoot, 'node_modules/typescript'), path.join(modules, 'typescript'));
  link(path.join(repoRoot, 'packages/neosyringe'), path.join(modules, '@djodjonx/neosyringe'));
  if (plugin === 'real') {
    link(path.join(repoRoot, 'packages/unplugin'), path.join(modules, '@djodjonx/neosyringe-plugin'));
  } else {
    const placed = path.join(modules, '@djodjonx/neosyringe-plugin');
    mkdirSync(placed, { recursive: true });
    writeFileSync(path.join(placed, 'package.json'), JSON.stringify({ name: '@djodjonx/neosyringe-plugin', version: '0.0.0', main: 'index.cjs' }));
    const body = plugin === 'throws'
      ? "throw new Error('probe-plugin-cannot-load');\n"
      : plugin === 'options'
        ? "const { readFileSync } = require('node:fs');\nexports.neoSyringePlugin = { esbuild({ project }) { const config = JSON.parse(readFileSync(project, 'utf8')); throw new Error('options ' + Object.keys(config.compilerOptions).join(',')); } };\n"
        : "exports.neoSyringePlugin = { esbuild: () => ({ name: 'inert', setup() {} }) };\n";
    writeFileSync(path.join(placed, 'index.cjs'), body);
  }
  if (bundler) link(realpathSync(path.join(repoRoot, 'packages/unplugin/node_modules/esbuild')), path.join(modules, 'esbuild'));
  return dir;
}

interface Check {
  id: string;
  status: string;
  message: string;
  remedy?: string;
}

/** The marker check of `doctor --probe-build --json` run in `cwd`, with `TMPDIR` set to `tmpRoot`. */
function probe(cwd: string, tmpRoot: string, args: string[] = ['--probe-build']): { status: number | null; check: Check | undefined; stderr: string } {
  const ran = spawnSync(process.execPath, [cli, 'doctor', '--json', ...args], {
    cwd,
    encoding: 'utf8',
    timeout: PROCESS_TIMEOUT,
    killSignal: 'SIGKILL',
    // pnpm sets NODE_PATH to its own store: a bundler found there is not one the project resolves.
    env: { ...process.env, NODE_PATH: '', TMPDIR: tmpRoot, TEMP: tmpRoot, TMP: tmpRoot },
  });
  if (ran.error) throw ran.error;
  let checks: Check[] = [];
  try {
    const parsed: unknown = JSON.parse(ran.stdout);
    if (typeof parsed === 'object' && parsed !== null && 'checks' in parsed && Array.isArray(parsed.checks)) checks = parsed.checks;
  } catch {
    // a usage error prints another JSON document: no check
  }
  return { status: ran.status, check: checks.find((check) => check.id === 'plugin-marker-build'), stderr: ran.stderr };
}

describe('T07 doctor --probe-build', { timeout: TEST_TIMEOUT }, () => {
  it('T07-3 a project with the plugin installed passes the marker build', () => {
    const dir = project({ plugin: 'real', bundler: true });
    const result = probe(dir, temp('t07-probe-tmp-'));
    expect(result.check?.status).toBe('ok');
    expect(result.check?.message).toContain('esbuild');
    expect(result.check?.message).toContain('does not prove the wiring of your config');
    expect(result.status).toBe(1);
  });

  it('T07-3 a project whose plugin does not transform the marker is an error', () => {
    const dir = project({ plugin: 'inert', bundler: true });
    const result = probe(dir, temp('t07-probe-tmp-'));
    expect(result.check?.status).toBe('error');
    expect(result.status).toBe(1);
  });

  it('T07-3 no bundler resolved is unknown, never ok', () => {
    const dir = project({ plugin: 'real', bundler: false });
    const result = probe(dir, temp('t07-probe-tmp-'));
    expect(result.check?.status).toBe('unknown');
    expect(result.check?.message).toContain('esbuild');
  });

  it('T07-3 the probe leaves no file behind and runs no user config', () => {
    const dir = project({ plugin: 'real', bundler: true });
    writeFileSync(path.join(dir, 'vite.config.js'), "import { writeFileSync } from 'node:fs';\nwriteFileSync('user-config-ran.txt', 'ran');\nexport default {};\n");
    const before = readdirSync(dir).sort();
    const tmpRoot = temp('t07-probe-tmp-');
    const result = probe(dir, tmpRoot);
    expect(result.check?.status).toBe('ok');
    expect(readdirSync(dir).sort()).toEqual(before);
    expect(existsSync(path.join(dir, 'user-config-ran.txt'))).toBe(false);
    // the fixture lived in the OS temp directory and is gone
    expect(readdirSync(tmpRoot)).toEqual([]);
  });

  it('T07-3 without the flag doctor builds nothing and has no marker check', () => {
    const dir = project({ plugin: 'real', bundler: true });
    const result = probe(dir, temp('t07-probe-tmp-'), []);
    expect(result.check).toBeUndefined();
  });

  it('L1b-P4 a plugin that resolves but throws on load is an error check, with no stack and no temp dir', () => {
    const dir = project({ plugin: 'throws', bundler: true });
    const tmpRoot = temp('t07-probe-tmp-');
    const result = probe(dir, tmpRoot);
    expect(result.check?.status).toBe('error');
    expect(result.status).toBe(1);
    expect(result.check?.message).toContain('probe-plugin-cannot-load');
    expect(result.check?.remedy).toBe(
      'Reinstall matching versions of the NeoSyringe packages. Check the plugin loads with node -e "require(\'@djodjonx/neosyringe-plugin\')".',
    );
    expect(result.check?.message).not.toMatch(/\n\s+at /);
    expect(result.stderr).not.toMatch(/UnhandledPromiseRejection|^\s+at /m);
    expect(readdirSync(tmpRoot)).toEqual([]);
  });

  it('T07-3 the probe tsconfig has paths and no baseUrl', () => {
    const dir = project({ plugin: 'options', bundler: true });
    const result = probe(dir, temp('t07-probe-tmp-'));
    expect(result.check?.status).toBe('error');
    expect(result.check?.message).toContain('paths');
    expect(result.check?.message).not.toContain('baseUrl');
  });

  it('T07-3 a temporary folder the OS cannot give is an unknown check in the report, not a crash', () => {
    const dir = project({ plugin: 'real', bundler: true });
    const missingRoot = path.join(temp('t07-probe-tmp-'), 'does-not-exist');
    const result = probe(dir, missingRoot);
    expect(result.check?.status).toBe('unknown');
    expect(result.check?.message).toContain('temporary folder');
    expect(result.check?.message).toContain('no marker was built');
  });
});
