import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Unknown arguments, equals forms and flags without a value exit 2 before analysis.
 * Runs the built binary (`packages/cli/dist/index.mjs`).
 */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const neosyringeTypes = path.join(repoRoot, 'packages/neosyringe/dist/index.d.mts');
const scratch: string[] = [];
// Each case spawns the built CLI, which loads TypeScript. These cases neared or exceeded Vitest's 5 s
// default under TypeScript 6 with the packages tested in parallel (CI run 47130680274,
// job "TypeScript 6 (Node 22)", `pnpm test`).
const TEST_TIMEOUT = 30_000;

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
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

/** Default tsconfig is valid. `tsconfig.build.json` names a container with a missing provider. */
function fixture(): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-usage-')));
  scratch.push(root);
  write(path.join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions, include: ['src'] }));
  write(path.join(root, 'tsconfig.build.json'), JSON.stringify({ compilerOptions, include: ['broken'] }));
  write(path.join(root, 'src/container.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class A {}',
    'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
    '',
  ].join('\n'));
  write(path.join(root, 'broken/container.ts'), [
    "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
    'export class Missing {}',
    'export class Service { constructor(public dep: Missing) {} }',
    'export const container = defineBuilderConfig({ injections: [{ token: Service }] });',
    '',
  ].join('\n'));
  return root;
}

function run(cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const ran = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
}

describe('neosyringe-check usage errors', { timeout: TEST_TIMEOUT }, () => {
  it('refuses --strict in json and text mode', () => {
    const root = fixture();
    const json = run(root, ['--json', '--strict']);
    expect(json.status).toBe(2);
    expect(JSON.parse(json.stdout).fatal).toContain('--strict');

    const text = run(root, ['--strict']);
    expect(text.status).toBe(2);
    expect(text.stderr).toContain('❌ unknown argument --strict.');
  });

  it('equals form on the fixture', () => {
    const ran = run(fixture(), ['--project=tsconfig.build.json']);
    expect(ran.status).toBe(2);
    expect(ran.stdout).not.toContain('Analyzing project');
    expect(ran.stderr).toContain('Write --project tsconfig.build.json');
  });

  it('T06-TQ8 neosyringe-check exits 1 on a missing token through typeof', () => {
    const root = fixture();
    write(path.join(root, 'src/container.ts'), [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'export class A {}',
      'export class B {}',
      'export const container = defineBuilderConfig({ injections: [{ token: A }] });',
      '',
    ].join('\n'));
    write(path.join(root, 'src/ok.ts'), [
      "import { container, A } from './container';",
      'export const registered = (c: typeof container) => c.resolve(A);',
      '',
    ].join('\n'));
    const clean = run(root, []);
    expect(clean.status).toBe(0);

    write(path.join(root, 'src/bad.ts'), [
      "import { container as main, B } from './container';",
      'export const missing = (c: typeof main) => c.resolve(B);',
      '',
    ].join('\n'));
    const ran = run(root, []);
    expect(ran.status).toBe(1);
    const output = ran.stdout + ran.stderr;
    expect(output).toMatch(/NEO_MISSING_PROVIDER: 'B' is not in container 'container'/);
    expect(output).toMatch(/bad\.ts:2:\d+/);
    expect(output).not.toContain('NEO_UNKNOWN_CONTAINER');
  });

  it('refuses one manifest option without the other before reading a project', () => {
    const root = fixture();
    const cases = [
      { args: ['--tokens-manifest', 'tokens.json'], missing: '--contract-version' },
      { args: ['--tokens-manifest', 'tokens.json', '--contract-version', ''], missing: '--contract-version' },
      { args: ['--contract-version', 'v1'], missing: '--tokens-manifest' },
      { args: ['--tokens-manifest', '', '--contract-version', 'v1'], missing: '--tokens-manifest' },
    ];
    for (const { args, missing } of cases) {
      const label = args.join(' ');
      // The project does not exist: exit 2 and not 1 says that none was read.
      const text = run(root, [...args, '-p', 'gone.json']);
      expect(text.status, label).toBe(2);
      expect(text.stdout, label).toBe('');
      expect(text.stderr, label).toContain(`needs ${missing}`);
      expect(text.stderr, label).toContain('--help');
      expect(text.stderr.split('--help'), `${label}: --help once`).toHaveLength(2);

      const json = run(root, ['--json', ...args]);
      expect(json.status, label).toBe(2);
      const { fatal } = JSON.parse(json.stdout) as { fatal: string };
      expect(fatal, label).toContain(`needs ${missing}`);
      expect(fatal, label).toContain('--help');

      // `--explain` ignores the manifest options.
      const explained = run(root, ['--explain', 'A', ...args]);
      expect(explained.status, `--explain A ${label}\n${explained.stderr}`).toBe(0);
    }
    expect(existsSync(path.join(root, 'tokens.json'))).toBe(false);
  });

  it('refuses --tokens-manifest at the end', () => {
    const ran = run(fixture(), ['--tokens-manifest']);
    expect(ran.status).toBe(2);
    expect(ran.stderr).toContain('--tokens-manifest needs a value.');
  });

  it('graph followed by -p keeps the default file', () => {
    const root = fixture();
    const ran = run(root, ['--graph', '-p', 'tsconfig.json']);
    expect(ran.status).toBe(0);
    expect(existsSync(path.join(root, 'neosyringe-graph.html'))).toBe(true);
    expect(existsSync(path.join(root, '-p'))).toBe(false);
  });
});
