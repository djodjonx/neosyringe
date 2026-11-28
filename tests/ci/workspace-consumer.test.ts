import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { placeArchives } from './helpers/archives';
import { boolField, isRecord, listField, parseJson, recordOf, stringField, stringsOf } from './helpers/json';

// B5 (topic 08, REVUE-FINALE workspace-consumer): a mini-monorepo outside the repository, built from the packed archives
// of the product. Producer @acme/tokens publishes a tokens manifest, @acme/barrel re-exports it and exports a class,
// @acme/app consumes both. The installed copies of @djodjonx/neosyringe-core, -cli and -plugin do the work, in child
// processes started inside the workspace. No clock is read. The installer is pnpm in offline mode; npm workspaces
// are the fallback, and the one used is logged.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixtures = path.join(root, 'tests/ci/fixtures/workspace-consumer');
const PUBLIC = ['neosyringe', 'core', 'ui', 'cli', 'unplugin'];
const REMEDY = 'publish the token through a tokens manifest: neosyringe-check --tokens-manifest <file> --contract-version <v>, and reference it in package.json neosyringe.tokensManifest';

let ws = '';
let installer = 'pnpm';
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

function install(): void {
  const prefixes: Record<string, string> = {
    neosyringe: 'djodjonx-neosyringe-0',
    core: 'djodjonx-neosyringe-core-',
    ui: 'djodjonx-neosyringe-ui-',
    cli: 'djodjonx-neosyringe-cli-',
    unplugin: 'djodjonx-neosyringe-plugin-',
  };
  const files = readdirSync(path.join(ws, 'archives'));
  const archives = Object.fromEntries(PUBLIC.map((name) => [name, files.find((file) => file.startsWith(prefixes[name] ?? '\0')) ?? '']));
  const spec = (name: string) => `file:${path.join(ws, 'archives', archives[name] ?? '')}`;
  const dev = {
    '@djodjonx/neosyringe': spec('neosyringe'),
    '@djodjonx/neosyringe-core': spec('core'),
    '@djodjonx/neosyringe-ui': spec('ui'),
    '@djodjonx/neosyringe-cli': spec('cli'),
    '@djodjonx/neosyringe-plugin': spec('unplugin'),
    typescript: `link:${path.join(root, 'node_modules/typescript')}`,
  };
  const overrides = { '@djodjonx/neosyringe-core': spec('core'), '@djodjonx/neosyringe-ui': spec('ui') };
  const pnpm = installer === 'pnpm';
  json(path.join(ws, 'package.json'), {
    name: 'ws-root',
    private: true,
    devDependencies: dev,
    ...(pnpm ? { pnpm: { overrides } } : { overrides, workspaces: ['packages/*'] }),
  });
  if (pnpm) write(path.join(ws, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n");
  const ran = pnpm
    ? spawnSync('pnpm', ['install', '--offline', '--ignore-scripts'], { cwd: ws, encoding: 'utf8' })
    : spawnSync('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: ws, encoding: 'utf8' });
  if (ran.status !== 0) throw new Error(`${installer} install failed\n${ran.stdout}\n${ran.stderr}`);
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

beforeAll(() => {
  // The real path: TypeScript resolves a linked package to its real path, and a root spelled through a symlink (macOS /var) would not match it.
  ws = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-workspace-consumer-')));
  // The archives of the product, packed once from the build on disk.
  mkdirSync(path.join(ws, 'archives'));
  const source = placeArchives(path.join(ws, 'archives'), process.env.NEOSYRINGE_CANDIDATE, root, PUBLIC);
  console.info(`workspace-consumer: archives ${source === 'candidate' ? `of the candidate ${process.env.NEOSYRINGE_CANDIDATE}` : 'packed from the build on disk'}`);
  json(path.join(ws, 'packages/tokens/package.json'), { name: '@acme/tokens', version: '1.0.0' });
  try {
    install();
  } catch (error) {
    console.info(`workspace-consumer: pnpm offline failed, npm workspaces used\n${error instanceof Error ? error.message.slice(0, 400) : String(error)}`);
    installer = 'npm';
    rmSync(path.join(ws, 'node_modules'), { recursive: true, force: true });
    install();
  }
  console.info(`workspace-consumer: installer ${installer}`);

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
  run(process.execPath, [path.join(ws, 'node_modules/@djodjonx/neosyringe-cli/dist/index.mjs'), '--tokens-manifest', 'dist/tokens-manifest.json', '--contract-version', 'tokens-v1'], tokens);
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
  install();
  for (const name of ['probe.mjs', 'session.mjs']) cpSync(path.join(fixtures, name), path.join(ws, name));
}, 240_000);

function pnpmOrStar(): string {
  return installer === 'pnpm' ? 'workspace:*' : '*';
}

afterAll(() => {
  if (ws !== '') rmSync(ws, { recursive: true, force: true });
});

describe('B5 workspace consumer', () => {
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
  });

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
  });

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
  });

  it('the pnpm link of a producer is read as local source: its key is the local one, not the manifest key (known limit, no diagnostic)', () => {
    const linked = path.join(ws, 'packages/linked-app');
    const viaLink = probe(linked, path.join(linked, 'src/identity.ts'), 'probe');
    expect(viaLink.code).toBeUndefined();
    expect(viaLink.key).toMatch(/^User_[0-9a-f]{8}$/);
    expect(viaLink.key).not.toBe(manifestKey);
    // The same file reached by a relative declaration path has that same local key: the key is a function of the file and the root.
    write(path.join(linked, 'src/relative.ts'), "import type { User } from '../../tokens/dist/types';\nexport const probe: User = null!;\n");
    expect(probe(linked, path.join(linked, 'src/relative.ts'), 'probe')).toEqual(viaLink);
  });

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
    expect(result.after).toBe("error: [neosyringe-plugin] Missing injection: 'Extra' required by 'Dep' is not registered.");
    expect(result.changed).toBe(true);
    expect(result.sameAsClean).toBe(true);
    expect(readFileSync(barrelDep, 'utf8')).toContain('class Extra');
  });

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
    expect(result.warnings[0]).toMatch(/references/i);
    expect(result.analysed).toBe(true);
    expect(existsSync(path.join(ws, 'node_modules/@djodjonx/neosyringe-plugin/package.json'))).toBe(true);
  });
});
