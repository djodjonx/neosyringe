import { execFile, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { ESM_OPTIONS, ESM_OUTPUT, ESM_PROJECT } from './helpers/esmProject';
import { PROJECTS, REPO, capture, doctorEnvironment, normalize, stored, treeOf, type Captured, type ProjectName } from './helpers/hostOutput';

// Acceptance line -> test:
// A1 each CLI command prints its stored stdout, stderr and exit code on TypeScript 7.1.2
// A2 the JSON report and the tokens manifest equal the stored and the workspace outputs on TypeScript 7.1.2
// A3 one and two missing dependencies give the same message, position and exit code on 7.1.2 and on the workspace TypeScript
// A4 the process ends after a success and after a failure and leaves no compiler process
// A5 doctor names typescript-native on 7.1.2 and typescript-classic in-process
// A6 the 7.1.2 run resolves typescript 7.1.2 beside the copied CLI
// A8 doctor reads the tsconfig on 7.1.2
// T1 the tokens manifest of a project that exports a useInterface token equals the stored and the workspace outputs on 7.1.2
// T2 a token whose declaration file does not export it fails with PER_FILE_DECLARATION on 7.1.2 as on the workspace TypeScript
// C1 `check` has reaped its compiler process when `run` returns (#394)
// C2 `build` has reaped its compiler processes when `run` returns (#394)
// C3 `doctor` and `--tokens-manifest` have reaped their compiler processes when `run` returns (#394)
// A3 and A4 hold on the base: they are pins, run by the job `TypeScript 7.1`.
// Line `neosyringe-check build` (#340):
// B1 `build` compiles the tsc example on TypeScript 7.1.2 and it runs
// B2 `build` compiles an ESM project of several files, with a partial that keeps names to itself, and it runs
// B3 a stack trace names the original line
// B4 `build` with one and two missing dependencies prints the report and writes no file
// B7 a type error follows noEmitOnError
// Line watch-recovers-387 (#387):
// A10 `build` with a killed compiler prints one message
// Line deno-json-418 (#418):
// A9 `doctor` on a project of a deno.json names TypeScript 5.9 and 6.0
// Line scope-values-tsc-579 (#579):
// A4 `build` refuses the wrong scope calls at the source position
// A10 `build` runs a right scope beside a used `@ts-expect-error`, and reports a stale one once
//
// Line tsc-error-positions-592 (#592):
// A10 `build` prints source positions for the errors of the files it rewrote
// A11 `build` places the errors of generated code at the `defineBuilderConfig` of their container
//
// The CLI is the built `dist/index.mjs`, copied with core, ui and the plugin into a temporary `node_modules` whose `typescript` is the 7.1.2
// package of core (`typescript-native`). It resolves its compiler beside itself: it reads 7.1.2 there, whatever the workspace holds.
// The plugin is copied with the two packages its dist imports at run time (`unplugin`, `@jridgewell/trace-mapping`), linked from the workspace.
// Needs `pnpm build`. The stored files are those of host-cli-output.test.ts, written on the workspace TypeScript.

/** The `typescript-native` package of core: the compiler of the copied CLI. The job of the newest patch installs another one. */
const NATIVE_PACKAGE = path.join(REPO, 'packages/core/node_modules/typescript-native');
const NATIVE_VERSION = (JSON.parse(readFileSync(path.join(NATIVE_PACKAGE, 'package.json'), 'utf8')) as { version: string }).version;
const EXPECTED = path.join(REPO, 'packages/cli/tests/fixtures/host-output/expected');
const TWO_ERRORS = path.join(REPO, 'packages/cli/tests/fixtures/host-output/two-errors-project');
const TOKEN_PROJECT = path.join(REPO, 'packages/cli/tests/fixtures/host-output/token-project');
const TOKEN_STALE_PROJECT = path.join(REPO, 'packages/cli/tests/fixtures/host-output/token-stale-project');
const SLOW = 300_000;
const ENDS_BEFORE = 120_000;
const ps = promisify(execFile);

const MANIFEST = ['--tokens-manifest', 'host-output-tokens.json'];
const COMMANDS: Record<string, string[] | ((project: ProjectName) => string[])> = {
  check: [],
  'check-json': ['--json'],
  mermaid: ['--mermaid'],
  graph: ['--graph'],
  'retention-report': ['--retention-report'],
  'tokens-manifest-alone': MANIFEST,
  'tokens-manifest-with-version': [...MANIFEST, '--contract-version', 'contract-seven'],
  'contract-version-alone': ['--contract-version', 'contract-seven'],
  explain: (project) => ['--explain', project === 'corpus' ? 'Greeter' : 'Service'],
};
const DOCTORS: Record<string, string[]> = { doctor: ['doctor'], 'doctor-json': ['doctor', '--json'] };

const PACKAGES = [
  ['cli', 'neosyringe-cli'],
  ['core', 'neosyringe-core'],
  ['ui', 'neosyringe-ui'],
  ['unplugin', 'neosyringe-plugin'],
] as const;

/** What the dist of the plugin imports at run time and does not hold: linked from the workspace, resolved from their real paths. */
const PLUGIN_RUNTIME = ['unplugin', '@jridgewell/trace-mapping'] as const;

let sandbox = '';
let cliEntry = '';

/** The CLI beside a `typescript` that is 7.1.2: copies of the built cli, core and ui, and a link to the 7.1.2 package of core. */
function buildSandbox(): { root: string; entry: string } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-')));
  try {
    const modules = path.join(root, 'node_modules');
    for (const [folder, name] of PACKAGES) {
      const source = path.join(REPO, 'packages', folder);
      if (!existsSync(path.join(source, 'dist'))) {
        throw new Error(`packages/${folder}/dist is missing: run \`pnpm build\` before this test.`);
      }
      const target = path.join(modules, '@djodjonx', name);
      mkdirSync(target, { recursive: true });
      cpSync(path.join(source, 'package.json'), path.join(target, 'package.json'));
      cpSync(path.join(source, 'dist'), path.join(target, 'dist'), { recursive: true });
    }
    symlinkSync(realpathSync(NATIVE_PACKAGE), path.join(modules, 'typescript'), 'dir');
    for (const name of PLUGIN_RUNTIME) {
      mkdirSync(path.dirname(path.join(modules, name)), { recursive: true });
      symlinkSync(realpathSync(path.join(REPO, 'packages/unplugin/node_modules', name)), path.join(modules, name), 'dir');
    }
    return { root, entry: path.join(modules, '@djodjonx/neosyringe-cli/dist/index.mjs') };
  } catch (error: unknown) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

beforeAll(() => {
  const built = buildSandbox();
  sandbox = built.root;
  cliEntry = built.entry;
});

afterAll(() => {
  if (sandbox !== '') rmSync(sandbox, { recursive: true, force: true });
});

/** Runs the copied CLI on 7.1.2 in `directory`; what it wrote inside is removed. Normalized as the stored files are. */
function onSeven(directory: string, argv: string[], afterRun?: () => void, nodeArgs: string[] = []): Captured {
  const before = treeOf(directory);
  try {
    const result = spawnSync(process.execPath, [...nodeArgs, cliEntry, ...argv], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
    if (result.error !== undefined) throw result.error;
    afterRun?.();
    return {
      stdout: normalize(result.stdout, directory),
      stderr: normalize(result.stderr, directory),
      exitCode: result.status ?? -1,
    };
  } finally {
    for (const file of treeOf(directory)) {
      if (!before.has(file) && existsSync(file)) rmSync(file, { force: true });
    }
  }
}

/** The `binding` check is asserted by A5 alone: it is out of the text and out of the JSON, in the actual and in the stored output. */
function withoutBinding(output: string, json: boolean): string {
  if (json) {
    const report = JSON.parse(output) as { checks: Array<{ id: string }> };
    report.checks = report.checks.filter((check) => check.id !== 'binding');
    return `${JSON.stringify(report)}\n`;
  }
  return output.split('\n').filter((line) => !/^ok\s+binding:/.test(line)).join('\n');
}

it('each CLI command prints its stored stdout, stderr and exit code on TypeScript 7.1.2', { timeout: SLOW }, () => {
  const same = (label: string, base: string, actual: Captured, json = false): void => {
    const storedStdout = stored(`${base}.stdout`);
    const isDoctor = base.includes('doctor');
    expect.soft(isDoctor ? withoutBinding(actual.stdout, json) : actual.stdout, `${label}: stdout`)
      .toBe(isDoctor ? withoutBinding(storedStdout, json) : storedStdout);
    expect.soft(actual.stderr, `${label}: stderr`).toBe(stored(`${base}.stderr`));
    expect.soft(`${actual.exitCode}\n`, `${label}: exit code`).toBe(stored(`${base}.exit`));
  };
  for (const project of Object.keys(PROJECTS) as ProjectName[]) {
    for (const [name, command] of Object.entries(COMMANDS)) {
      const argv = typeof command === 'function' ? command(project) : command;
      same(`${project} ${name}`, path.join(EXPECTED, `${project}.${name}`), onSeven(PROJECTS[project], argv));
    }
  }
  for (const kind of ['ok', 'broken'] as const) {
    const directory = doctorEnvironment(kind);
    try {
      for (const [name, argv] of Object.entries(DOCTORS)) {
        same(`doctor-${kind} ${name}`, path.join(EXPECTED, `doctor-${kind}.${name}`), onSeven(directory, argv), name === 'doctor-json');
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

it('the JSON report and the tokens manifest equal the stored and the workspace outputs on TypeScript 7.1.2', { timeout: SLOW }, async () => {
  for (const project of Object.keys(PROJECTS) as ProjectName[]) {
    const json = onSeven(PROJECTS[project], ['--json']);
    expect(json.stdout, `${project} --json`).toBe(stored(path.join(EXPECTED, `${project}.check-json.stdout`)));
  }
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-manifest-')));
  try {
    for (const project of ['corpus', 'clean'] as const) {
      const argv = ['--contract-version', 'contract-seven'];
      let onSevenManifest: string | undefined;
      const seven = onSeven(PROJECTS[project], [...MANIFEST, ...argv], () => {
        const file = path.join(PROJECTS[project], 'host-output-tokens.json');
        onSevenManifest = existsSync(file) ? normalize(readFileSync(file, 'utf8')) : undefined;
      });
      const target = path.join(scratch, `${project}.json`);
      const workspace = await capture(PROJECTS[project], ['--tokens-manifest', target, ...argv]);
      const workspaceManifest = existsSync(target) ? normalize(readFileSync(target, 'utf8')) : undefined;
      expect(onSevenManifest, `${project} manifest`).toBe(workspaceManifest);
      expect(seven.exitCode, `${project} exit code`).toBe(workspace.exitCode);
      if (project === 'clean') {
        expect(onSevenManifest, 'the clean project writes a manifest').toContain('contract-seven');
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('one and two missing dependencies give the same message, position and exit code on 7.1.2 and on the workspace TypeScript', { timeout: SLOW }, async () => {
  const cases = [
    { label: 'one', directory: PROJECTS.error, errors: 1 },
    { label: 'two', directory: TWO_ERRORS, errors: 2 },
  ];
  for (const { label, directory, errors } of cases) {
    const seven = onSeven(directory, []);
    const workspace = await capture(directory, []);
    expect(seven.exitCode, `${label}: exit code`).toBe(1);
    expect(seven.stdout, `${label}: stdout`).toBe(workspace.stdout);
    expect(seven.stderr, `${label}: stderr`).toBe(workspace.stderr);
    expect(seven.stderr.match(/NEO_MISSING_PROVIDER/g)?.length, `${label}: NEO_MISSING_PROVIDER count`).toBe(errors);
    expect(seven.stderr, `${label}: position`).toMatch(/src\/app\.ts:\d+:\d+ error NEO_MISSING_PROVIDER/);
  }
});

it('the tokens manifest of a project that exports a useInterface token equals the workspace output on 7.1.2', { timeout: SLOW }, async () => {
  const argv = [...MANIFEST, '--contract-version', 'contract-seven'];
  const base = path.join(EXPECTED, 'token-project.tokens-manifest');
  let manifest: string | undefined;
  const seven = onSeven(TOKEN_PROJECT, argv, () => {
    const file = path.join(TOKEN_PROJECT, 'host-output-tokens.json');
    manifest = existsSync(file) ? normalize(readFileSync(file, 'utf8')) : undefined;
  });
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-token-')));
  try {
    const target = path.join(scratch, 'token-project.json');
    const workspace = await capture(TOKEN_PROJECT, argv);
    await capture(TOKEN_PROJECT, [...MANIFEST.slice(0, 1), target, ...argv.slice(2)]);
    const workspaceManifest = existsSync(target) ? normalize(readFileSync(target, 'utf8')) : undefined;
    expect(seven.stderr, 'stderr').toBe(stored(`${base}.stderr`));
    expect(`${seven.exitCode}\n`, 'exit code').toBe(stored(`${base}.exit`));
    expect(seven.stdout, 'stdout').toBe(stored(`${base}.stdout`));
    expect(manifest, 'manifest file').toBe(stored(`${base}.json`));
    expect(manifest, 'the manifest lists UserToken').toContain('"exportName": "UserToken"');
    expect(seven.stdout, 'stdout of the workspace run').toBe(workspace.stdout);
    expect(manifest, 'manifest of the workspace run').toBe(workspaceManifest);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

it('a token whose declaration file does not export it fails with PER_FILE_DECLARATION on 7.1.2 as on the workspace TypeScript', { timeout: SLOW }, async () => {
  const argv = [...MANIFEST, '--contract-version', 'contract-seven'];
  const seven = onSeven(TOKEN_STALE_PROJECT, argv);
  const workspace = await capture(TOKEN_STALE_PROJECT, argv);
  expect(workspace.exitCode, 'workspace exit code').toBe(1);
  expect(workspace.stderr, 'workspace message').toContain('per-file declaration emit required (tests/fixtures/host-output/token-stale-project/types/token.d.ts#UserToken)');
  expect(seven.exitCode, 'exit code').toBe(workspace.exitCode);
  expect(seven.stderr, 'stderr').toBe(workspace.stderr);
  expect(seven.stdout, 'stdout').toBe(workspace.stdout);
});

it.skipIf(process.platform === 'win32')('the process ends after a success and after a failure and leaves no compiler process', { timeout: ENDS_BEFORE + 30_000 }, async () => {
  const descendantsOf = async (root: number): Promise<number[]> => {
    const { stdout } = await ps('ps', ['-A', '-o', 'pid=,ppid=']);
    const children = new Map<number, number[]>();
    for (const line of stdout.split('\n')) {
      const [pid, parent] = line.trim().split(/\s+/).map(Number);
      if (pid === undefined || parent === undefined || Number.isNaN(pid) || Number.isNaN(parent)) continue;
      children.set(parent, [...(children.get(parent) ?? []), pid]);
    }
    const found: number[] = [];
    const queue = [root];
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      for (const child of children.get(next) ?? []) {
        found.push(child);
        queue.push(child);
      }
    }
    return found;
  };
  for (const { label, directory, exitCode } of [
    { label: 'success', directory: PROJECTS.clean, exitCode: 0 },
    { label: 'failure', directory: PROJECTS.error, exitCode: 1 },
  ]) {
    const child = spawn(process.execPath, [cliEntry], { cwd: directory, stdio: 'ignore' });
    let ended = false;
    const closed = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => {
        ended = true;
        resolve({ code, signal });
      });
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), ENDS_BEFORE);
    const seen = new Set<number>();
    try {
      while (!ended && child.pid !== undefined) {
        for (const pid of await descendantsOf(child.pid)) seen.add(pid);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const result = await closed;
      expect(result, `${label}: the CLI ends by itself`).toEqual({ code: exitCode, signal: null });
      expect(seen.size, `${label}: a compiler process was seen`).toBeGreaterThanOrEqual(1);
      for (const pid of seen) {
        expect(() => process.kill(pid, 0), `${label}: process ${pid} is gone`).toThrow();
      }
    } finally {
      clearTimeout(timer);
      if (!ended) child.kill('SIGKILL');
    }
  }
});

it('doctor names typescript-native on 7.1.2 and typescript-classic in-process', { timeout: SLOW }, async () => {
  const sentence = (id: string): string => `the compiler binding in use is ${id}.`;
  for (const kind of ['ok', 'broken'] as const) {
    const directory = doctorEnvironment(kind);
    try {
      for (const [where, id, report] of [
        [NATIVE_VERSION, 'typescript-native', onSeven(directory, ['doctor', '--json'])],
        ['in-process', 'typescript-classic', await capture(directory, ['doctor', '--json'])],
      ] as const) {
        const { checks } = JSON.parse(report.stdout) as { checks: Array<Record<string, unknown>> };
        const at = checks.findIndex((check) => check.id === 'typescript');
        expect(checks[at + 1], `${kind} ${where}: the check after typescript`).toEqual({ id: 'binding', status: 'ok', message: sentence(id) });
      }
      // The line follows the `typescript` check, and the `Fix:` line of that check when it has one.
      const bindingLine = (output: string): string | undefined => {
        const lines = output.split('\n');
        let at = lines.findIndex((line) => line.includes(' typescript: ')) + 1;
        while (lines[at]?.startsWith('  Fix:')) at += 1;
        return lines[at];
      };
      expect(bindingLine(onSeven(directory, ['doctor']).stdout), `${kind}: text`).toBe(`ok       binding: ${sentence('typescript-native')}`);
      expect(bindingLine((await capture(directory, ['doctor'])).stdout), `${kind}: in-process text`)
        .toBe(`ok       binding: ${sentence('typescript-classic')}`);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

it('the 7.1.2 run resolves typescript 7.1.2 beside the copied CLI', { timeout: SLOW }, () => {
  // What the copied CLI resolves for `typescript`, from its own real path: the 7.1.2 package, not the workspace one.
  const resolved = createRequire(cliEntry)('typescript/package.json') as { version: string };
  expect(resolved.version).toBe(NATIVE_VERSION);
  // And what it does with it: the process that runs the copy selects the native binding.
  const directory = doctorEnvironment('ok');
  try {
    const { checks } = JSON.parse(onSeven(directory, ['doctor', '--json']).stdout) as { checks: Array<{ id: string; message: string }> };
    expect(checks.find((check) => check.id === 'binding')?.message).toBe('the compiler binding in use is typescript-native.');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('doctor reads the tsconfig on 7.1.2', { timeout: SLOW }, () => {
  const directory = doctorEnvironment('ok');
  try {
    const { checks } = JSON.parse(onSeven(directory, ['doctor', '--json']).stdout) as { checks: Array<Record<string, unknown>> };
    expect(checks.find((check) => check.id === 'tsconfig')).toEqual({
      id: 'tsconfig',
      status: 'ok',
      message: 'tsconfig.json is read (1 file(s) included).',
    });
    expect(onSeven(directory, ['doctor']).stdout).toContain('ok       tsconfig: tsconfig.json is read (1 file(s) included).');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('without child.once', { timeout: SLOW }, () => {
  // The real client with a child that has no `once`: the preload changes what `spawn` hands the compiler client.
  const preload = path.join(sandbox, 'without-once.mjs');
  writeFileSync(preload, [
    "import childProcess from 'node:child_process';",
    'const spawn = childProcess.spawn;',
    'childProcess.spawn = (...args) => Object.assign(spawn(...args), { once: undefined });',
    '',
  ].join('\n'));
  for (const argv of [[], ['build']]) {
    const result = onSeven(PROJECTS.clean, argv, undefined, ['--import', pathToFileURL(preload).href]);
    const label = argv[0] ?? 'check';
    expect(result.stderr, `${label}: stderr`).toMatch(/^❌ NEO_TYPESCRIPT_UNSUPPORTED: .*`child\.once`/m);
    expect(result.exitCode, `${label}: exit code`).toBe(1);
  }
});

// ---------------------------------------------------------------- `neosyringe-check build` on 7.1.2

const SETUP_TSC = path.join(REPO, 'examples/setup/tsc');
const SOURCEMAP_FIXTURE = path.join(REPO, 'packages/cli/tests/fixtures/build-sourcemap');
const RUNTIME = path.join(REPO, 'packages/neosyringe');
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const projects: string[] = [];

afterEach(() => {
  for (const directory of projects.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** An application: a temporary directory that holds the files given and `@djodjonx/neosyringe` linked from the workspace. */
function application(files: Record<string, string>): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-app-')));
  projects.push(directory);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }
  linkRuntime(directory);
  return directory;
}

function linkRuntime(directory: string): void {
  if (!existsSync(path.join(RUNTIME, 'dist'))) throw new Error('packages/neosyringe/dist is missing: run `pnpm build` before this test.');
  mkdirSync(path.join(directory, 'node_modules/@djodjonx'), { recursive: true });
  symlinkSync(RUNTIME, path.join(directory, 'node_modules/@djodjonx/neosyringe'), 'dir');
}

/** A copy of a project of the repository, with no `node_modules` and no `dist`, and the runtime linked. Its files are what the test reads. */
function copyOf(source: string): string {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-app-')));
  projects.push(directory);
  cpSync(source, directory, { recursive: true, filter: (file) => !/[\\/](node_modules|dist)$/.test(file) });
  linkRuntime(directory);
  return directory;
}

function tsconfig(options: Record<string, unknown> = {}): string {
  return JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, rootDir: 'src', outDir: 'dist', types: [], ...options },
    include: ['src'],
  });
}

/** `neosyringe-check <argv>` of the copied CLI, on 7.1.2, in `directory`. What it writes there stays: the caller reads it. */
function build(directory: string, argv: string[] = ['build']): { stdout: string; stderr: string; status: number | null } {
  const result = spawnSync(process.execPath, [cliEntry, ...argv], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
  if (result.error !== undefined) throw result.error;
  return { stdout: result.stdout, stderr: result.stderr, status: result.status };
}

/** The files under `directory`, relative and sorted. A directory that does not exist holds none. */
function filesUnder(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return (readdirSync(directory, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

it('build compiles the tsc example on TypeScript 7.1.2 and it runs', { timeout: SLOW }, () => {
  // The example as the page shows it: its tsconfig keeps the `plugins` entry of the ts-patch transformer, which 7.1 ignores.
  const directory = copyOf(SETUP_TSC);
  const built = build(directory);
  expect(built.status, `build\n${built.stdout}\n${built.stderr}`).toBe(0);
  expect(filesUnder(path.join(directory, 'dist')), 'the files of the build').toContain('main.js');

  const ran = spawnSync(process.execPath, ['dist/main.js'], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
  expect(ran.status, `node dist/main.js\n${ran.stderr}`).toBe(0);
  expect(ran.stdout.replace(UUID, '<uuid>')).toBe("[LOG] Creating user: John Doe\n{ id: '<uuid>', name: 'John Doe' }\n");

  // `build` reads no `debug` entry: the same example that asks for it, with no Node types, builds, runs and lists no token.
  const debug = copyOf(SETUP_TSC);
  const configFile = path.join(debug, 'tsconfig.json');
  const config = JSON.parse(readFileSync(configFile, 'utf8')) as { compilerOptions: { types: string[]; plugins: Record<string, unknown>[] } };
  config.compilerOptions.plugins = config.compilerOptions.plugins.map((entry) => ({ ...entry, debug: true }));
  config.compilerOptions.types = [];
  writeFileSync(configFile, JSON.stringify(config));
  const debugBuilt = build(debug);
  expect(debugBuilt.status, `build with debug\n${debugBuilt.stdout}\n${debugBuilt.stderr}`).toBe(0);
  const debugRan = spawnSync(process.execPath, ['dist/main.js'], { cwd: debug, encoding: 'utf8', timeout: ENDS_BEFORE });
  expect(debugRan.status, `node dist/main.js\n${debugRan.stderr}`).toBe(0);
  const listed = spawnSync(process.execPath, ['-e', "process.stdout.write(JSON.stringify(require('./dist/container.js').container._graph))"], {
    cwd: debug,
    encoding: 'utf8',
    timeout: ENDS_BEFORE,
    env: { ...process.env, NODE_ENV: 'development' },
  });
  expect(listed.status, `_graph\n${listed.stderr}`).toBe(0);
  expect(JSON.parse(listed.stdout), '_graph').toEqual([]);
});

// The samples of docs/guide/migrate-from-other-di.md. Only a build that checks types reads the type of the `useContainer` parent.
it.each([
  ['tsyringe/container.ts', { validToken: true, wrongToken: false, sameInstance: true, sameInService: true, greeting: 'console: hello John' }],
  ['tsyringe/phases.ts', { phase1: true, phase2: true, phase3Moved: true, phase3Legacy: true, phase4: 'ServiceB' }],
  ['inversify/container.ts', { sameInstance: true, sameInService: true, rows: ['rows for orders'], report: 'rows for select * from orders' }],
])('build compiles the migrate example %s and it runs', { timeout: SLOW }, (example, answer) => {
  const directory = application({
    'package.json': '{ "name": "app", "type": "module" }',
    'tsconfig.json': tsconfig({ lib: ['ES2022', 'DOM'], skipLibCheck: true, experimentalDecorators: true, emitDecoratorMetadata: true }),
    'src/container.ts': readFileSync(path.join(REPO, 'examples/migrate', example), 'utf8'),
    'src/main.ts': "import { run } from './container.js';\nconsole.log(JSON.stringify(run()));\n",
  });
  for (const library of ['tsyringe', 'inversify', 'reflect-metadata']) {
    symlinkSync(realpathSync(path.join(REPO, 'node_modules', library)), path.join(directory, 'node_modules', library), 'dir');
  }
  const built = build(directory);
  expect(built.status, `build\n${built.stdout}\n${built.stderr}`).toBe(0);
  const ran = spawnSync(process.execPath, ['dist/main.js'], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
  expect(ran.status, `node dist/main.js\n${ran.stderr}`).toBe(0);
  expect(JSON.parse(ran.stdout)).toEqual(answer);
});

// Contract name: a stack trace names the original line (fixture packages/cli/tests/fixtures/build-sourcemap/)
it('build compiles an ESM project of several files, partial and parents included, and it runs', { timeout: SLOW }, () => {
  const directory = application({ ...ESM_PROJECT, 'tsconfig.json': JSON.stringify({ compilerOptions: ESM_OPTIONS, include: ['src'] }) });
  const built = build(directory);
  expect(`${built.status}\n${built.stderr}`).toBe('0\n');

  const ran = spawnSync(process.execPath, ['dist/main.js'], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
  expect(ran.stdout + ran.stderr).toBe(ESM_OUTPUT);
});

it('a stack trace names the original line', { timeout: SLOW }, () => {
  const directory = copyOf(SOURCEMAP_FIXTURE);
  const built = build(directory);
  expect(built.status, `build\n${built.stdout}\n${built.stderr}`).toBe(0);

  /** The line (1-based) of the throw in a file, and the first frame of the stack the built program prints. */
  const lineOf = (file: string, needle: string): number => readFileSync(file, 'utf8').split('\n').findIndex((line) => line.includes(needle)) + 1;
  const firstFrame = (which: string): { file: string; line: number } => {
    const ran = spawnSync(process.execPath, ['--enable-source-maps', 'dist/main.js', which], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
    const frame = /^\s+at (?:.*? \()?(.+?):(\d+):\d+\)?$/m.exec(ran.stderr);
    if (frame === null) throw new Error(`no frame in the stderr of "${which}":\n${ran.stderr}`);
    return { file: frame[1] ?? '', line: Number(frame[2]) };
  };

  // A file the build edits above the throw: the first frame is the original line, not the line of the overlay the compiler read.
  const edited = firstFrame('container');
  const originalEdited = lineOf(path.join(directory, 'src/container.ts'), "throw new Error('container boom')");
  expect(path.relative(directory, edited.file).split(path.sep).join('/'), 'edited: file').toBe('src/container.ts');
  expect(edited.line, 'edited: line').toBe(originalEdited);
  const emitted = lineOf(path.join(directory, 'dist/container.js'), "container boom");
  expect(emitted, 'the generated line is not the original one: the map has work to do').not.toBe(originalEdited);

  // A file with no edit: the same, with nothing to compose.
  const plain = firstFrame('plain');
  expect(path.relative(directory, plain.file).split(path.sep).join('/'), 'plain: file').toBe('src/plain.ts');
  expect(plain.line, 'plain: line').toBe(lineOf(path.join(directory, 'src/plain.ts'), "throw new Error('plain boom')"));
});

/**
 * Preloaded in the CLI: it kills the process that is asked to emit, as the request leaves, and writes which processes were
 * started and which one was killed. Only the session emits: the shared process of the binding is the first one started.
 */
const KILL_AT_EMIT = `
import childProcess from 'node:child_process';
import fs from 'node:fs';

const report = { spawned: [], killed: null };
const owners = new Map();
const save = () => fs.writeFileSync(process.env.KILL_REPORT, JSON.stringify(report));
const spawn = childProcess.spawn;
childProcess.spawn = (...args) => {
  const child = spawn(...args);
  report.spawned.push(child.pid);
  owners.set(child.stdin?._handle?.fd, child.pid);
  save();
  return child;
};
const writeSync = fs.writeSync;
fs.writeSync = (fd, data, ...rest) => {
  const pid = owners.get(fd);
  const [offset = 0, length = data.length] = rest;
  if (report.killed === null && pid !== undefined && Buffer.isBuffer(data) && data.subarray(offset, offset + length).includes('emitToString')) {
    report.killed = pid;
    save();
    process.kill(pid, 'SIGKILL');
  }
  return writeSync(fd, data, ...rest);
};
`;

// The preload finds the pipe of a process by its file descriptor, which the named pipe of Windows does not give.
it.skipIf(process.platform === 'win32')('build with a killed compiler prints one message', { timeout: SLOW }, () => {
  const directory = copyOf(SETUP_TSC);
  const preload = path.join(directory, 'kill-at-emit.mjs');
  const report = path.join(directory, 'killed.json');
  writeFileSync(preload, KILL_AT_EMIT);
  const built = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, cliEntry, 'build'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: ENDS_BEFORE,
    env: { ...process.env, KILL_REPORT: report },
  });

  const { spawned, killed } = JSON.parse(readFileSync(report, 'utf8')) as { spawned: number[]; killed: number | null };
  expect({ processes: spawned.length, killedTheSession: killed === spawned[1] }).toEqual({ processes: 2, killedTheSession: true });
  expect(built.stderr.trimEnd().split('\n'), 'one message, no stack').toEqual([
    expect.stringMatching(/^❌ The compiler process failed in session\.emit: /),
  ]);
  expect(built.status, 'exit code').toBe(1);
  expect(filesUnder(path.join(directory, 'dist')), 'no file written').toEqual([]);
  for (const pid of spawned) expect(() => process.kill(pid, 0), `compiler process ${pid} is gone`).toThrow();
});

it('build with one and two missing dependencies prints the report and writes no file', { timeout: SLOW }, () => {
  const one = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    '',
    'export class Missing {}',
    '',
    'export class Service {',
    '  constructor(public readonly dependency: Missing) {}',
    '}',
    '',
    'export const container = defineBuilderConfig({',
    '  injections: [{ token: Service }],',
    '});',
    '',
  ].join('\n');
  const two = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    '',
    'export class MissingOne {}',
    'export class MissingTwo {}',
    '',
    'export class ServiceOne {',
    '  constructor(public readonly dependency: MissingOne) {}',
    '}',
    '',
    'export class ServiceTwo {',
    '  constructor(public readonly dependency: MissingTwo) {}',
    '}',
    '',
    'export const container = defineBuilderConfig({',
    '  injections: [{ token: ServiceOne }, { token: ServiceTwo }],',
    '});',
    '',
  ].join('\n');
  for (const { label, source, errors } of [{ label: 'one', source: one, errors: 1 }, { label: 'two', source: two, errors: 2 }]) {
    const directory = application({ 'tsconfig.json': tsconfig(), 'src/app.ts': source });
    const built = build(directory);
    // The report is the one of `neosyringe-check` with no argument on the same project.
    const checked = build(directory, []);
    expect(built.status, `${label}: exit code`).toBe(1);
    expect(built.stderr, `${label}: the report of the check`).toBe(checked.stderr);
    expect(built.stderr, `${label}: the header`).toContain(`❌ Validation failed — ${errors} error(s) found:`);
    expect(built.stderr.match(/NEO_MISSING_PROVIDER/g)?.length, `${label}: NEO_MISSING_PROVIDER count`).toBe(errors);
    expect(built.stderr, `${label}: position`).toMatch(/src\/app\.ts:\d+:\d+ error NEO_MISSING_PROVIDER/);
    expect(filesUnder(path.join(directory, 'dist')), `${label}: outDir holds no file`).toEqual([]);
  }
});

it('a type error follows noEmitOnError', { timeout: SLOW }, () => {
  const source = [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    '',
    'export class Service {',
    '  run(): number {',
    '    return 1;',
    '  }',
    '}',
    '',
    'export const container = defineBuilderConfig({',
    '  injections: [{ token: Service }],',
    '});',
    '',
    "export const wrong: number = 'not a number';",
    '',
  ].join('\n');
  for (const { label, options, written } of [
    { label: 'noEmitOnError true', options: { noEmitOnError: true }, written: false },
    { label: 'noEmitOnError false', options: { noEmitOnError: false }, written: true },
    { label: 'noEmitOnError absent', options: {}, written: true },
  ]) {
    const directory = application({ 'tsconfig.json': tsconfig(options), 'src/app.ts': source });
    const built = build(directory);
    expect(built.status, `${label}: exit code`).toBe(1);
    expect(built.stderr, `${label}: the type error is reported`).toContain('TS2322');
    expect(built.stderr, `${label}: ... with its file`).toContain('src/app.ts');
    expect(filesUnder(path.join(directory, 'dist')), `${label}: files written`).toEqual(written ? ['app.js'] : []);
  }
});

// ---------------------------------------------------------------- library-typed tokens and computed markers on 7.1.2 (#386)

// The ids are those of 5.9.3. `build` is 7.1 only: the workspace TypeScript gives its ids through the tokens manifest.

const MARKERS = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';";
/** What a user never reads: the text of a crash of the analysis. */
const INTERNAL_ERROR = /Unexpected error|analysis failed|TSContext|Reflect\.get/;

/** An application the tokens manifest can read: its `package.json` and the declarations its declaration emit would write. */
function manifestProject(files: Record<string, string>, declarations: Record<string, string>, options: Record<string, unknown> = {}): string {
  return application({
    'package.json': JSON.stringify({ name: 'library-typed', version: '1.0.0' }),
    'tsconfig.json': tsconfig({ declaration: true, declarationDir: 'types', ...options }),
    ...files,
    ...Object.fromEntries(Object.entries(declarations).map(([name, text]) => [`types/${name}`, text])),
  });
}

/** `src/app.ts`: one binding of `token` to `provider`, resolved and printed. */
function resolving(token: string, provider: string, printed: string): string {
  return [
    MARKERS,
    provider,
    'const container = defineBuilderConfig({',
    `  injections: [{ token: useInterface<${token}>(), provider: Provider }],`,
    '});',
    `console.log(${printed.replace('$', `container.resolve(useInterface<${token}>())`)});`,
    '',
  ].join('\n');
}

const DOM_APP = resolving('EventTarget', 'class Provider extends EventTarget {}', '$ instanceof Provider');
const DATE_APP = resolving(
  'Repo<Date>',
  'export interface Repo<T> { get(): T; }\nclass Provider implements Repo<Date> { get(): Date { return new Date(0); } }',
  '$.get().getTime()',
);

/** A type of a project file that is named like a library file, with and without the directive of the library files. */
const FOO_DECLARATION = 'export interface Foo {\n  foo(): string;\n}\n';
const NO_DEFAULT_LIB = '/// <reference no-default-lib="true"/>\n';
const FOO_BINDING = [
  "import type { Foo } from './lib.app';",
  "class FooProvider implements Foo { foo(): string { return 'foo'; } }",
  'const foos = defineBuilderConfig({ injections: [{ token: useInterface<Foo>(), provider: FooProvider }] });',
];

function namedLikeALibrary(directive: string): string {
  return manifestProject(
    {
      'src/lib.app.d.ts': `${directive}${FOO_DECLARATION}`,
      'src/app.ts': [MARKERS, ...FOO_BINDING, ''].join('\n'),
      'src/tokens.ts': "import { useInterface } from '@djodjonx/neosyringe';\nimport type { Foo } from './lib.app';\nexport const FOO = useInterface<Foo>();\n",
    },
    { 'lib.app.d.ts': FOO_DECLARATION, 'tokens.d.ts': 'export declare const FOO: string;\n' },
  );
}

const LIBRARY_TOKENS = [
  "import { useInterface } from '@djodjonx/neosyringe';",
  'export interface Repo<T> { get(): T; }',
  'export const EVENTS = useInterface<EventTarget>();',
  'export const DATES = useInterface<Repo<Date>>();',
  '',
].join('\n');
const LIBRARY_DECLARATIONS = 'export interface Repo<T> { get(): T; }\nexport declare const EVENTS: string;\nexport declare const DATES: string;\n';

function libraryTyped(): string {
  return manifestProject(
    { 'src/tokens.ts': LIBRARY_TOKENS, 'src/app.ts': DOM_APP },
    { 'tokens.d.ts': LIBRARY_DECLARATIONS },
  );
}

/** A DOM library replaced by `node_modules/@typescript/lib-dom`, beside a project file named like a library file. */
function replacedDom(): string {
  return manifestProject(
    {
      'node_modules/@typescript/lib-dom/package.json': JSON.stringify({ name: '@typescript/lib-dom', version: '1.0.0' }),
      'node_modules/@typescript/lib-dom/index.d.ts': [
        'interface EventTarget { replaced(): void; }',
        'interface Console { log(message: unknown): void; }',
        'declare var console: Console;',
        '',
      ].join('\n'),
      'src/lib.app.d.ts': FOO_DECLARATION,
      'src/app.ts': [
        MARKERS,
        ...FOO_BINDING,
        'class Provider implements EventTarget { replaced(): void {} }',
        'const container = defineBuilderConfig({ injections: [{ token: useInterface<EventTarget>(), provider: Provider }] });',
        'console.log(container.resolve(useInterface<EventTarget>()) instanceof Provider);',
        '',
      ].join('\n'),
      'src/tokens.ts': [
        "import { useInterface } from '@djodjonx/neosyringe';",
        "import type { Foo } from './lib.app';",
        'export const FOO = useInterface<Foo>();',
        'export const EVENTS = useInterface<EventTarget>();',
        '',
      ].join('\n'),
    },
    { 'lib.app.d.ts': FOO_DECLARATION, 'tokens.d.ts': 'export declare const FOO: string;\nexport declare const EVENTS: string;\n' },
    { libReplacement: true, lib: ['ES2022', 'DOM'] },
  );
}

const COMPUTED_APP = [
  "import * as neo from '@djodjonx/neosyringe';",
  "const key = 'defineBuilderConfig' as const;",
  'export class Service {}',
  'export const container = neo[key]({ injections: [{ token: Service }] });',
  '',
].join('\n');

const MANIFEST_FILE = ['--tokens-manifest', 'library-typed.json', '--contract-version', 'contract-seven'];

/** The text of the manifest of `directory` on 7.1.2, or what the command printed when it wrote none. */
function manifestOnSeven(directory: string): string {
  const ran = build(directory, MANIFEST_FILE);
  const file = path.join(directory, 'library-typed.json');
  return existsSync(file) ? normalize(readFileSync(file, 'utf8')) : `${ran.stdout}${ran.stderr}`;
}

/**
 * The text of the manifest of `directory` on the workspace TypeScript, by the built CLI in its own process: the classic compiler
 * resolves a replaced library from the first directory a process analysed.
 */
function manifestOnWorkspace(directory: string): string {
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-library-')));
  projects.push(scratch);
  const target = path.join(scratch, 'manifest.json');
  const ran = spawnSync(
    process.execPath,
    [path.join(REPO, 'packages/cli/dist/index.mjs'), '--tokens-manifest', target, '--contract-version', 'contract-seven'],
    { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE },
  );
  return existsSync(target) ? normalize(readFileSync(target, 'utf8')) : `${ran.stdout}${ran.stderr}`;
}

/** `build` on 7.1.2, then the built program: what it prints and the token ids of its container. */
function buildAndRun(directory: string): { status: number | null; report: string; printed: string; ids: string[] } {
  const built = build(directory);
  const file = path.join(directory, 'dist/app.js');
  const code = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const ran = code === '' ? undefined : spawnSync(process.execPath, ['dist/app.js'], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
  return {
    status: built.status,
    report: `${built.stdout}${built.stderr}`,
    printed: ran === undefined ? '' : `${ran.stdout}${ran.stderr}`,
    ids: [...new Set(code.match(/\b(?:EventTarget|Foo|Repo)_[0-9a-f]{8}\b/g) ?? [])].sort(),
  };
}

it('build compiles a DOM token on 7.1.2', { timeout: SLOW }, () => {
  const built = buildAndRun(application({ 'tsconfig.json': tsconfig(), 'src/app.ts': DOM_APP }));
  expect(built.status, built.report).toBe(0);
  expect(built.printed).toBe('true\n');
});

it('build compiles a Repo<Date> token on 7.1.2', { timeout: SLOW }, () => {
  const built = buildAndRun(application({ 'tsconfig.json': tsconfig(), 'src/app.ts': DATE_APP }));
  expect(built.status, built.report).toBe(0);
  expect(built.printed).toBe('0\n');
});

it('a library-named project file keeps its id', { timeout: SLOW }, () => {
  for (const [label, directive] of [['without the directive', ''], ['with no-default-lib', NO_DEFAULT_LIB]] as const) {
    const directory = namedLikeALibrary(directive);
    const built = buildAndRun(directory);
    expect(built.status, `${label}\n${built.report}`).toBe(0);
    expect(built.ids, `${label}: 7.1.2`).toEqual(['Foo_90641871']);
    expect(manifestOnWorkspace(directory), `${label}: workspace`).toContain('"runtimeKey": "Foo_90641871"');
  }
});

it('library-typed manifest equals 5.9.3', { timeout: SLOW }, () => {
  const directory = libraryTyped();
  const workspace = manifestOnWorkspace(directory);
  expect(workspace).toContain('"runtimeKey": "EventTarget_e486f750"');
  expect(workspace).toContain('"runtimeKey": "Repo_d8b641ad"');
  expect(manifestOnSeven(directory)).toBe(workspace);
});

it('build locates a computed marker on 7.1.2', { timeout: SLOW }, () => {
  const directory = application({ 'tsconfig.json': tsconfig(), 'src/app.ts': COMPUTED_APP });
  const built = build(directory);
  expect(built.stderr).toContain(
    `NEO_CONFIG_UNSUPPORTED: non-analysable config form at ${directory.split(path.sep).join('/')}/src/app.ts:4:26.`,
  );
  expect(built.status).toBe(1);
  expect(filesUnder(path.join(directory, 'dist'))).toEqual([]);
});

it('no internal error is printed on 7.1.2', { timeout: SLOW }, () => {
  const cases: ReadonlyArray<readonly [string, string, string[]]> = [
    ['DOM token', application({ 'tsconfig.json': tsconfig(), 'src/app.ts': DOM_APP }), ['build']],
    ['Repo<Date> token', application({ 'tsconfig.json': tsconfig(), 'src/app.ts': DATE_APP }), ['build']],
    ['library-named file', namedLikeALibrary(''), ['build']],
    ['library-named file with no-default-lib', namedLikeALibrary(NO_DEFAULT_LIB), ['build']],
    ['replaced DOM library', replacedDom(), ['build']],
    ['library-typed manifest', libraryTyped(), MANIFEST_FILE],
    ['computed marker', application({ 'tsconfig.json': tsconfig(), 'src/app.ts': COMPUTED_APP }), ['build']],
    ['computed marker, check', application({ 'tsconfig.json': tsconfig(), 'src/app.ts': COMPUTED_APP }), []],
  ];
  for (const [label, directory, argv] of cases) {
    const ran = build(directory, argv);
    expect(`${ran.stdout}${ran.stderr}`, label).not.toMatch(INTERNAL_ERROR);
  }
});

it('a replaced DOM library keeps its pkg token id', { timeout: SLOW }, () => {
  const directory = replacedDom();
  const workspace = manifestOnWorkspace(directory);
  expect(workspace).toContain('"runtimeKey": "EventTarget_d2de2f3c"');
  expect(workspace).toContain('"runtimeKey": "Foo_90641871"');
  const built = buildAndRun(directory);
  expect(built.status, built.report).toBe(0);
  expect(built.ids).toEqual(['EventTarget_d2de2f3c', 'Foo_90641871']);
  expect(built.printed).toBe('true\n');
  expect(manifestOnSeven(directory)).toBe(workspace);
});

// ---------------------------------------------------------------- compiler processes are reaped when `run` returns (#394)

/**
 * Calls `run(argv)` of the built CLI in a process of its own and probes every compiler process it started, with no turn of the event
 * loop between the return of `run` and the probe: a process that was only killed is not reaped yet, and still answers a signal 0.
 * The first process told to end ends last, after the others have exited: a wait for the others alone does not cover it.
 */
const DRIVER = [
  "import { createRequire } from 'node:module';",
  "const childProcess = createRequire(import.meta.url)('node:child_process');",
  'const spawn = childProcess.spawn;',
  'const pids = [];',
  'const children = [];',
  'let held;',
  'const over = (child) => child.exitCode !== null || child.signalCode !== null;',
  'const release = () => { if (held && children.every((child) => child === held.child || over(child))) held.kill(); };',
  'childProcess.spawn = (...args) => {',
  '  const child = spawn(...args);',
  "  if (!args[1].includes('--api')) return child;",
  '  pids.push(child.pid);',
  '  children.push(child);',
  '  const kill = child.kill.bind(child);',
  '  const destroy = child.stdin?.destroy.bind(child.stdin);',
  '  if (child.stdin) child.stdin.destroy = () => { held ??= { child, kill }; return held.child === child ? child.stdin : destroy(); };',
  '  child.kill = (signal) => { held ??= { child, kill }; if (held.child !== child) return kill(signal); release(); return true; };',
  "  child.on('exit', release);",
  '  return child;',
  '};',
  'const [entry, argv] = process.argv.slice(2);',
  'const { run } = await import(entry);',
  'const code = await run(JSON.parse(argv));',
  'const alive = pids.filter((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });',
  "process.stdout.write(`\\nREAPED ${JSON.stringify({ code, spawned: pids.length, alive: alive.length })}\\n`);",
  '',
].join('\n');

interface Ending {
  label: string;
  directory: string;
  argv: string[];
  code: number;
  /** A part of the output: the case reached the path its label names. */
  says: string;
  /** The compiler processes the command starts at least. */
  processes?: number;
}

function expectReaped({ label, directory, argv, code, says, processes = 1 }: Ending): void {
  const driver = path.join(sandbox, 'reaped-driver.mjs');
  writeFileSync(driver, DRIVER);
  const ran = spawnSync(process.execPath, [driver, pathToFileURL(cliEntry).href, JSON.stringify(argv)], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
  const output = `${ran.stdout}${ran.stderr}`;
  expect(output, label).toContain(says);
  const line = /^REAPED (.*)$/m.exec(ran.stdout)?.[1];
  expect(line, `${label}: \`run\` returned\n${output}`).toBeDefined();
  const result = JSON.parse(line ?? '{}') as { code: number; spawned: number; alive: number };
  expect(result.code, `${label}: exit code\n${output}`).toBe(code);
  expect(result.spawned, `${label}: compiler processes started`).toBeGreaterThanOrEqual(processes);
  expect(result.alive, `${label}: compiler processes not reaped`).toBe(0);
}

const ONE_SERVICE = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Service {}',
  'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  '',
].join('\n');

const PLAIN_LIST = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Service {}',
  'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  'container.resolveAll(Service);',
  '',
].join('\n');

const ONE_MISSING = [
  "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
  'export class Missing {}',
  'export class Service { constructor(public readonly dependency: Missing) {} }',
  'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
  '',
].join('\n');

/** A tsconfig the compiler reads with an error. */
const WRONG_TARGET = { 'tsconfig.json': tsconfig({ target: 'none-such' }), 'src/app.ts': ONE_SERVICE };
/** A tsconfig that includes no file: it only references another. */
const NO_FILE = { 'tsconfig.json': JSON.stringify({ files: [], references: [{ path: './sub' }] }), 'sub/tsconfig.json': '{}' };

it('check has reaped its compiler process when it returns, on success and on failure', { timeout: SLOW }, () => {
  const argv: string[] = [];
  expectReaped({ label: 'success', directory: PROJECTS.clean, argv, code: 0, says: 'Validation passed' });
  expectReaped({ label: 'container error', directory: PROJECTS.error, argv, code: 1, says: 'NEO_MISSING_PROVIDER' });
  expectReaped({ label: 'tsconfig parse error', directory: application(WRONG_TARGET), argv, code: 1, says: 'TypeScript config errors' });
  expectReaped({ label: 'no file', directory: application(NO_FILE), argv, code: 1, says: 'includes no file' });
});

it('build has reaped its compiler processes when it returns, on success and on failure', { timeout: SLOW }, () => {
  const argv = ['build'];
  const of = (source: string): string => application({ 'tsconfig.json': tsconfig(), 'src/app.ts': source });
  expectReaped({ label: 'success', directory: of(ONE_SERVICE), argv, code: 0, says: 'Validation passed', processes: 2 });
  expectReaped({ label: 'container error', directory: of(ONE_MISSING), argv, code: 1, says: 'NEO_MISSING_PROVIDER', processes: 2 });
  expectReaped({ label: 'tsconfig parse error', directory: application(WRONG_TARGET), argv, code: 1, says: 'TypeScript config errors' });
  expectReaped({ label: 'no file', directory: application(NO_FILE), argv, code: 1, says: 'includes no file' });
});

it('doctor and the tokens manifest have reaped their compiler processes when they return', { timeout: SLOW }, () => {
  const environment = doctorEnvironment('ok');
  projects.push(environment);
  expectReaped({ label: 'doctor', directory: environment, argv: ['doctor'], code: 0, says: 'tsconfig.json is read' });
  writeFileSync(path.join(environment, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'none-such' }, include: ['src'] }));
  expectReaped({ label: 'doctor, tsconfig parse error', directory: environment, argv: ['doctor'], code: 1, says: 'tsconfig.json has 1 error(s)' });

  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-reaped-')));
  projects.push(scratch);
  const argv = ['--tokens-manifest', path.join(scratch, 'manifest.json'), '--contract-version', 'contract-seven'];
  expectReaped({ label: 'tokens manifest', directory: TOKEN_PROJECT, argv, code: 0, says: 'tokens manifest written to' });
  expectReaped({ label: 'stale token', directory: TOKEN_STALE_PROJECT, argv, code: 1, says: 'per-file declaration emit required' });
});

it('doctor on deno.json', { timeout: SLOW }, () => {
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), 'cli-on-ts71-deno-')));
  try {
    writeFileSync(path.join(directory, 'deno.json'), '{ "imports": {} }');
    writeFileSync(path.join(directory, 'main.ts'), 'export const main = 1;\n');
    for (const argv of [['doctor'], ['doctor', '--project', 'deno.json']]) {
      const ran = onSeven(directory, argv);
      expect(ran.stdout, argv.join(' ')).toMatch(/^ERROR\s+tsconfig:.*deno\.json.*TypeScript 5\.9 or 6\.0/m);
      expect(ran.exitCode, argv.join(' ')).toBe(1);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it('build on 7.1.2 refuses a plain resolveAll', { timeout: SLOW }, () => {
  const directory = application({ 'tsconfig.json': tsconfig(), 'src/app.ts': PLAIN_LIST });
  const built = build(directory);
  expect(built.status, `build\n${built.stdout}\n${built.stderr}`).toBe(1);
  expect(`${built.stdout}${built.stderr}`).toContain("NEO_MULTI_REQUIRES_RESOLVE_ALL: 'Service' is registered without multi: true; the list is empty");
  expect(filesUnder(path.join(directory, 'dist'))).toEqual([]);
});

// ---------------------------------------------------------------- the values of a scope (#579)

const SCOPED_CONTAINER = `import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';

export interface Req { id: string }
export interface Env { name: string }
export class Handler {
  constructor(readonly req: Req) {}
  run(): string { return this.req.id; }
}
export class Plugin {}
export const requests = defineBuilderConfig({
  name: 'Requests',
  scopeInputs: [useInterface<Req>(), useInterface<Env>()],
  injections: [{ token: Handler }, { token: Plugin, multi: true }],
});
export const req = useInterface<Req>();
export const env = useInterface<Env>();
export const aReq = { token: req, useValue: { id: 'a' } };
export const anEnv = { token: env, useValue: { name: 'test' } };
`;
const SCOPED_IMPORTS = "import { aReq, anEnv, env, Handler, Plugin, req, requests } from './container.js';\n";
const RIGHT_SCOPE = 'requests.createScope({ values: [aReq, anEnv] })';
const WRONG_SCOPE = 'requests.createScope({ values: [{ token: req, useValue: { userId: 1 } }, anEnv] })';
const SCOPED_PACKAGE = JSON.stringify({ name: 'scoped', private: true, type: 'module' });

/** The first line of each error `tsc` of 7.1.2 alone prints for the source, as `file:line:column: error TS1: text`. */
function sevenAlone(directory: string): string[] {
  const ran = spawnSync(process.execPath, [path.join(NATIVE_PACKAGE, 'bin/tsc'), '-p', '.', '--noEmit', '--pretty', 'false'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: ENDS_BEFORE,
  });
  return [...ran.stdout.matchAll(/^(.+?)\((\d+),(\d+)\): (error TS\d+: .*?)\r?$/gm)]
    .map(([, file, line, column, rest]) => `${file}:${line}:${column}: ${rest}`)
    .sort();
}

/** The errors of a build that name a place in the source, the `[NeoSyringe]` ones left out. */
const placedErrors = (stderr: string): string[] => stderr.split(/\r?\n/).filter((line) => /^src\/.+: error TS\d+: /.test(line)).sort();

it('build refuses the wrong scope calls on 7.1.2 at the source position', { timeout: SLOW }, () => {
  const wrong = [
    WRONG_SCOPE,
    'requests.createScope({ values: [] })',
    'requests.createScope({ values: [aReq] })',
    'requests.resolve(Handler)',
    'requests.resolveAll(Plugin)',
    'requests.resolveMany([Handler])',
    'requests.initialize()',
    '<X extends Template>(template: X) => template.createScope({ values: [] })',
    '(template: Held) => template.createScope({ values: [] })',
  ];
  const directory = application({
    'package.json': SCOPED_PACKAGE,
    'tsconfig.json': tsconfig(),
    'src/container.ts': `${SCOPED_CONTAINER}export const inContainer = () => requests.createScope();\n`,
    'src/wrong.ts': `${SCOPED_IMPORTS}export const used = [req, env, anEnv];\n${wrong.map((call, index) => `export const call${index} = () => ${call};\n`).join('')}type Template = typeof requests;\ninterface Held extends Template {}\n`,
  });
  const alone = sevenAlone(directory);
  expect(alone.map((line) => line.split(':').slice(0, 2).join(':')), 'the calls the compiler alone refuses')
    .toEqual([`src/container.ts:${SCOPED_CONTAINER.split('\n').length}`, ...wrong.map((_, index) => `src/wrong.ts:${index + 3}`)].sort());

  const built = build(directory);
  expect(built.status, `build\n${built.stdout}\n${built.stderr}`).toBe(1);
  expect(placedErrors(built.stderr), built.stderr).toEqual(alone);
  expect(built.stderr).toContain('userId');
  expect(filesUnder(path.join(directory, 'dist')), 'no file written').toEqual([]);
});

it('build on 7.1.2 runs a right scope and honours only a used expected error', { timeout: SLOW }, () => {
  const files = {
    'package.json': SCOPED_PACKAGE,
    'src/container.ts': `${SCOPED_CONTAINER}export const inContainer = () =>
  // @ts-expect-error the value is wrong on purpose
  ${WRONG_SCOPE};
`,
    'src/main.ts': `${SCOPED_IMPORTS}// @ts-expect-error the value is wrong on purpose
${WRONG_SCOPE};
console.log(${RIGHT_SCOPE}.resolve(Handler).run(), typeof env, '// @ts-expect-error');
export const template = () => {
  /* @ts-expect-error a template does not resolve */
  return requests.resolve(Handler);
};
`,
    // A file the build writes nothing into: it only reads the container.
    'src/consumer.ts': `${SCOPED_IMPORTS}export const used = [req, env, aReq, Handler, Plugin];
export const inside = () => requests.createScope({
  // @ts-expect-error the value is wrong on purpose
  values: [{ token: req, useValue: { userId: 1 } }, anEnv],
});
`,
  };
  const stale = `${SCOPED_IMPORTS}export const used = [req, env, anEnv, aReq, Handler, Plugin];
// @ts-expect-error this call is right
export const right = () => ${RIGHT_SCOPE};
// @ts-expect-error nothing is wrong here
export const other = 1;
`;
  for (const options of [{}, { noEmitOnError: true }]) {
    const label = JSON.stringify(options);
    const directory = application({ ...files, 'tsconfig.json': tsconfig(options) });
    const built = build(directory);
    expect(`${built.status}\n${built.stderr}`, label).toBe('0\n');
    const ran = spawnSync(process.execPath, ['dist/main.js'], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
    expect(ran.stdout + ran.stderr, label).toBe('a string // @ts-expect-error\n');

    const refused = build(application({ ...files, 'src/stale.ts': stale, 'tsconfig.json': tsconfig(options) }));
    expect(refused.status, `${label}\n${refused.stderr}`).toBe(1);
    expect(placedErrors(refused.stderr).map((line) => line.split(':').slice(0, 2).join(':') + line.split(': ')[1]), label)
      .toEqual(['src/stale.ts:3error TS2578', 'src/stale.ts:5error TS2578']);
  }
});

// ---------------------------------------------------------------- the positions of a type error in a file `build` rewrote (#592)

const POSITION_HEAD = `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export interface Port { n: number }
export class Db {}
declare function num(n: number): void;
export const used: unknown = [definePartialConfig, useInterface];
`;

const POSITIONS: Record<string, Record<string, string>> = {
  'above, under and in token calls': {
    'src/around.ts': `${POSITION_HEAD}export const above: number = 'above';
export const container = defineBuilderConfig({
  injections: [{ token: Db }],
});
export const port: number = "3000";
export function quote(): void { num("x"); }
export function bracket(): void { num( [1]); }
export function brace(): void { num( {}); }
export function call(): void { num(useInterface<Port>()); }
`,
    'src/tokens.ts': `import { useInterface } from '@djodjonx/neosyringe';
export interface Clock { now(): number }
declare function num(n: number): void;
export function call(): void { num(useInterface<Clock>()); }
export const after: number = 'after';
`,
  },
  'in a factory': {
    'src/main.ts': `${POSITION_HEAD}export const container = defineBuilderConfig({
  injections: [{
    token: Db,
    useFactory: true,
    dependencies: [],
    provider: () => {
      const count: number = 'one';
      num(useInterface<Port>()); num("two"); num(count);
      return new Db();
    },
  }],
});
`,
  },
  'in a partial of another file': {
    'src/partial.ts': `import { definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export class Db {}
export interface Port { n: number }
export const LIMIT = 'ten';
export declare function num(n: number): void;
export const part = definePartialConfig({
  injections: [{
    token: Db,
    useFactory: true,
    dependencies: [],
    provider: () => {
      num(LIMIT);
      num(useInterface<Port>());
      const count: number = 'one';
      num(count);
      return new Db();
    },
  }],
});
`,
    'src/main.ts': `import { defineBuilderConfig } from '@djodjonx/neosyringe';
import { part } from './partial.js';
export const container = defineBuilderConfig({ name: 'Extended', extends: [part], injections: [] });
export const port: number = "3000";
`,
  },
  'CRLF, non-ASCII and two containers': {
    'src/main.ts': `${POSITION_HEAD}// é € 😀 before every error
export const first = defineBuilderConfig({
  name: 'First',
  injections: [{ token: Db }],
});
export const text = 'é€😀'; export const between: number = text;
export class Other {}
export const second = defineBuilderConfig({
  name: 'Second',
  injections: [{ token: Other }],
});
export const last: number = 'é€😀';
`.replaceAll('\n', '\r\n'),
  },
};

/** `file:line:column: error TS1` of each error line, one per printed line. */
const placesOf = (lines: string[]): string[] => lines.map((line) => /^.+?: error TS\d+/.exec(line)?.[0] ?? line).sort();

function positionApplication(files: Record<string, string>, options: Record<string, unknown> = {}): string {
  return application({ 'package.json': SCOPED_PACKAGE, 'tsconfig.json': tsconfig(options), ...files });
}

it('build prints source positions', { timeout: SLOW }, () => {
  for (const [label, files] of Object.entries(POSITIONS)) {
    const directory = positionApplication(files);
    const expected = placesOf(sevenAlone(directory));
    expect(expected.length, `${label}: the errors of the compiler alone`).toBeGreaterThan(1);
    const built = build(directory);
    expect(placesOf(placedErrors(built.stderr)), `${label}\n${built.stderr}`).toEqual(expected);
    expect(built.status, label).toBe(1);
  }
});

it('build places generated code', { timeout: SLOW }, () => {
  const directory = positionApplication({
    'src/main.ts': `import { defineBuilderConfig, definePartialConfig, useInterface } from '@djodjonx/neosyringe';
export interface Log { log(): void }
export class Console implements Log { log(): void {} }
export class Service { constructor(readonly log: Log) {} }
export const used: unknown = [definePartialConfig];
export default defineBuilderConfig({
  injections: [{ token: useInterface<Log>(), provider: Console }, { token: Service }],
});
`,
  }, { noUnusedLocals: true, noUnusedParameters: true });
  expect(sevenAlone(directory)).toEqual([]);

  const built = build(directory);
  // The imports whose every use the build replaced are reported where they are written: they are no generated code.
  const generated = placedErrors(built.stderr).filter((line) => !line.startsWith('src/main.ts:1:'));

  expect(generated.length, built.stderr).toBeGreaterThan(0);
  for (const line of generated) {
    expect(line).toMatch(/^src\/main\.ts:6:16: error TS6133: /);
    expect(line.split('comes from the code generated for container default and has no line in the source'), line).toHaveLength(2);
  }
});
