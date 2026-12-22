import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { boolField, isRecord, listField, parseJson, recordOf, stringField, stringsOf } from './helpers/json';
import { attemptsFor, forcedInstaller, installWorkspace, label, logFailures, type Attempt, type Installed, type Installer, type WorkspaceInput } from './helpers/workspace-install';

// B5 (topic 08, REVUE-FINALE workspace-consumer): a mini-monorepo outside the repository, built from the packed archives of the product. Producer
// @acme/tokens publishes a tokens manifest, @acme/barrel re-exports it and exports a class, @acme/app consumes both. The installed copies of
// @djodjonx/neosyringe-core, -cli and -plugin do the work, in child processes started inside the workspace. No clock is read. The installer is pnpm
// offline, then pnpm with the network, then npm offline, then npm with the network (tests/ci/helpers/workspace-install.ts); the one that worked is
// logged, and NEOSYRINGE_WORKSPACE_INSTALLER=pnpm|npm runs one of them alone.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixtures = path.join(root, 'tests/ci/fixtures/workspace-consumer');
const PUBLIC = ['neosyringe', 'core', 'ui', 'cli', 'unplugin'];
const REMEDY = 'publish the token through a tokens manifest: neosyringe-check --tokens-manifest <file> --contract-version <v>, and reference it in package.json neosyringe.tokensManifest';

// Each test starts child processes (tsc probes, the real installers) and vitest.config.ts:4-13 sets no testTimeout: the
// default would cut a test on a slow runner, so every test says its own limit, as the beforeAll below does.
const TEST_TIMEOUT = 60_000;

let ws = '';
let installer: Installer = 'pnpm';
let installed: Attempt = { installer: 'pnpm', offline: true };
let firstInstall: Installed | undefined;
let manifestKey = '';

interface Probe {
  key?: string;
  code?: string;
  message?: string;
}

function run(command: string, args: readonly string[], cwd: string): string {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ran.status !== 0) throw new Error(`${command} ${args.join(' ')} failed in ${cwd}\n${ran.stdout}\n${ran.stderr}`);
  return ran.stdout;
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function template(from: string, to: string): void {
  write(to, readFileSync(path.join(fixtures, from), 'utf8'));
}

function json(file: string, value: unknown): void {
  write(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** The archive of a copy of the built producer, with `edit` applied to its manifest and package.json. */
function variant(version: string, edit: (pkg: Record<string, unknown>, manifest: Record<string, unknown>) => void): string {
  const folder = path.join(ws, 'variants', version, 'package');
  cpSync(path.join(ws, 'packages/tokens/dist'), path.join(folder, 'dist'), { recursive: true });
  const pkg = recordOf(readFileSync(path.join(ws, 'packages/tokens/package.json'), 'utf8'), 'the producer package.json');
  const manifest = recordOf(readFileSync(path.join(folder, 'dist/tokens-manifest.json'), 'utf8'), 'the variant manifest');
  pkg.version = version;
  edit(pkg, manifest);
  json(path.join(folder, 'package.json'), pkg);
  json(path.join(folder, 'dist/tokens-manifest.json'), manifest);
  const tarball = path.join(ws, 'tarballs', `acme-tokens-${version}.tgz`);
  mkdirSync(path.dirname(tarball), { recursive: true });
  run('tar', ['-czf', tarball, '-C', path.dirname(folder), 'package'], ws);
  return tarball;
}

/** The workspace root: the archives of the product, and the TypeScript of this repository linked, whichever installer runs. */
function workspaceInput(): WorkspaceInput {
  const prefixes: Record<string, string> = {
    neosyringe: 'djodjonx-neosyringe-0',
    core: 'djodjonx-neosyringe-core-',
    ui: 'djodjonx-neosyringe-ui-',
    cli: 'djodjonx-neosyringe-cli-',
    unplugin: 'djodjonx-neosyringe-plugin-',
  };
  const files = readdirSync(path.join(ws, 'archives'));
  const archives = Object.fromEntries(PUBLIC.map((name) => [name, files.find((file) => file.startsWith(prefixes[name] ?? '\0')) ?? '']));
  const archive = (name: string) => path.join(ws, 'archives', archives[name] ?? '');
  return {
    dir: ws,
    archives: {
      '@djodjonx/neosyringe': archive('neosyringe'),
      '@djodjonx/neosyringe-core': archive('core'),
      '@djodjonx/neosyringe-ui': archive('ui'),
      '@djodjonx/neosyringe-cli': archive('cli'),
      '@djodjonx/neosyringe-plugin': archive('unplugin'),
    },
    overridden: ['@djodjonx/neosyringe', '@djodjonx/neosyringe-core', '@djodjonx/neosyringe-ui'],
    linked: { typescript: path.join(root, 'node_modules/typescript') },
    workspaces: ['packages/*'],
  };
}

/** What the installed core says of each name, from one resolver: `name` is a variable, `name:Token` a token initializer. */
function probeAll(project: string, file: string, names: readonly string[]): Probe[] {
  const out = run(process.execPath, ['probe.mjs', project, file, names.join(',')], ws);
  const rows = parseJson(out.trim().split('\n').pop() ?? '[]');
  if (!Array.isArray(rows)) throw new Error(`the probe did not print a list\n${out}`);
  return rows.map((row) => {
    if (!isRecord(row)) throw new Error(`a probe row is not an object\n${out}`);
    return {
      ...(typeof row.key === 'string' ? { key: row.key } : {}),
      ...(typeof row.code === 'string' ? { code: row.code } : {}),
      ...(typeof row.message === 'string' ? { message: row.message } : {}),
    };
  });
}

function probe(project: string, file: string, name: string): Probe {
  const [only] = probeAll(project, file, [name]);
  if (only === undefined) throw new Error(`no probe result for ${name}`);
  return only;
}

const app = () => path.join(ws, 'packages/app');

/** The real path of the plugin that Node resolves from `folder`. */
function pluginFrom(folder: string): string {
  return realpathSync(createRequire(path.join(realpathSync(folder), 'package.json')).resolve('@djodjonx/neosyringe-plugin'));
}

/** A registry request for a workspace package that failed, as pnpm or npm prints it. */
const UNRESOLVED_WORKSPACE_PACKAGE = /(Failed to resolve|No matching version found for) @djodjonx\/|registry\.npmjs\.org\/@djodjonx/i;

beforeAll(() => {
  // The real path: TypeScript resolves a linked package to its real path, and a root spelled through a symlink (macOS /var) would not match it.
  ws = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-workspace-consumer-')));
  // The archives of the product, packed once from the build on disk.
  mkdirSync(path.join(ws, 'archives'));
  const source = placeArchives(path.join(ws, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  console.info(`workspace-consumer: archives ${source === 'candidate' ? `of the candidate ${process.env.NEOSYRINGE_CANDIDATE}` : 'packed from the build on disk'}`);
  json(path.join(ws, 'packages/tokens/package.json'), { name: '@acme/tokens', version: '1.0.0' });
  const first = installWorkspace(workspaceInput(), attemptsFor(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER)));
  firstInstall = first;
  installed = first.attempt;
  installer = first.attempt.installer;
  if (first.failed.length > 0) console.info(`workspace-consumer: ${first.failed.length} install attempt(s) failed before the one that ran\n${logFailures(first.failed)}`);
  console.info(`workspace-consumer: installer ${label(installed)}`);

  // Producer: sources from the templates, declarations by tsc, a tokens manifest by the packed CLI.
  const tokens = path.join(ws, 'packages/tokens');
  for (const name of ['types', 'tokens', 'probe']) template(`producer/${name}.ts.template`, path.join(tokens, `src/${name}.ts`));
  json(path.join(tokens, 'package.json'), {
    name: '@acme/tokens',
    version: '1.0.0',
    type: 'module',
    types: './dist/tokens.d.ts',
    exports: { '.': { types: './dist/tokens.d.ts' }, './types': { types: './dist/types.d.ts' } },
    peerDependencies: { '@djodjonx/neosyringe': '*' },
    neosyringe: { tokensManifest: './dist/tokens-manifest.json' },
    files: ['dist'],
  });
  json(path.join(tokens, 'tsconfig.json'), {
    compilerOptions: {
      target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, declaration: true,
      emitDeclarationOnly: true, rootDir: 'src', outDir: 'dist', skipLibCheck: true,
    },
    include: ['src'],
  });
  run(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], tokens);
  run(process.execPath, [path.join(ws, 'node_modules/@djodjonx/neosyringe-cli/dist/index.mjs'), '--allow-empty', '--tokens-manifest', 'dist/tokens-manifest.json', '--contract-version', 'tokens-v1'], tokens);
  const manifest = recordOf(readFileSync(path.join(tokens, 'dist/tokens-manifest.json'), 'utf8'), 'the tokens manifest');
  const listed = listField(manifest, 'tokens', (entry) => (isRecord(entry) ? { exportName: stringField(entry, 'exportName'), runtimeKey: stringField(entry, 'runtimeKey') } : undefined));
  manifestKey = listed.find((token) => token.exportName === 'UserToken')?.runtimeKey ?? '';

  // Archives of the producer: the published one, a compatible patch, an incompatible contract, an unknown schemaVersion.
  const published = variant('1.0.0', () => {});
  const patch = variant('1.0.1', () => {});
  const next = variant('2.0.0', (_pkg, m) => { m.contractVersion = 'tokens-v2'; });
  const schema = variant('1.0.2', (_pkg, m) => { m.schemaVersion = 2; });
  const dep = (tarball: string) => `file:${path.relative(path.join(ws, 'packages/app'), tarball)}`;

  // Consumers: a barrel and an app that read the archives, and a second app that reads the producer through the pnpm link.
  template('barrel/index.ts.template', path.join(ws, 'packages/barrel/src/index.ts'));
  template('barrel/dep.ts.template', path.join(ws, 'packages/barrel/src/dep.ts'));
  json(path.join(ws, 'packages/barrel/package.json'), {
    name: '@acme/barrel',
    version: '1.0.0',
    type: 'module',
    types: './src/index.ts',
    exports: { '.': { types: './src/index.ts' } },
    dependencies: { '@acme/tokens': `file:${path.relative(path.join(ws, 'packages/barrel'), published)}` },
  });
  const consumerConfig = {
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, skipLibCheck: true, types: [] },
    include: ['src'],
  };
  json(path.join(app(), 'tsconfig.json'), consumerConfig);
  json(path.join(app(), 'package.json'), {
    name: '@acme/app',
    version: '1.0.0',
    type: 'module',
    dependencies: {
      '@acme/tokens': dep(published),
      'tokens-b': dep(patch),
      'tokens-c': dep(next),
      'tokens-bad': dep(schema),
      '@acme/barrel': pnpmOrStar(),
    },
  });
  write(path.join(app(), 'src/identity.ts'), [
    "import type { User } from '@acme/tokens/types';",
    "import { UserToken } from '@acme/tokens';",
    "import type { User as ViaBarrel } from '@acme/barrel';",
    'export const probe: User = null!;',
    'export const barrelProbe: ViaBarrel = null!;',
    'export const tokenProbe = UserToken;',
    '',
  ].join('\n'));
  write(path.join(app(), 'src/contracts.ts'), [
    "import type { Other, User as A } from '@acme/tokens/types';",
    "import type { User as B } from 'tokens-b/types';",
    "import type { User as C } from 'tokens-c/types';",
    "import type { User as Bad } from 'tokens-bad/types';",
    'export const aProbe: A = null!;',
    'export const bProbe: B = null!;',
    'export const cProbe: C = null!;',
    'export const badProbe: Bad = null!;',
    'export const otherProbe: Other = null!;',
    '',
  ].join('\n'));
  template('app/container.ts.template', path.join(app(), 'src/container.ts'));
  const linked = path.join(ws, 'packages/linked-app');
  json(path.join(linked, 'package.json'), { name: '@acme/linked-app', version: '1.0.0', type: 'module', dependencies: { '@acme/tokens': pnpmOrStar() } });
  json(path.join(linked, 'tsconfig.json'), consumerConfig);
  write(path.join(linked, 'src/identity.ts'), "import type { User } from '@acme/tokens/types';\nexport const probe: User = null!;\n");
  // The same consumer with the remedy of the workspace-link diagnostic: the compiler keeps the link where it is.
  const kept = path.join(ws, 'packages/linked-keep');
  json(path.join(kept, 'package.json'), { name: '@acme/linked-keep', version: '1.0.0', type: 'module', dependencies: { '@acme/tokens': pnpmOrStar() } });
  json(path.join(kept, 'tsconfig.json'), { ...consumerConfig, compilerOptions: { ...consumerConfig.compilerOptions, preserveSymlinks: true } });
  write(path.join(kept, 'src/identity.ts'), "import type { User } from '@acme/tokens/types';\nexport const probe: User = null!;\n");
  // The packages are written: install again with the attempt that worked, no other.
  installWorkspace(workspaceInput(), [installed]);
  for (const name of ['probe.mjs', 'session.mjs']) cpSync(path.join(fixtures, name), path.join(ws, name));
}, 240_000);

function pnpmOrStar(): string {
  return installer === 'pnpm' ? 'workspace:*' : '*';
}

afterAll(() => {
  if (ws !== '') rmSync(ws, { recursive: true, force: true });
});

describe('B5 workspace consumer', () => {
  it('the CLI of the consumer runs the packed plugin, and no install attempt fails on a workspace package', () => {
    expect(pluginFrom(path.join(ws, 'node_modules/@djodjonx/neosyringe-cli'))).toBe(pluginFrom(ws));
    expect(installed.installer).toBe(forcedInstaller(process.env.NEOSYRINGE_WORKSPACE_INSTALLER) ?? 'pnpm');
    // An offline attempt may fail on a third-party package that this machine has no registry metadata for.
    const bad = (firstInstall?.failed ?? []).filter((failure) => !failure.attempt.offline || UNRESOLVED_WORKSPACE_PACKAGE.test(`${failure.stderr}\n${failure.stdout}`));
    expect(logFailures(bad)).toBe('');
  }, TEST_TIMEOUT);

  it('same token identity through the archive install, the declaration path, the producer source and the re-export', () => {
    const producer = path.join(ws, 'packages/tokens');
    const source = probe(producer, path.join(producer, 'src/probe.ts'), 'probe');
    const installed = probe(app(), path.join(app(), 'src/identity.ts'), 'probe');
    const declared = probe(app(), path.join(app(), 'src/identity.ts'), 'tokenProbe:UserToken');
    const reexported = probe(app(), path.join(app(), 'src/identity.ts'), 'barrelProbe');
    expect(manifestKey).toMatch(/^User_[0-9a-f]{8}$/);
    expect(source).toEqual({ key: manifestKey });
    expect(installed).toEqual({ key: manifestKey });
    expect(declared).toEqual({ key: manifestKey });
    expect(reexported).toEqual({ key: manifestKey });
  }, TEST_TIMEOUT);

  it('compatible contract versions share a key, an incompatible one gives NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version', () => {
    const file = path.join(app(), 'src/contracts.ts');
    const [a, b, c] = probeAll(app(), file, ['aProbe', 'bProbe', 'cProbe']);
    expect(a).toEqual({ key: manifestKey });
    expect(b).toEqual({ key: manifestKey });
    const incompatible = c ?? {};
    expect(incompatible.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(incompatible.message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: contract-version');
    expect(incompatible.message).toContain('@acme/tokens');
    expect(incompatible.message).toContain(REMEDY);
  }, TEST_TIMEOUT);

  it('an unlisted token and an unknown schemaVersion give the explicit boundary reason', () => {
    const file = path.join(app(), 'src/contracts.ts');
    const [unlisted = {}, schema = {}] = probeAll(app(), file, ['otherProbe', 'badProbe']);
    expect(unlisted.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(unlisted.message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: token-not-listed');
    expect(unlisted.message).toContain('Other');
    expect(unlisted.message).toContain(REMEDY);
    expect(schema.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(schema.message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: schema-version');
    expect(schema.message).not.toMatch(/User_[0-9a-f]{8}/);
  }, TEST_TIMEOUT);

  it('the pnpm link of a producer without preserveSymlinks gives the workspace-link diagnostic, with it the manifest key', () => {
    const linked = path.join(ws, 'packages/linked-app');
    const viaLink = probe(linked, path.join(linked, 'src/identity.ts'), 'probe');
    // TypeScript follows the link to packages/tokens/dist, outside node_modules: the producer is read as source of the consumer.
    expect(viaLink.key).toBeUndefined();
    expect(viaLink.code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
    expect(viaLink.message).toContain('NEO_TOKEN_BOUNDARY_UNSUPPORTED: workspace-link @acme/tokens');
    expect(viaLink.message).toContain('"preserveSymlinks": true');
    // The remedy the message names, applied: the link keeps its node_modules path and the manifest key comes back.
    const kept = path.join(ws, 'packages/linked-keep');
    expect(probe(kept, path.join(kept, 'src/identity.ts'), 'probe')).toEqual({ key: manifestKey });
    // The same file reached by a relative declaration path is the same producer read as source: the same diagnostic.
    write(path.join(linked, 'src/relative.ts'), "import type { User } from '../../tokens/dist/types';\nexport const probe: User = null!;\n");
    expect(probe(linked, path.join(linked, 'src/relative.ts'), 'probe').code).toBe('NEO_TOKEN_BOUNDARY_UNSUPPORTED');
  }, TEST_TIMEOUT);

  it('editing a linked workspace source invalidates the consumer in one warmed session, through the freshness probe (no watcher event)', () => {
    // session.mjs warms one plugin instance, rewrites the file on disk, sends no watcher event and no second buildStart, and
    // transforms again with the same instance. The only path left is ProjectSession.revalidate (packages/unplugin/src/projectSession.ts:245),
    // which compileWith calls before every snapshot (packages/unplugin/src/session.ts:907).
    const barrelDep = path.join(ws, 'packages/barrel/src/dep.ts');
    template('barrel/dep.v2.ts.template', path.join(ws, 'next-dep.ts'));
    const printed = run(process.execPath, ['session.mjs', 'invalidate', app(), path.join(app(), 'src/container.ts'), barrelDep, path.join(ws, 'next-dep.ts')], ws);
    const row = recordOf(printed.trim().split('\n').pop() ?? '{}', 'the invalidate row');
    const result = { changed: boolField(row, 'changed'), sameAsClean: boolField(row, 'sameAsClean'), before: stringField(row, 'before'), after: stringField(row, 'after') };
    expect(result.before).not.toMatch(/^error:/);
    expect(result.before).toContain('NeoContainer_');
    // The new text of Dep needs an `Extra` that the container does not register: the session reports exactly that.
    expect(result.after).toBe([
      'error: src/container.ts:4:63 error NEO_MISSING_PROVIDER',
      "Missing injection: 'Extra' required by 'Dep' is not registered in this builder nor its parents/extends",
      'Dependency chain: Dep -> Extra',
      "Fix: Register 'Extra' in the same container as 'Dep', in a parent container (useContainer) or in an extended partial.",
    ].join('\n'));
    expect(result.changed).toBe(true);
    expect(result.sameAsClean).toBe(true);
    expect(readFileSync(barrelDep, 'utf8')).toContain('class Extra');
  }, TEST_TIMEOUT);

  it('a root tsconfig with references yields the references warning once and still analyses the root', () => {
    const referencing = path.join(ws, 'packages/referencing');
    json(path.join(referencing, 'tsconfig.json'), {
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true, skipLibCheck: true, types: [], composite: true },
      include: ['src'],
      references: [{ path: '../tokens' }],
    });
    write(path.join(referencing, 'src/container.ts'), "import { defineBuilderConfig } from '@djodjonx/neosyringe';\nclass Own {}\nexport const container = defineBuilderConfig({ injections: [{ token: Own }] });\n");
    const printed = run(process.execPath, ['session.mjs', 'references', referencing, path.join(referencing, 'src/container.ts')], ws);
    const row = recordOf(printed.trim().split('\n').pop() ?? '{}', 'the references row');
    const result = { warnings: stringsOf(row.warnings), analysed: boolField(row, 'analysed') };
    expect(result.warnings.length).toBe(1);
    expect(result.warnings[0]).toContain('NEO_PROJECT_REFERENCES_UNSUPPORTED');
    expect(result.warnings[0]).toMatch(/references/i);
    expect(result.analysed).toBe(true);
    expect(existsSync(path.join(ws, 'node_modules/@djodjonx/neosyringe-plugin/package.json'))).toBe(true);
  }, TEST_TIMEOUT);
});

// The installers themselves, on a workspace of tiny archives and one directory, with no build. Each test runs the real pnpm or
// npm in its own folder. Under CI=true pnpm freezes its lockfile, so the CI cases set it. Only the unpublished-version cases
// need the registry: their first half expects it to answer that it has no such version.
describe('B5 workspace installers', () => {
  const scratch: string[] = [];

  afterEach(() => {
    for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A workspace root with the archives `mini-a` and `mini-b` (each a package.json only) and the directory `stand` to link. */
  function mini(): { input: WorkspaceInput; stand: string; archive: (name: string, extra?: Record<string, unknown>) => string } {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-workspace-installers-')));
    scratch.push(dir);
    const archive = (name: string, extra: Record<string, unknown> = {}): string => {
      const folder = path.join(dir, 'build', name, 'package');
      json(path.join(folder, 'package.json'), { name, version: '1.0.0', ...extra });
      const file = path.join(dir, 'archives', `${name}.tgz`);
      mkdirSync(path.dirname(file), { recursive: true });
      run('tar', ['-czf', file, '-C', path.dirname(folder), 'package'], dir);
      return file;
    };
    const stand = path.join(dir, 'stand');
    json(path.join(stand, 'package.json'), { name: 'stand', version: '1.0.0' });
    const root = path.join(dir, 'ws');
    mkdirSync(root);
    return { input: { dir: root, archives: { 'mini-a': archive('mini-a') }, overridden: [], linked: { stand }, workspaces: ['packages/*'] }, stand, archive };
  }

  /** The environment of a machine where `pnpm` starts and fails, whatever it is asked. */
  function brokenPnpm(): NodeJS.ProcessEnv {
    const bin = mkdtempSync(path.join(tmpdir(), 'neosyringe-broken-pnpm-'));
    scratch.push(bin);
    writeFileSync(path.join(bin, 'pnpm'), '#!/bin/sh\necho "broken pnpm: not usable here" >&2\nexit 1\n', { mode: 0o755 });
    return { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  }

  it('npm installs an archive and links a directory with a file: specifier', () => {
    const { input, stand } = mini();
    const done = installWorkspace(input, attemptsFor('npm'));
    expect(done.attempt).toEqual({ installer: 'npm', offline: true });
    expect(realpathSync(path.join(input.dir, 'node_modules/stand'))).toBe(stand);
    expect(existsSync(path.join(input.dir, 'node_modules/mini-a/package.json'))).toBe(true);
  }, TEST_TIMEOUT);

  it('pnpm installs an archive and links a directory with a link: specifier', () => {
    const { input, stand } = mini();
    const done = installWorkspace(input, attemptsFor('pnpm'));
    expect(done.attempt).toEqual({ installer: 'pnpm', offline: true });
    // A `file:` directory would be a copy in the pnpm store: only `link:` resolves to the directory itself.
    expect(realpathSync(path.join(input.dir, 'node_modules/stand'))).toBe(stand);
    expect(existsSync(path.join(input.dir, 'node_modules/mini-a/package.json'))).toBe(true);
  }, TEST_TIMEOUT);

  /**
   * `mini-a` depends on a version of core that no registry has, and the archive of core holds another one: only a pin
   * on the archive installs it. With two equal versions npm would hoist the archive of the root and need no pin.
   */
  function expectArchiveDependency(installer: Installer): void {
    const { input, archive } = mini();
    const core = '@djodjonx/neosyringe-core';
    const dependent = archive('mini-a', { dependencies: { [core]: '999.0.1' } });
    const dependency = archive(core, { version: '999.0.0' });
    expect(() => installWorkspace({ ...input, archives: { 'mini-a': dependent } }, attemptsFor(installer))).toThrow(/No matching version/i);
    expect(() => installWorkspace({ ...input, archives: { 'mini-a': dependent, [core]: dependency } }, attemptsFor(installer))).not.toThrow();
    const fromDependent = createRequire(path.join(realpathSync(path.join(input.dir, 'node_modules/mini-a')), 'package.json'));
    expect(recordOf(readFileSync(fromDependent.resolve(`${core}/package.json`), 'utf8'), 'the dependency of mini-a').version).toBe('999.0.0');
  }

  it('pnpm installs an archive dependency at an unpublished version from the archive of the run', () => {
    expectArchiveDependency('pnpm');
  }, TEST_TIMEOUT);

  it('npm installs an archive dependency at an unpublished version from the archive of the run', () => {
    expectArchiveDependency('npm');
  }, TEST_TIMEOUT);

  it('under CI=true pnpm installs a second time with a package added (the lockfile is not frozen)', () => {
    const { input, archive } = mini();
    const env = { ...process.env, CI: 'true' };
    // One attempt, offline: a second attempt (pnpm with the network) would wipe the root and could hide a refusal of the first.
    const offline: Attempt[] = [{ installer: 'pnpm', offline: true }];
    installWorkspace(input, offline, env);
    const second = installWorkspace({ ...input, archives: { ...input.archives, 'mini-b': archive('mini-b') } }, offline, env);
    expect(second.failed).toEqual([]);
    expect(second.attempt).toEqual({ installer: 'pnpm', offline: true });
    expect(existsSync(path.join(input.dir, 'node_modules/mini-b/package.json'))).toBe(true);
  }, TEST_TIMEOUT);

  it('when pnpm fails with and without the network, npm is the installer that ran', () => {
    const { input, stand } = mini();
    const done = installWorkspace(input, attemptsFor(undefined), brokenPnpm());
    expect(done.attempt).toEqual({ installer: 'npm', offline: true });
    expect(done.failed.map((failure) => label(failure.attempt))).toEqual(['pnpm install --offline', 'pnpm install']);
    expect(realpathSync(path.join(input.dir, 'node_modules/stand'))).toBe(stand);
  }, TEST_TIMEOUT);

  /** The environment of a machine where `pnpm` prints a long log, then a reason that differs between the offline and the online attempt, and fails. */
  function noisyPnpm(): NodeJS.ProcessEnv {
    const bin = mkdtempSync(path.join(tmpdir(), 'neosyringe-noisy-pnpm-'));
    scratch.push(bin);
    const script = [
      '#!/bin/sh',
      'i=0',
      'while [ $i -lt 80 ]; do echo "progress: resolved package number $i of the workspace" >&2; i=$((i+1)); done',
      'case "$*" in',
      '  *--offline*) echo "REASON-OFFLINE: no cached metadata" >&2 ;;',
      '  *) echo "REASON-ONLINE: registry unreachable" >&2 ;;',
      'esac',
      'exit 1',
      '',
    ].join('\n');
    writeFileSync(path.join(bin, 'pnpm'), script, { mode: 0o755 });
    return { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  }

  it('the log of the failed attempts keeps the reason of each one, even after a long output', () => {
    const { input } = mini();
    const done = installWorkspace(input, attemptsFor(undefined), noisyPnpm());
    expect(done.failed.map((failure) => label(failure.attempt))).toEqual(['pnpm install --offline', 'pnpm install']);
    const logged = logFailures(done.failed);
    expect(logged).toContain('REASON-OFFLINE: no cached metadata');
    expect(logged).toContain('REASON-ONLINE: registry unreachable');
  }, TEST_TIMEOUT);

  it('a forced installer is the only one that runs', () => {
    const { input } = mini();
    const done = installWorkspace(input, attemptsFor(forcedInstaller('npm')), brokenPnpm());
    expect(done.failed).toEqual([]);
    expect(done.attempt.installer).toBe('npm');
  }, TEST_TIMEOUT);

  it('a value that is neither pnpm nor npm cannot force an installer', () => {
    expect(() => forcedInstaller('yarn')).toThrow('NEOSYRINGE_WORKSPACE_INSTALLER must be pnpm or npm, got yarn');
    expect(forcedInstaller('')).toBeUndefined();
  }, TEST_TIMEOUT);

  /** The message of the error thrown when an archive does not exist, so that every installer fails on it. */
  function missingArchiveMessage(): string {
    const { input } = mini();
    try {
      installWorkspace({ ...input, archives: { 'mini-a': path.join(input.dir, 'missing-archive.tgz') } }, attemptsFor(undefined));
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return '';
  }

  it('every installer is tried in the order pnpm offline, pnpm, npm offline, npm', () => {
    const message = missingArchiveMessage();
    const heads = [...message.matchAll(/^--- (.*) \(exit /gm)].map((found) => found[1]);
    expect(heads).toEqual(['pnpm install --offline', 'pnpm install', 'npm install --offline', 'npm install']);
  }, TEST_TIMEOUT);

  it('the error keeps the output of each failed attempt, the reason the installer printed', () => {
    const message = missingArchiveMessage();
    const sections = message.split('--- ').slice(1);
    expect(sections).toHaveLength(4);
    for (const section of sections) expect(section).toContain('missing-archive.tgz');
  }, TEST_TIMEOUT);
});
