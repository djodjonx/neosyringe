import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { doctorEnvironment } from './helpers/hostOutput';

/**
 * `--project <folder>` reads the project file of that folder, as `tsc -p` does. Runs the built binary
 * (`packages/cli/dist/index.mjs`, needs `pnpm build`). The `build` cases run a copy of it beside the TypeScript 7.1
 * of core (`typescript-native`), as `buildSandbox` of cli-on-ts71.test.ts does.
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const TEST_TIMEOUT = 120_000;
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function temp(): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-folder-')));
  scratch.push(dir);
  return dir;
}

interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

function run(cwd: string, args: string[], entry: string = cli): Ran {
  const ran = spawnSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

/** A path as the CLI prints it, whatever the platform. */
function slashes(text: string): string {
  return text.replace(/\\/g, '/');
}

const compilerOptions = {
  target: 'ES2022',
  module: 'ESNext',
  moduleResolution: 'bundler',
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  types: [] as string[],
  paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
};

/** `app/` holds a tsconfig.json, one container and one token. */
function application(): { root: string; app: string } {
  const root = temp();
  const app = path.join(root, 'app');
  write(path.join(app, 'package.json'), JSON.stringify({ name: '@acme/folder', version: '1.0.0' }));
  // The tokens manifest needs `rootDir`, `outDir` and the emitted declaration of the token.
  write(path.join(app, 'dist/container.d.ts'), 'export interface User { id: string }\nexport declare const UserToken: unknown;\n');
  write(path.join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: { ...compilerOptions, rootDir: 'src', outDir: 'dist' }, include: ['src'] }));
  write(path.join(app, 'src/container.ts'), [
    "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
    'export interface User { id: string }',
    'export const UserToken = useInterface<User>();',
    'export class A {}',
    'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
    '',
  ].join('\n'));
  return { root, app };
}

/** `-p <folder>` and `-p <folder>/tsconfig.json` in `cwd`: the two runs and the manifest each one wrote. */
function both(cwd: string, folder: string, argv: string[], entry?: string): { byFolder: Ran & { manifest: string }; byFile: Ran & { manifest: string } } {
  const once = (project: string): Ran & { manifest: string } => {
    const manifest = path.join(cwd, 'manifest.json');
    rmSync(manifest, { force: true });
    const ran = run(cwd, [...argv, '-p', project], entry);
    return { ...ran, manifest: existsSync(manifest) ? readFileSync(manifest, 'utf8') : '' };
  };
  return { byFolder: once(folder), byFile: once(path.join(folder, 'tsconfig.json')) };
}

/** The `typescript-native` package of core: the compiler of the copied CLI. */
const NATIVE_PACKAGE = path.join(repoRoot, 'packages/core/node_modules/typescript-native');
const PACKAGES = [
  ['cli', 'neosyringe-cli'],
  ['core', 'neosyringe-core'],
  ['ui', 'neosyringe-ui'],
  ['unplugin', 'neosyringe-plugin'],
] as const;
const PLUGIN_RUNTIME = ['unplugin', '@jridgewell/trace-mapping'] as const;
let sandbox: string | undefined;

/** The built CLI beside a `typescript` that is 7.1, made once. */
function cliOnSeven(): string {
  if (sandbox === undefined) {
    sandbox = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-folder-ts71-')));
    const modules = path.join(sandbox, 'node_modules');
    for (const [folder, name] of PACKAGES) {
      const source = path.join(repoRoot, 'packages', folder);
      const target = path.join(modules, '@djodjonx', name);
      mkdirSync(target, { recursive: true });
      cpSync(path.join(source, 'package.json'), path.join(target, 'package.json'));
      cpSync(path.join(source, 'dist'), path.join(target, 'dist'), { recursive: true });
    }
    symlinkSync(realpathSync(NATIVE_PACKAGE), path.join(modules, 'typescript'), 'dir');
    for (const name of PLUGIN_RUNTIME) {
      mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
      symlinkSync(realpathSync(path.join(repoRoot, 'packages/unplugin/node_modules', name)), path.join(modules, name), 'dir');
    }
  }
  return path.join(sandbox, 'node_modules/@djodjonx/neosyringe-cli/dist/index.mjs');
}

afterAll(() => {
  if (sandbox !== undefined) rmSync(sandbox, { recursive: true, force: true });
});

describe('--project takes a folder', { timeout: TEST_TIMEOUT }, () => {
  it('a folder with a tsconfig.json is read as that file', () => {
    const { root, app } = application();
    const manifest = ['--tokens-manifest', 'manifest.json', '--contract-version', 'v1'];
    for (const [cwd, folder, argv] of [
      [root, 'app', []],
      [root, 'app/', ['--json']],
      [root, app, []],
      [app, '.', []],
      [app, './', ['--json']],
      [root, 'app', manifest],
      [app, '.', manifest],
    ] as const) {
      const label = `-p ${folder} ${argv.join(' ')}`;
      const { byFolder, byFile } = both(cwd, folder, [...argv]);
      expect(byFile.status, `${label}: the file run\n${byFile.stderr}`).toBe(0);
      expect(byFolder, label).toEqual(byFile);
    }
    expect(both(app, '.', manifest).byFolder.manifest).toContain('UserToken');
    expect(run(root, ['--project', 'app'])).toEqual(run(root, ['--project', path.join('app', 'tsconfig.json')]));

    write(path.join(app, 'src/broken.ts'), [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'export class Missing {}',
      'export class Service { constructor(public dep: Missing) {} }',
      'export const broken = defineBuilderConfig({ injections: [{ token: Service }] });',
      '',
    ].join('\n'));
    const failing = both(root, 'app', []);
    expect(failing.byFile.stderr).toContain('NEO_MISSING_PROVIDER');
    expect(failing.byFolder).toEqual(failing.byFile);
  });

  it('a folder gives tsconfig.json, then deno.json, then deno.jsonc', () => {
    const root = temp();
    const app = path.join(root, 'app');
    write(path.join(app, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, types: [], noEmit: true }, include: ['src'] }));
    write(path.join(app, 'deno.json'), '{}');
    write(path.join(app, 'deno.jsonc'), '{}');
    // No import: Deno is not needed to read this project.
    write(path.join(app, 'src/app.ts'), 'export const value = 1;\n');
    const read = (name: string): void => {
      const ran = run(root, ['--allow-empty', '-p', 'app']);
      expect(slashes(ran.stdout), `${name}\n${ran.stderr}`).toContain(`Analyzing project: ${slashes(path.join(app, name))}\n`);
      expect(ran.status, name).toBe(0);
    };

    read('tsconfig.json');
    rmSync(path.join(app, 'tsconfig.json'));
    read('deno.json');
    // Only a regular file counts.
    mkdirSync(path.join(app, 'tsconfig.json'));
    read('deno.json');
    rmSync(path.join(app, 'deno.json'));
    read('deno.jsonc');
  });

  it('build takes a folder on TypeScript 7.1', () => {
    const root = temp();
    const app = path.join(root, 'app');
    write(path.join(app, 'package.json'), JSON.stringify({ name: 'folder-build', type: 'module' }));
    write(path.join(app, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, rootDir: 'src', outDir: 'dist', types: [] },
      include: ['src'],
    }));
    write(path.join(app, 'src/main.ts'), 'export const value: number = 1;\n');
    const emitted = path.join(app, 'dist/main.js');

    for (const [cwd, folder] of [[root, 'app'], [app, '.']] as const) {
      rmSync(path.join(app, 'dist'), { recursive: true, force: true });
      const byFolder = run(cwd, ['build', '-p', folder], cliOnSeven());
      expect(byFolder.status, `build -p ${folder}\n${byFolder.stdout}\n${byFolder.stderr}`).toBe(0);
      expect(existsSync(emitted), folder).toBe(true);
      expect(byFolder, folder).toEqual(run(cwd, ['build', '-p', path.join(folder, 'tsconfig.json')], cliOnSeven()));
    }
  });

  it('doctor takes a folder', () => {
    const directory = realpathSync(doctorEnvironment('ok'));
    scratch.push(directory);
    for (const [cwd, folder] of [[directory, '.'], [directory, './'], [path.dirname(directory), path.basename(directory)]] as const) {
      for (const argv of [['doctor'], ['doctor', '--json']]) {
        // `doctor` reads the packages of its working directory: the runs stay in the same one.
        const byFolder = run(cwd, [...argv, '-p', folder]);
        const byFile = run(cwd, [...argv, '-p', path.join(folder, 'tsconfig.json')]);
        expect(byFile.stdout, folder).toContain('tsconfig.json is read (1 file(s) included).');
        expect(byFolder, `${argv.join(' ')} -p ${folder}`).toEqual(byFile);
      }
    }
  });

  it('a folder without a project file is named and a missing path keeps its message', () => {
    const root = temp();
    const empty = path.join(root, 'empty');
    write(path.join(empty, 'src/app.ts'), 'export const value = 1;\n');
    const message = `[NeoSyringe] ${empty} holds no project file: it has no tsconfig.json, deno.json or deno.jsonc.`;

    const text = run(root, ['-p', 'empty']);
    expect(text.stderr).toBe(`❌ ${message}\n`);
    expect(text.status).toBe(1);

    const json = run(root, ['--json', '-p', 'empty/']);
    expect((JSON.parse(json.stdout) as { fatal?: string }).fatal).toBe(message);
    expect(json.status).toBe(1);

    const built = run(root, ['build', '-p', 'empty'], cliOnSeven());
    expect(built.stderr).toBe(`❌ ${message}\n`);
    expect(built.status).toBe(1);
    // `build` refuses TypeScript 5.9 and 6.0 before it reads the project.
    expect(run(root, ['build', '-p', 'empty']).stderr).toContain('NEO_TYPESCRIPT_UNSUPPORTED');

    const doctor = run(root, ['doctor', '--json', '-p', 'empty']);
    const { checks } = JSON.parse(doctor.stdout) as { checks: Array<{ id: string; status: string; message: string }> };
    expect(checks.find((check) => check.id === 'tsconfig')).toMatchObject({ status: 'error', message: message.replace('[NeoSyringe] ', '') });
    expect(doctor.status).toBe(1);

    const gone = path.join(root, 'nowhere');
    const missing = run(root, ['-p', 'nowhere']);
    expect(slashes(missing.stderr)).toBe(slashes(`❌ [NeoSyringe] Could not read ${gone}: Cannot read file '${gone}'.\n`));
    expect(missing.status).toBe(1);
    expect(run(root, ['doctor', '-p', 'nowhere']).stdout).toContain('tsconfig: nowhere does not exist.');
  });
});
