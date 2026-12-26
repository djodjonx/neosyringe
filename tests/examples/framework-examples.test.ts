import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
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

// The NestJS recipe, followed on a project the Nest CLI creates: its files are the `<<<` includes of the page, its commands
// the shell blocks of the page. Nothing else is written to the project, so a file the page does not show fails the build.

const RECIPE = 'docs/recipes/nestjs.md';

interface Recipe {
  /** The included files, as paths below examples/nestjs: where each one goes in the project of the reader. */
  files: string[];
  /** The command lines of the shell blocks, in the order of the page. */
  commands: string[];
}

function recipe(): Recipe {
  const page = readFileSync(path.join(root, RECIPE), 'utf8');
  const commands = [...page.matchAll(/^```(?:bash|sh|shell)\n([\s\S]*?)^```/gm)]
    .flatMap((match) => (match[1] ?? '').split('\n'))
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  const files = [...page.matchAll(/^<<<\s+@\/\.\.\/examples\/nestjs\/([^\s#{]+)/gm)].map((match) => match[1] ?? '');
  return { files, commands };
}

/** The install lines of the two compilers: the main path installs ts-patch 4, the TypeScript 5.9 line ts-patch 3. */
const MAIN_INSTALL = /^npm install .*\bts-patch(?!@3)(@\S+)?(\s|$)/;
const VARIANT_INSTALL = /^npm install .*\bts-patch@3(\s|$)/;
const START = /^node /;

/** The path of the page on TypeScript 5.9: the line the page gives for it takes the place of the main one. */
function variantCommands(commands: readonly string[]): string[] {
  const variant = commands.find((line) => VARIANT_INSTALL.test(line));
  expect(variant, `${RECIPE} gives one install line with ts-patch@3 for TypeScript 5.9`).toBeDefined();
  return commands.filter((line) => line !== variant).map((line) => (MAIN_INSTALL.test(line) ? (variant ?? line) : line));
}

/** The main path, with the compiler of the 5.9 line and the ts-patch major that refuses it. */
function wrongPatcherCommands(commands: readonly string[]): string[] {
  const main = commands.filter((line) => !VARIANT_INSTALL.test(line));
  expect(main.filter((line) => MAIN_INSTALL.test(line)), `${RECIPE} installs ts-patch once`).toHaveLength(1);
  return main.map((line) =>
    MAIN_INSTALL.test(line) ? `${line.replace(/ (?:typescript|ts-patch)(?:@\S+)?(?=\s|$)/g, '')} typescript@~5.9.3 ts-patch@4` : line);
}

/** `nest new` with the `@nestjs/cli` the example installs, then its `npm install` with the archives for the transitive packages. */
function newNestProject(name: string, commands: readonly string[]): string {
  const example = installedOk('nestjs');
  const parent = path.join(scratch, name);
  mkdirSync(parent, { recursive: true });
  const nest = path.join(example.dir, 'node_modules/.bin/nest');
  const created = run(nest, ['new', 'app', '--skip-git', '--skip-install', '--package-manager', 'npm'], parent);
  expect(created.status, `nest new\n${created.output.slice(-3000)}`).toBe(0);
  const dir = path.join(parent, 'app');
  const manifest = readJson(path.join(dir, 'package.json'));
  // A package the page installs by name gets its archive on the command line: npm refuses an override of the same name.
  const named = new Set(commands.join(' ').match(/@djodjonx\/[\w-]+/g) ?? []);
  const overrides = Object.entries(archivesOfCommit()).filter(([pkg]) => !named.has(pkg)).map(([pkg, file]) => [pkg, `file:${file}`]);
  writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ ...manifest, overrides: Object.fromEntries(overrides) }, null, 2)}\n`);
  const installed = run('npm', ['install', '--no-audit', '--no-fund'], dir);
  expect(installed.status, `npm install of the new project\n${installed.output.slice(-3000)}`).toBe(0);
  return dir;
}

/** Writes the files of the page into the project, then runs its commands up to the start one, each `@djodjonx/*` name as its archive. */
function follow(dir: string, files: readonly string[], commands: readonly string[]): { command: string; status: number | null; output: string }[] {
  for (const file of files) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(root, 'examples/nestjs', file), path.join(dir, file));
  }
  const archives = archivesOfCommit();
  return commands.filter((line) => !START.test(line)).map((command) => {
    const line = command.startsWith('npm install ')
      ? command.replace(/@djodjonx\/[\w-]+(?=\s|$)/g, (name) => `file:${archives[name] ?? name}`)
      : command;
    return { command, ...run('sh', ['-c', line], dir) };
  });
}

/** Every command of the page before the start one exits 0. */
function followed(dir: string, files: readonly string[], commands: readonly string[]): void {
  for (const ran of follow(dir, files, commands)) expect(ran.status, `${ran.command}\n${ran.output.slice(-3000)}`).toBe(0);
  const archived = installedDjodjonx(dir);
  for (const { name, file, resolved } of archived) expect(resolved.endsWith(path.basename(file)), `${name} resolved to ${resolved}`).toBe(true);
}

function versionIn(dir: string, name: string): string {
  return String(readJson(path.join(dir, 'node_modules', name, 'package.json')).version);
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  await new Promise((resolve) => server.close(resolve));
  if (typeof address !== 'object' || address === null) throw new Error('no free port');
  return address.port;
}

/** Starts the app with the start command of the page on a free port, stores a cat, reads it back and stops the app. */
async function answersAndStops(dir: string, commands: readonly string[]): Promise<void> {
  const start = commands.find((line) => START.test(line));
  expect(start, `${RECIPE} shows the command that starts the app`).toBeDefined();
  const port = await freePort();
  // `exec`: the signal of the stop reaches node, not the shell.
  const app = spawn('sh', ['-c', `exec ${start}`], { cwd: dir, env: { ...process.env, PORT: String(port) } });
  let output = '';
  app.stdout.on('data', (chunk) => (output += String(chunk)));
  app.stderr.on('data', (chunk) => (output += String(chunk)));
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    app.on('exit', (code, signal) => resolve({ code, signal })));
  const url = `http://127.0.0.1:${port}/cats`;
  try {
    const deadline = Date.now() + 30_000;
    let listening = false;
    while (!listening && app.exitCode === null && Date.now() < deadline) {
      listening = await fetch(url).then((response) => response.ok, () => false);
      if (!listening) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(listening, `the app does not answer on PORT ${port}\n${output.slice(-3000)}`).toBe(true);
    const created = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Milo', age: 2, breed: 'Tabby' }) });
    expect(created.status, output.slice(-3000)).toBe(201);
    // The cat is stored by the repository the container wires into CatsService.
    const listed: unknown = await (await fetch(url)).json();
    expect(listed).toEqual([expect.objectContaining({ name: 'Milo', age: 2, breed: 'Tabby' })]);
    app.kill('SIGTERM');
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<'still running'>((resolve) => (timer = setTimeout(() => resolve('still running'), 10_000)));
    const ended = await Promise.race([exited, late]);
    clearTimeout(timer);
    expect(ended, `the app does not stop\n${output.slice(-3000)}`).not.toBe('still running');
    if (ended !== 'still running') expect(ended.signal === 'SIGTERM' || ended.code === 0, `${JSON.stringify(ended)}\n${output.slice(-3000)}`).toBe(true);
    await expect(fetch(url), 'the port is released').rejects.toThrow();
  } finally {
    if (app.exitCode === null && app.signalCode === null) app.kill('SIGKILL');
  }
}

/** Starts a Nuxt server of the example, reads the route the `server/` container answers, and stops the server with its children. */
async function serverRoute(dir: string, command: string, args: string[]): Promise<{ status: number; body: string }> {
  const port = await freePort();
  const app = spawn(command, args, { cwd: dir, detached: true, env: { ...process.env, PORT: String(port), NITRO_PORT: String(port) } });
  let output = '';
  app.stdout.on('data', (chunk) => (output += String(chunk)));
  app.stderr.on('data', (chunk) => (output += String(chunk)));
  try {
    const deadline = Date.now() + 120_000;
    while (app.exitCode === null && Date.now() < deadline) {
      const answer = await fetch(`http://localhost:${port}/api/time`).then(
        async (response) => ({ status: response.status, body: await response.text() }), () => undefined);
      // The dev server answers 503 while it builds.
      if (answer !== undefined && answer.status !== 503) return answer;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`${command} ${args.join(' ')} does not answer\n${output.slice(-3000)}`);
  } finally {
    // `nuxt dev` runs its server in a child process: the signal goes to the group.
    if (app.pid !== undefined && app.exitCode === null) process.kill(-app.pid, 'SIGKILL');
  }
}

// The installed projects under `scratch` take longer than the default hook timeout to remove.
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
}, MINUTES);

describe('framework examples on the packed packages of the commit', () => {
  it('nestjs passes its tests and npm run build (nest build) on the archives', { timeout: MINUTES }, () => {
    const { dir } = installedOk('nestjs');
    const tests = run('npm', ['test'], dir);
    expect(tests.status, `npm test\n${tests.output.slice(-3000)}`).toBe(0);
    const served = run('npm', ['run', 'test:e2e'], dir);
    expect(served.status, `npm run test:e2e\n${served.output.slice(-3000)}`).toBe(0);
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

  it.each([
    ['the production build', process.execPath, ['.output/server/index.mjs']],
    ['the dev server', path.join('node_modules', '.bin', 'nuxt'), ['dev']],
  ])('nuxt answers from the container of server/ in %s', { timeout: MINUTES }, async (_name, command, args) => {
    const { dir } = installedOk('nuxt');
    if (command === process.execPath) {
      const built = run('npm', ['run', 'build'], dir);
      expect(built.status, `npm run build\n${built.output.slice(-3000)}`).toBe(0);
    }
    const answer = await serverRoute(dir, command, args);
    expect(answer.body).toMatch(/"now":\s*"\d{4}-\d\d-\d\dT/);
    expect(answer.status).toBe(200);
  });

  it('the install command of the Upgrading page moves a 0.5 project to the packages of the commit', { timeout: MINUTES }, () => {
    const page = readFileSync(path.join(root, 'docs/guide/upgrading.md'), 'utf8');
    const command = /^npm install @djodjonx\/neosyringe@latest .*$/m.exec(page)?.[0];
    expect(command, 'the page gives the command').toBeDefined();
    const dir = path.join(scratch, 'upgrade');
    mkdirSync(dir, { recursive: true });
    const before = {
      name: 'upgrade', private: true, type: 'module',
      dependencies: { '@djodjonx/neosyringe': '0.5.0' },
      devDependencies: { '@djodjonx/neosyringe-plugin': '0.8.0', '@djodjonx/neosyringe-cli': '0.6.0', '@djodjonx/neosyringe-lsp': '0.6.0', typescript: '~6.0.3' },
    };
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify(before));
    const old = run('npm', ['install', '--no-audit', '--no-fund'], dir);
    expect(old.status, old.output.slice(-3000)).toBe(0);

    const archives = archivesOfCommit();
    const named = new Set(command?.match(/@djodjonx\/[\w-]+/g));
    const overrides = Object.fromEntries(Object.entries(archives).filter(([name]) => !named.has(name)).map(([name, file]) => [name, `file:${file}`]));
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...before, overrides }));
    const line = (command ?? '').replace(/(@djodjonx\/[\w-]+)@latest/g, (_all, name: string) => `file:${archives[name] ?? name}`);
    const moved = run('sh', ['-c', line], dir);
    expect(moved.status, `${line}\n${moved.output.slice(-3000)}`).toBe(0);
    for (const { name, file, resolved } of installedDjodjonx(dir)) expect(resolved.endsWith(path.basename(file)), `${name} resolved to ${resolved}`).toBe(true);
    // Each package stays in the list it was in.
    const after = readJson(path.join(dir, 'package.json'));
    expect(Object.keys(after.dependencies ?? {})).toEqual(['@djodjonx/neosyringe']);
    expect(Object.keys(after.devDependencies ?? {})).toEqual(expect.arrayContaining(Object.keys(before.devDependencies)));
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

  it('NestJS page on a new CLI project', { timeout: MINUTES }, async () => {
    const { files, commands } = recipe();
    const main = commands.filter((line) => !VARIANT_INSTALL.test(line));
    const dir = newNestProject('cli-main', main);
    followed(dir, files, main);
    expect(versionIn(dir, 'typescript')).toMatch(/^6\.0\./);
    expect(versionIn(dir, 'ts-patch')).toMatch(/^4\./);
    expect(versionIn(dir, '@nestjs/core')).toMatch(/^12\./);
    await answersAndStops(dir, main);
  });

  it('NestJS page 5.9 variant', { timeout: MINUTES }, async () => {
    const { files, commands } = recipe();
    const variant = variantCommands(commands);
    const dir = newNestProject('cli-variant', variant);
    followed(dir, files, variant);
    expect(versionIn(dir, 'typescript')).toBe('5.9.3');
    expect(versionIn(dir, 'ts-patch')).toMatch(/^3\./);
    await answersAndStops(dir, variant);
  });

  it.each(['6.0', '5.9'] as const)('NestJS page keeps both test commands on TypeScript %s', { timeout: MINUTES }, (version) => {
    const { files, commands } = recipe();
    const lines = version === '5.9' ? variantCommands(commands) : commands.filter((line) => !VARIANT_INSTALL.test(line));
    const dir = newNestProject(`cli-tests-${version}`, lines);
    // The page's own commands are not asserted here: the two test runs `nest new` writes, one config each, are.
    follow(dir, files, lines);
    expect(versionIn(dir, 'typescript').startsWith(`${version}.`), versionIn(dir, 'typescript')).toBe(true);
    for (const script of ['test', 'test:e2e']) {
      const tests = run('npm', ['run', script], dir);
      expect(tests.status, `npm run ${script}\n${tests.output.slice(-3000)}`).toBe(0);
    }
  });

  it('NestJS build stops unpatched', { timeout: MINUTES }, () => {
    const { files, commands } = recipe();
    const wrong = wrongPatcherCommands(commands);
    const dir = newNestProject('cli-unpatched', wrong);
    const ran = follow(dir, files, wrong);
    const built = ran.find((entry) => entry.command === 'npm run build');
    expect(built, `${RECIPE} runs npm run build`).toBeDefined();
    expect(built?.status, `npm run build\n${built?.output.slice(-3000)}`).not.toBe(0);
    expect(built?.output).toContain('ts-patch@3');
    expect(versionIn(dir, 'typescript')).toBe('5.9.3');
    expect(versionIn(dir, 'ts-patch')).toMatch(/^4\./);
    expect(existsSync(path.join(dir, 'dist/main.js')), 'a build that stops emits no app').toBe(false);
  });
});
