import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Graph export exit codes and stream split. Runs the built binary
 * (`packages/cli/dist/index.mjs`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const guide = path.join(repoRoot, 'docs/tools/cli.md');
const scratch: string[] = [];
// Each case spawns the built CLI, which loads TypeScript. A6 starts several of
// those processes in one test and exceeded Vitest's 5 s default under Node 20
// coverage (CI run 47053178598, job "Test (Node 20)", `pnpm test:coverage`).
const TEST_TIMEOUT = 30_000;

const MERMAID_JSON = '--mermaid prints the diagram on stdout; it cannot be combined with --json.';

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/** `valid` drops the constructor dependency. Otherwise the graph is missing `Missing`. */
function project(valid: boolean): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-graph-')));
  scratch.push(root);
  write(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
      paths: { '@djodjonx/neosyringe': [neosyringeTypes] },
    },
    include: ['src'],
  }));
  const source = valid
    ? [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'export class Service {}',
      'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
      '',
    ]
    : [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'export class Missing {}',
      'export class Service { constructor(public dep: Missing) {} }',
      'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
      '',
    ];
  write(path.join(root, 'src/container.ts'), source.join('\n'));
  return root;
}

function run(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  // `NO_COLOR` is how these tests read the CLI. A set `FORCE_COLOR` makes Node
  // print a warning on stderr, which is not CLI output.
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  const ran = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

function has(bin: string): boolean {
  return spawnSync(bin, ['--version'], { encoding: 'utf8' }).status === 0;
}

const skipRecipe = process.platform === 'win32' || !has('bash') || !has('jq');

describe('graph exports', { timeout: TEST_TIMEOUT }, () => {
  it('A1 --mermaid on an invalid graph exits 1 with the diagram on stdout and the error on stderr', () => {
    const ran = run(project(false), ['--mermaid']);
    expect(ran.status).toBe(1);
    expect(ran.stdout.startsWith('## ')).toBe(true);
    expect(ran.stdout).not.toContain('Analyzing project');
    expect(ran.stderr).toContain('NEO_MISSING_PROVIDER');
  });

  it('A2 --mermaid on a valid graph appended to a file holds the diagram only', () => {
    const root = project(true);
    const out = path.join(root, 'diagram.md');
    const fd = openSync(out, 'w');
    let status: number | null = null;
    let stderr = '';
    try {
      const ran = spawnSync(process.execPath, [cli, '--mermaid'], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', fd, 'pipe'],
        env: { ...process.env, NO_COLOR: '1' },
      });
      status = ran.status;
      stderr = ran.stderr ?? '';
    } finally {
      closeSync(fd);
    }
    const file = readFileSync(out, 'utf8');
    expect(status).toBe(0);
    expect(file.split('\n')[0]?.startsWith('## ')).toBe(true);
    expect(file).not.toContain('Analyzing project');
    expect(file).not.toContain('Validating');
    expect(file).not.toContain('Validation passed');
    expect(stderr).toContain('Analyzing project');
    expect(stderr).toContain('Validation passed');
  });

  it.each([
    ['--json', '--mermaid'],
    ['--mermaid', '--json'],
  ])('A3 --json --mermaid is a usage error in either order (%s %s)', (first, second) => {
    const ran = run(project(false), [first, second]);
    expect(ran.status).toBe(2);
    expect(ran.stdout.trim().split('\n')).toHaveLength(1);
    expect(JSON.parse(ran.stdout).fatal).toBe(MERMAID_JSON);
    expect(JSON.parse(ran.stdout)).toEqual({
      schemaVersion: 1,
      ok: false,
      errorCount: 0,
      errors: [],
      fatal: MERMAID_JSON,
    });
    expect(ran.stderr).toBe('');
  });

  it('A4 --explain prints only the answer on stdout, found and absent', () => {
    const root = project(true);
    const found = run(root, ['--explain', 'Service']);
    const absent = run(root, ['--explain', 'Absent']);
    expect(found.status).toBe(0);
    expect(absent.status).toBe(1);
    expect(found.stdout).not.toContain('Analyzing project');
    expect(absent.stdout).not.toContain('Analyzing project');
    expect(found.stderr).toContain('Analyzing project');
    expect(absent.stderr).toContain('Analyzing project');
  });

  it.each([
    { rel: 'out/graph.html', prepare: false, valid: true },
    { rel: 'out/a/graph.html', prepare: false, valid: true },
    { rel: 'out/graph.html', prepare: true, valid: true },
    { rel: 'out/a/graph.html', prepare: false, valid: false },
  ])('A5 --graph creates missing folders ($rel, prepare=$prepare, valid=$valid)', ({ rel, prepare, valid }) => {
    const root = project(valid);
    if (prepare) mkdirSync(path.join(root, 'out'));
    const ran = run(root, ['--graph', rel]);
    expect(existsSync(path.join(root, rel))).toBe(true);
    expect(ran.status).toBe(valid ? 0 : 1);
    if (!valid) expect(ran.stderr).toContain('NEO_MISSING_PROVIDER');
  });

  it.skipIf(skipRecipe)('A6 the tools/cli recipe fails on an invalid graph under bash -e (skipped on Windows or without bash and jq)', () => {
    const text = readFileSync(guide, 'utf8');
    const block = [...text.matchAll(/```bash\n([\s\S]*?)```/g)].map((match) => match[1] ?? '').find((body) => body.includes('neosyringe-check --json >')) ?? '';
    expect(block).toContain('neosyringe-check --json >');
    const script = block.replaceAll('neosyringe-check', 'node "$NEO_CLI"');
    const recipe = (cwd: string) => spawnSync('bash', ['-e', '-c', script], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1', NEO_CLI: cli },
    });

    const invalidRoot = project(false);
    const invalidDirect = run(invalidRoot, ['--json']);
    const invalidMessage = JSON.parse(invalidDirect.stdout).errors[0].message as string;
    const invalid = recipe(invalidRoot);
    expect(invalid.status).toBe(1);
    expect(invalid.stdout).toContain(invalidMessage);

    const valid = recipe(project(true));
    expect(valid.status).toBe(0);

    const fatalRoot = project(true);
    write(path.join(fatalRoot, 'tsconfig.json'), '{');
    const fatalDirect = run(fatalRoot, ['--json']);
    const fatal = recipe(fatalRoot);
    expect(fatal.status).toBe(1);
    expect(fatal.stdout).toContain(JSON.parse(fatalDirect.stdout).fatal as string);
  });
});
