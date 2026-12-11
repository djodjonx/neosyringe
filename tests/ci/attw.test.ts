import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { isRecord, recordOf } from './helpers/json';

// A2: scripts/ci/attw.mjs runs the pinned `@arethetypeswrong/cli` on the packed archives of core, ui, plugin, runtime
// and lsp and exits non-zero on any problem. It packs from the build on disk (`pnpm build` first).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(root, 'scripts/ci/attw.mjs');
const PACKAGES = ['core', 'ui', 'unplugin', 'neosyringe', 'lsp'];
// Packing five packages runs `pnpm pack` five times, then attw on each: slower than the default 5 s.
const TEST_TIMEOUT = 180_000;

const scratches: string[] = [];

function scratch(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'attw-test-'));
  scratches.push(dir);
  return dir;
}

function attw(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync('node', [SCRIPT, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

function problemLines(stdout: string): string[] {
  return stdout.split('\n').filter((line) => line.startsWith('PROBLEM '));
}

function run(command: string, args: readonly string[], cwd: string): void {
  // COPYFILE_DISABLE: bsdtar (macOS) adds `._*` AppleDouble entries that attw cannot read; GNU tar ignores it
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, COPYFILE_DISABLE: '1' } });
  if (ran.status !== 0) throw new Error(`${command} ${args.join(' ')} failed\n${ran.stdout}\n${ran.stderr}`);
}

afterEach(() => {
  for (const dir of scratches.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('attw', () => {
  it('attw reports no problem in any mode on the five packed archives', () => {
    const ran = attw([]);
    expect({ status: ran.status, problems: problemLines(ran.stdout) }).toEqual({ status: 0, problems: [] });
    const clean = ran.stdout.split('\n').filter((line) => line.startsWith('ok '));
    expect(clean.sort()).toEqual([
      'ok @djodjonx/neosyringe',
      'ok @djodjonx/neosyringe-core',
      'ok @djodjonx/neosyringe-lsp',
      'ok @djodjonx/neosyringe-plugin',
      'ok @djodjonx/neosyringe-ui',
    ]);
  }, TEST_TIMEOUT);

  // A mutation proof on the five archives of the pack: only the ui archive is changed, in a copy, by deleting
  // `typesVersions["*"].serialize` from its manifest. The five archives go to attw together.
  it('attw names only ui serialize under node10 when its typesVersions key is dropped', () => {
    const archives = scratch();
    placeArchives(archives, undefined, root, PACKAGES);
    const files = readdirSync(archives).filter((file) => file.endsWith('.tgz'));
    expect(files).toHaveLength(5);
    const ui = files.find((file) => file.startsWith('djodjonx-neosyringe-ui-'));
    expect(ui).toBeDefined();
    const unpacked = scratch();
    run('tar', ['-xzf', path.join(archives, ui!), '-C', unpacked], root);
    const manifestPath = path.join(unpacked, 'package/package.json');
    const pkg = recordOf(readFileSync(manifestPath, 'utf8'), 'ui manifest');
    const star = isRecord(pkg.typesVersions) ? pkg.typesVersions['*'] : undefined;
    if (isRecord(star)) delete star.serialize;
    if (isRecord(pkg.typesVersions) && isRecord(star) && Object.keys(star).length === 0) delete pkg.typesVersions;
    writeFileSync(manifestPath, `${JSON.stringify(pkg, null, 2)}\n`);
    mkdirSync(path.join(unpacked, 'out'));
    const mutated = path.join(unpacked, 'out', ui!);
    run('tar', ['-czf', mutated, '-C', unpacked, 'package'], root);
    const others = files.filter((file) => file !== ui).map((file) => path.join(archives, file));
    const ran = attw([...others, mutated]);
    expect(ran.status).toBe(1);
    expect(problemLines(ran.stdout)).toEqual(['PROBLEM @djodjonx/neosyringe-ui ./serialize node10 NoResolution']);
  }, TEST_TIMEOUT);
});
