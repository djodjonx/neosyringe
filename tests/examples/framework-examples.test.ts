import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { declaredEntries, extractTarball } from '../../scripts/ci/lib/tarball-proof.mjs';
import { placeArchives } from '../ci/helpers/archives';
import { planExample } from '../ci/helpers/framework-examples';

// Builds examples/nestjs and examples/nuxt in a scratch folder outside the repository, installed from the registry with
// every @djodjonx/* package forced to the archive packed from this checkout (the packages must be built: `pnpm build`).
// It needs the network and takes minutes: it runs as `pnpm test:examples`, never in `test`, `test:ci` or `test:e2e`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINUTES = 10 * 60 * 1000;
/** What a build of an example leaves, and what an installed copy must not start from. */
const SKIPPED = new Set(['node_modules', 'dist', '.output', '.nuxt', '.nitro', 'package-lock.json']);
/** Written by the NeoSyringe transform only: absent from every source of both examples (DirectEmitter.ts emits it). */
const MARKER = 'NeoServiceNotFoundError';

interface Packed {
  /** name -> archive path. */
  archives: Record<string, string>;
}

interface Installed {
  dir: string;
  status: number | null;
  output: string;
  plan: ReturnType<typeof planExample>;
}

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-framework-examples-')));
let packed: Packed | undefined;
const installs = new Map<string, Installed>();

function run(command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', env, maxBuffer: 128 * 1024 * 1024 });
  return { status: ran.status, output: `${ran.error?.message ?? ''}\n${ran.stdout}\n${ran.stderr}` };
}

function readJson(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${file} is not an object`);
  return Object.fromEntries(Object.entries(parsed));
}

/** One archive per workspace package of the checkout, packed once for the whole file. */
function archivesOfCommit(): Record<string, string> {
  if (packed !== undefined) return packed.archives;
  const dir = path.join(scratch, 'archives');
  mkdirSync(dir, { recursive: true });
  const folders = readdirSync(path.join(root, 'packages')).filter((name) => {
    const file = path.join(root, 'packages', name, 'package.json');
    return existsSync(file) && readJson(file).private !== true;
  });
  placeArchives(dir, process.env.NEOSYRINGE_CANDIDATE, root, folders);
  const archives: Record<string, string> = {};
  for (const folder of folders) {
    const manifest = readJson(path.join(root, 'packages', folder, 'package.json'));
    const name = String(manifest.name);
    archives[name] = path.join(dir, `${name.replace('@', '').replace('/', '-')}-${String(manifest.version)}.tgz`);
  }
  packed = { archives };
  return archives;
}

/** Copies the example to the scratch folder, writes the plan as its package.json and runs `npm install`. Once per example. */
function install(example: 'nestjs' | 'nuxt'): Installed {
  const known = installs.get(example);
  if (known !== undefined) return known;
  const dir = path.join(scratch, example);
  cpSync(path.join(root, 'examples', example), dir, { recursive: true, filter: (source) => !SKIPPED.has(path.basename(source)) });
  const plan = planExample(readJson(path.join(dir, 'package.json')), archivesOfCommit());
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify(plan.packageJson, null, 2)}\n`);
  const ran = run('npm', ['install', '--no-audit', '--no-fund'], dir);
  const installed = { dir, status: ran.status, output: ran.output.slice(-4000), plan };
  installs.set(example, installed);
  return installed;
}

/** The `package-lock.json` entry of each @djodjonx/* package the example installed, with the archive of the commit it must come from. */
function installedDjodjonx(dir: string): { name: string; file: string; resolved: string }[] {
  const lock = readJson(path.join(dir, 'package-lock.json'));
  const entries = lock.packages;
  if (typeof entries !== 'object' || entries === null) throw new Error('package-lock.json has no packages');
  const found: { name: string; file: string; resolved: string }[] = [];
  for (const [name, file] of Object.entries(archivesOfCommit())) {
    const entry: unknown = Object.entries(entries).find(([key]) => key === `node_modules/${name}`)?.[1];
    // A package the example does not install has no entry: only what is installed is compared.
    if (entry === undefined) continue;
    found.push({ name, file, resolved: typeof entry === 'object' && entry !== null && 'resolved' in entry ? String(entry.resolved) : '' });
  }
  expect(found.length, 'the example installs no @djodjonx/* package').toBeGreaterThan(0);
  return found;
}

/** Installs the example and proves that every @djodjonx/* package comes from the archive of the commit: a version cannot (the pins equal the workspace versions), the lockfile can. */
function installedOk(example: 'nestjs' | 'nuxt'): Installed {
  const installed = install(example);
  expect(installed.status, `npm install of examples/${example}\n${installed.output}`).toBe(0);
  for (const { name, file, resolved } of installedDjodjonx(installed.dir)) {
    expect(resolved, `${name} must be resolved to the archive, not to the registry`).toMatch(/^file:/);
    expect(resolved.endsWith(path.basename(file)), `${name} resolved to ${resolved}`).toBe(true);
  }
  return installed;
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('framework examples on the packed packages of the commit', () => {
  it('nestjs passes its tests and npm run build (nest build) on the archives', { timeout: MINUTES }, () => {
    const { dir } = installedOk('nestjs');
    const tests = run('npm', ['test'], dir);
    expect(tests.status, `npm test\n${tests.output.slice(-3000)}`).toBe(0);
    const built = run('npm', ['run', 'build'], dir);
    expect(built.status, `npm run build\n${built.output.slice(-3000)}`).toBe(0);
    const container = readFileSync(path.join(dir, 'dist/di/container.js'), 'utf8');
    expect(container).toContain(MARKER);
  });

  it('nestjs build writes the buildinfo inside dist and builds twice', { timeout: MINUTES }, () => {
    const { dir } = installedOk('nestjs');
    const options = readJson(path.join(dir, 'tsconfig.json')).compilerOptions;
    if (typeof options !== 'object' || options === null || Array.isArray(options)) throw new Error('tsconfig.json has no compilerOptions');
    const declared = Object.fromEntries(Object.entries(options));
    expect(declared.incremental, 'tsconfig.json must set incremental').toBe(true);
    expect(typeof declared.tsBuildInfoFile, 'tsconfig.json must set tsBuildInfoFile').toBe('string');
    const buildinfo = path.resolve(dir, String(declared.tsBuildInfoFile));
    const dist = path.join(dir, 'dist');
    // nest-cli.json has deleteOutDir: a buildinfo outside dist survives it and a second build then emits nothing into the emptied dist.
    expect(path.relative(dist, buildinfo).startsWith('..'), `${buildinfo} must be inside ${dist}`).toBe(false);
    rmSync(dist, { recursive: true, force: true });
    const first = run('npm', ['run', 'build'], dir);
    expect(first.status, `npm run build (first)\n${first.output.slice(-3000)}`).toBe(0);
    expect(existsSync(buildinfo), `${buildinfo} is missing after the first build`).toBe(true);
    const second = run('npm', ['run', 'build'], dir);
    expect(second.status, `npm run build (second)\n${second.output.slice(-3000)}`).toBe(0);
    // A second build that returns 0 with an empty dist is no build: the files `npm start` runs must be there.
    expect(existsSync(path.join(dist, 'main.js')), 'dist/main.js is missing after the second build').toBe(true);
    expect(readFileSync(path.join(dist, 'di/container.js'), 'utf8')).toContain(MARKER);
    expect(existsSync(buildinfo), `${buildinfo} is missing after the second build`).toBe(true);
  });

  it('nuxt builds and its container chunk holds the generated container', { timeout: MINUTES }, () => {
    const { dir } = installedOk('nuxt');
    const built = run('npm', ['run', 'build'], dir);
    expect(built.status, `npm run build\n${built.output.slice(-3000)}`).toBe(0);
    // pages-*.mjs shows the source of the example as text; only the container chunk tells a call from a display.
    const chunks = path.join(dir, '.output/server/chunks/build');
    const containers = readdirSync(chunks).filter((name) => /^container-.*\.mjs$/.test(name));
    expect(containers, `no container-*.mjs in ${chunks}`).toHaveLength(1);
    const text = readFileSync(path.join(chunks, containers[0]!), 'utf8');
    expect(text).toContain(MARKER);
    expect(text).not.toMatch(/(?<!function\s)\bdefineBuilderConfig\(/);
  });

  it.each(['nestjs', 'nuxt'] as const)('installed djodjonx files equal the archives, not npm (%s)', { timeout: MINUTES }, (example) => {
    const { dir } = installedOk(example);
    const extractedRoot = path.join(scratch, `extracted-${example}`);
    for (const { name, file } of installedDjodjonx(dir)) {
      const unpacked = extractTarball(file, path.join(extractedRoot, name.replace('/', '__')));
      const manifest = readJson(path.join(unpacked, 'package.json'));
      const entryFiles = [...new Set(declaredEntries(manifest).map((relative) => path.normalize(relative)))];
      expect(entryFiles.length, `${name} declares no entry`).toBeGreaterThan(0);
      for (const relative of entryFiles) {
        const installed = path.join(dir, 'node_modules', name, relative);
        expect(existsSync(installed), `${installed} is missing`).toBe(true);
        expect(readFileSync(installed).equals(readFileSync(path.join(unpacked, relative))), `${name}/${relative} differs from the archive`).toBe(true);
      }
    }
  });
});
