import { execFile, spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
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
// A3 and A4 hold on the base: they are pins, run by the job `TypeScript 7.1`.
//
// The CLI is the built `dist/index.mjs`, copied with core and ui into a temporary `node_modules` whose `typescript` is the 7.1.2
// package of core (`typescript-native`). It resolves its compiler beside itself: it reads 7.1.2 there, whatever the workspace holds.
// Needs `pnpm build`. The stored files are those of host-cli-output.test.ts, written on the workspace TypeScript.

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
] as const;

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
    symlinkSync(realpathSync(path.join(REPO, 'packages/core/node_modules/typescript-native')), path.join(modules, 'typescript'), 'dir');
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
function onSeven(directory: string, argv: string[], afterRun?: () => void): Captured {
  const before = treeOf(directory);
  try {
    const result = spawnSync(process.execPath, [cliEntry, ...argv], { cwd: directory, encoding: 'utf8', timeout: ENDS_BEFORE });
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
        ['7.1.2', 'typescript-native', onSeven(directory, ['doctor', '--json'])],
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
  expect(resolved.version).toBe('7.1.2');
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
