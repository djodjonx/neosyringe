import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runDoctor, type DoctorCheck } from '../src/doctor';

/** `doctor` on a project that a `deno.json` configures and that has no `node_modules`: it reads `deno.lock` as text. */

const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
}

function project(files: Readonly<Record<string, string>>): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neo-doctor-deno-')));
  scratch.push(dir);
  write(dir, { 'src/main.ts': 'export const answer = 1;\n', ...files });
  return dir;
}

function installed(dir: string, name: string, version: string): void {
  write(dir, { [`node_modules/${name}/package.json`]: JSON.stringify({ name, version }) });
}

/** The two checks of the lock, by the id of each. */
function doctor(cwd: string, selected?: string): { typescript: DoctorCheck; packages: DoctorCheck } {
  const { checks } = runDoctor({ cwd, ...(selected === undefined ? {} : { project: selected }) });
  const check = (id: string): DoctorCheck => {
    const found = checks.find((item) => item.id === id);
    if (!found) throw new Error(`doctor ran no ${id} check`);
    return found;
  };
  return { typescript: check('typescript'), packages: check('neosyringe-packages') };
}

const statuses = (found: ReturnType<typeof doctor>): string[] => [found.typescript.status, found.packages.status];

const PLUGIN = '@djodjonx/neosyringe-plugin';

/** `examples/setup/deno/deno.json`. */
const IMPORTS = {
  '@djodjonx/neosyringe': 'npm:@djodjonx/neosyringe@^0.7.0',
  [PLUGIN]: `npm:${PLUGIN}@^0.10.0`,
  typescript: 'npm:typescript@~6.0.3',
  esbuild: 'npm:esbuild@0.28.2',
};
const DENO_JSON = JSON.stringify({ imports: IMPORTS });

/** The `deno.lock` that `deno install` of Deno 2.9.9 wrote for the example: `npm` is cut to four packages. */
const SPECIFIERS = {
  'npm:@djodjonx/neosyringe-plugin@0.10': '0.10.0_@djodjonx+neosyringe@0.7.0_typescript@6.0.3_esbuild@0.28.2',
  'npm:@djodjonx/neosyringe@0.7': '0.7.0',
  'npm:esbuild@0.28.2': '0.28.2',
  'npm:typescript@~6.0.3': '6.0.3',
};
const LOCK = JSON.stringify({
  version: '5',
  specifiers: SPECIFIERS,
  npm: {
    '@djodjonx/neosyringe-core@4.3.0_typescript@6.0.3': { dependencies: ['typescript'] },
    '@djodjonx/neosyringe-plugin@0.10.0_@djodjonx+neosyringe@0.7.0_typescript@6.0.3_esbuild@0.28.2': { dependencies: ['@djodjonx/neosyringe', '@djodjonx/neosyringe-core', 'typescript'], bin: true },
    '@djodjonx/neosyringe@0.7.0': {},
    'typescript@6.0.3': { bin: true },
  },
  workspace: { dependencies: Object.keys(SPECIFIERS) },
});

/** A lock that holds this version of typescript, asked for by the configuration of the example. */
const lockedTypescript = (version: string): string => LOCK.replace('"npm:typescript@~6.0.3":"6.0.3"', `"npm:typescript@~6.0.3":"${version}"`);

describe('doctor on a Deno project', () => {
  it('real lock', () => {
    const dir = project({ 'deno.json': DENO_JSON, 'deno.lock': LOCK });
    const before = readdirSync(dir, { recursive: true });

    const found = doctor(dir);

    expect(found.typescript).toMatchObject({ status: 'ok', message: expect.stringContaining('typescript 6.0.3 (deno.lock)') });
    expect(found.packages).toMatchObject({ status: 'ok', message: expect.stringContaining('@djodjonx/neosyringe@0.7.0') });
    expect(found.packages.message).toContain(`${PLUGIN}@0.10.0`);
    expect(found.packages.message).not.toContain('0.10.0_');
    expect(readdirSync(dir, { recursive: true }), 'doctor writes nothing').toEqual(before);
    expect(readFileSync(path.join(dir, 'deno.lock'), 'utf8')).toBe(LOCK);
  });

  it('deno.jsonc and lock field', () => {
    // Comments, trailing commas, and strings that look like a comment.
    const jsonc = (lock: unknown): string => `// the project
{
  "imports": {
    "@djodjonx/neosyringe": "npm:@djodjonx/neosyringe@^0.7.0", /* runtime */
    "typescript": "npm:typescript@~6.0.3",
    "@app/*": "./src/*",
    "remote": "https://example.com/mod.ts",
  },
  "lock": ${JSON.stringify(lock)},
}
`;
    for (const lock of ['locks/own.lock', { path: 'locks/own.lock' }]) {
      const dir = project({ 'deno.jsonc': jsonc(lock), 'locks/own.lock': LOCK });

      const found = doctor(dir);

      expect(statuses(found), JSON.stringify(lock)).toEqual(['ok', 'ok']);
      expect(found.typescript.message).toContain('(locks/own.lock)');
    }
    const mapped = project({ 'deno.json': JSON.stringify({ importMap: './maps/imports.json' }), 'maps/imports.json': JSON.stringify({ imports: IMPORTS }), 'deno.lock': LOCK });

    expect(statuses(doctor(mapped)), 'importMap').toEqual(['ok', 'ok']);
  });

  it('subfolder and --project', () => {
    const dir = project({ 'app/deno.json': DENO_JSON, 'app/deno.lock': LOCK, 'app/src/main.ts': 'export const answer = 1;\n' });

    expect(statuses(doctor(path.join(dir, 'app/src'))), 'from a subfolder').toEqual(['ok', 'ok']);
    expect(statuses(doctor(dir, 'app/deno.json')), '--project').toEqual(['ok', 'ok']);
  });

  it('CLI-filled lock', () => {
    // What `deno run -A npm:@djodjonx/neosyringe-cli doctor` writes in a project that asks for nothing.
    const peers = '_typescript@7.1.2';
    const lock = JSON.stringify({
      version: '5',
      specifiers: { 'npm:@djodjonx/neosyringe-cli@*': `0.7.0${peers}_@djodjonx+neosyringe@0.6.0` },
      npm: Object.fromEntries(['@djodjonx/neosyringe-cli@0.7.0', '@djodjonx/neosyringe-core@4.2.0', `${PLUGIN}@0.9.0`, '@djodjonx/neosyringe-ui@0.4.1', '@djodjonx/neosyringe@0.6.0', 'typescript@7.1.2'].map((id) => [id, {}])),
    });
    const dir = project({ 'deno.json': '{"imports":{}}', 'deno.lock': lock });

    const found = doctor(dir);

    expect(found.typescript).toMatchObject({ status: 'error', remedy: 'deno add -D "npm:typescript@~6.0.3"' });
    expect(found.packages).toMatchObject({ status: 'error', remedy: expect.stringContaining('deno add npm:@djodjonx/neosyringe') });
    expect(found.packages.remedy).toContain(`deno add -D npm:${PLUGIN}`);
  });

  it('unprovable is unknown', () => {
    const cases: Readonly<Record<string, Readonly<Record<string, string>>>> = {
      'no lock': { 'deno.json': DENO_JSON },
      'no lock, nothing asked': { 'deno.json': '{}' },
      'lock: false': { 'deno.json': JSON.stringify({ imports: IMPORTS, lock: false }), 'deno.lock': LOCK },
      'unreadable lock': { 'deno.json': DENO_JSON, 'deno.lock': '<<<<<<< HEAD' },
      'a lock of another version': { 'deno.json': DENO_JSON, 'deno.lock': '{"version":"3","packages":{}}' },
      'asked by imports, not locked': { 'deno.json': DENO_JSON, 'deno.lock': '{"version":"5"}' },
      'asked by importMap, not locked': { 'deno.json': '{"importMap":"imports.json"}', 'imports.json': JSON.stringify({ imports: IMPORTS }), 'deno.lock': '{"version":"5"}' },
      'asked by the workspace, not locked': { 'deno.json': '{}', 'deno.lock': JSON.stringify({ version: '5', workspace: { dependencies: Object.keys(SPECIFIERS) } }) },
      'an importMap that cannot be read': { 'deno.json': '{"importMap":"nope.json"}', 'deno.lock': '{"version":"5"}' },
    };

    for (const [name, files] of Object.entries(cases)) {
      expect(statuses(doctor(project(files))), name).toEqual(['unknown', 'unknown']);
    }
  });

  it('Deno range', () => {
    const at = (version: string): DoctorCheck => doctor(project({ 'deno.json': DENO_JSON, 'deno.lock': lockedTypescript(version) })).typescript;

    expect(at('5.9.3').status).toBe('ok');
    expect(at('5.9.2').status).toBe('error');
    expect(at('7.1.2')).toMatchObject({
      status: 'error',
      message: expect.stringContaining('typescript 7.1.2 (deno.lock) is outside the range ~5.9.3 || ~6.0.3'),
      remedy: 'deno add -D "npm:typescript@~6.0.3"',
    });
  });

  it('node_modules wins until removed', () => {
    const dir = project({ 'deno.json': DENO_JSON, 'deno.lock': LOCK });
    installed(dir, 'typescript', '5.9.3');
    installed(dir, PLUGIN, '9.9.9');

    const node = doctor(dir);

    expect(node.typescript.message).toContain('typescript 5.9.3 (node_modules/typescript)');
    expect(node.packages.message).toContain(`${PLUGIN}@9.9.9`);

    rmSync(path.join(dir, 'node_modules'), { recursive: true });
    const read = doctor(dir);

    expect(read.typescript.message).toContain('typescript 6.0.3 (deno.lock)');
    expect(read.packages.message).toContain(`${PLUGIN}@0.10.0`);

    // A member of a Deno workspace: `node_modules` and the lock are at the root, above its `deno.json`.
    const member = (name: string, version: string): ReturnType<typeof doctor> => {
      const root = project({ 'deno.json': '{"workspace":["./app"],"nodeModulesDir":"auto"}', 'deno.lock': LOCK, 'app/deno.json': DENO_JSON, 'app/src/main.ts': 'export const answer = 1;\n' });
      installed(root, name, version);
      return doctor(path.join(root, 'app'));
    };

    expect(member('typescript', '5.9.3').typescript.message, 'typescript at the root').toContain('typescript 5.9.3 (../node_modules/typescript)');
    expect(member(PLUGIN, '9.9.9').packages.message, 'a NeoSyringe package at the root').toContain(`${PLUGIN}@9.9.9`);
  });

  it('tsconfig.json wins until removed', () => {
    const dir = project({ 'deno.json': DENO_JSON, 'deno.lock': LOCK, 'tsconfig.json': '{"include":["src"]}' });

    expect(doctor(dir).typescript.message).toBe('typescript is not installed in this project or above it.');

    rmSync(path.join(dir, 'tsconfig.json'));

    expect(doctor(dir).typescript.message).toContain('typescript 6.0.3 (deno.lock)');
  });
});
