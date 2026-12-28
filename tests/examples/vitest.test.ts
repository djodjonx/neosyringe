import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { placeArchives } from '../ci/helpers/archives';

// Follows docs/guide/testing.md as a reader does: the files of examples/setup/vitest/ in one empty project, the
// @djodjonx/* dependencies replaced by the archives packed from this checkout, a real install, then the `test` script.
// It needs the network and the built packages (`pnpm build`): it runs as `pnpm test:examples`.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EXAMPLE = 'examples/setup/vitest';
const FILES = ['package.json', 'tsconfig.json', 'vitest.config.ts', 'container.ts', 'service.test.ts'] as const;
type File = (typeof FILES)[number];
const MINUTES = 10 * 60 * 1000;

const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'neosyringe-vitest-')));
const project = path.join(scratch, 'app');

/**
 * The environment of a reader's shell: no binary of this repository on PATH, nothing the running Vitest set (the test
 * API refuses NODE_ENV=production), and no colour in the output.
 */
function readerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: (process.env.PATH ?? '').split(path.delimiter).filter((entry) => !entry.startsWith(`${root}${path.sep}`)).join(path.delimiter),
    NODE_PATH: '',
    NO_COLOR: '1',
  };
  for (const name of ['NODE_ENV', 'TEST', 'VITEST', 'VITEST_MODE', 'VITEST_POOL_ID', 'VITEST_WORKER_ID', 'FORCE_COLOR']) delete env[name];
  return env;
}

interface Run {
  status: number | null;
  output: string;
}

function run(command: string, cwd = project): Run {
  const ran = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: readerEnv(), maxBuffer: 128 * 1024 * 1024 });
  return { status: ran.status, output: `${ran.error?.message ?? ''}\n${ran.stdout}\n${ran.stderr}`.slice(-8000) };
}

function read(file: string): string {
  return readFileSync(path.join(root, file), 'utf8');
}

/** One archive per public package of the checkout, by package name. */
function archivesOfCommit(): Record<string, string> {
  const dir = path.join(scratch, 'archives');
  mkdirSync(dir, { recursive: true });
  const manifests = readdirSync(path.join(root, 'packages')).flatMap((folder) => {
    const file = path.join(root, 'packages', folder, 'package.json');
    if (!existsSync(file)) return [];
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string; private?: boolean };
    return manifest.private === true ? [] : [{ folder, ...manifest }];
  });
  placeArchives(dir, process.env.NEOSYRINGE_CANDIDATE, root, manifests.map(({ folder }) => folder));
  return Object.fromEntries(manifests.map(({ name, version }) => [name, path.join(dir, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`)]));
}

let installed = false;

/** Creates the project and installs it, once for the file. */
function install(): void {
  for (const file of FILES) expect(existsSync(path.join(root, EXAMPLE, file)), `${EXAMPLE}/${file} exists`).toBe(true);
  if (installed) return;
  mkdirSync(project, { recursive: true });
  const packed = archivesOfCommit();
  const manifest = JSON.parse(read(`${EXAMPLE}/package.json`)) as Record<string, Record<string, string> | undefined>;
  for (const dependencies of [manifest.dependencies, manifest.devDependencies]) {
    for (const name of Object.keys(dependencies ?? {})) if (dependencies && packed[name]) dependencies[name] = `file:${packed[name]}`;
  }
  // Overrides: the @djodjonx/* packages the manifest does not name must come from the archives too, not from the registry.
  const overrides = Object.fromEntries(Object.entries(packed).map(([name, file]) => [name, `file:${file}`]));
  writeFileSync(path.join(project, 'package.json'), `${JSON.stringify({ ...manifest, pnpm: { overrides } }, null, 2)}\n`);
  const ran = run('pnpm install');
  expect(ran.status, ran.output).toBe(0);
  installed = true;
}

/** Runs the `test` script on the files of the example, with `removed` taken out of one of them. */
function test(change?: { file: File; removed: string }): Run {
  install();
  for (const file of FILES) if (file !== 'package.json') cpSync(path.join(root, EXAMPLE, file), path.join(project, file));
  if (change !== undefined) {
    const source = read(`${EXAMPLE}/${change.file}`);
    expect(source, `${change.file} holds what this run removes`).toContain(change.removed);
    writeFileSync(path.join(project, change.file), source.replace(change.removed, ''));
  }
  return run('pnpm test');
}

/**
 * The files the Testing page includes from the example. A name is what a reader sees: the one backticked file name on the
 * last line of text above the include, never the include path.
 */
function namedIncludes(markdown: string): { include: string; name: string | undefined }[] {
  const lines = markdown.split('\n');
  return lines.flatMap((line, index) => {
    const include = /^<<< @\/\.\.\/(examples\/setup\/vitest\/[\w.-]+)$/.exec(line)?.[1];
    if (include === undefined) return [];
    const above = lines.slice(0, index).reverse().find((text) => text.trim() !== '') ?? '';
    const names = [...above.matchAll(/`([\w-]+(?:\.[\w-]+)*\.(?:ts|json))`/g)].map((match) => match[1]);
    return [{ include, name: names.length === 1 ? names[0] : undefined }];
  });
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the Vitest example of the Testing page', () => {
  it('the config and the test of the Testing page pass in an empty project', { timeout: MINUTES }, () => {
    const ran = test();
    expect(ran.status, ran.output).toBe(0);
    expect(ran.output).toMatch(/Tests\s+2 passed \(2\)/);
  });

  it('without the afterEach reset the second test fails', { timeout: MINUTES }, () => {
    const ran = test({ file: 'service.test.ts', removed: 'afterEach(async () => {\n  await container.clearOverrides();\n});\n' });
    expect(ran.status, ran.output).not.toBe(0);
    expect(ran.output).toMatch(/Tests\s+1 failed \| 1 passed \(2\)/);
    expect(ran.output).toContain("expected 'mock:ana' to be 'smtp:ana'");
  });

  it('without testOverrides the run fails with the code the page quotes', { timeout: MINUTES }, () => {
    const ran = test({ file: 'vitest.config.ts', removed: '{ testOverrides: true }' });
    const quoted = /NEO_TEST_API_\w+/.exec(read('docs/guide/testing.md'))?.[0];
    expect(quoted, 'the Testing page quotes a code').toBeDefined();
    expect(ran.status, ran.output).not.toBe(0);
    expect(ran.output).toContain(quoted);
    expect(ran.output).toMatch(/Tests\s+2 failed \(2\)/);
  });

  it('without the plugin the run prints the text of the errors entry', { timeout: MINUTES }, () => {
    const ran = test({ file: 'vitest.config.ts', removed: 'neoSyringePlugin.vite({ testOverrides: true })' });
    const quoted = /^NeoSyringe: useInterface<T>\(\) called at runtime\..*$/m.exec(read('docs/api/errors.md'))?.[0];
    expect(quoted, 'the error reference quotes the text').toBeDefined();
    expect(ran.status, ran.output).not.toBe(0);
    expect(ran.output).toContain(quoted);
  });

  // Only what the page shows: its install commands, its files under its names, its run command.
  it('an empty folder that follows the Testing page alone passes its two tests', { timeout: MINUTES }, () => {
    const markdown = read('docs/guide/testing.md');
    const commands = [...markdown.matchAll(/^```bash\n([\s\S]*?)^```$/gm)].flatMap((match) => (match[1] ?? '').split('\n').filter((line) => line !== ''));
    const files = namedIncludes(markdown);
    expect(files.map(({ name }) => name ?? 'no name').sort(), 'the page names each file it shows').toEqual([
      'container.ts',
      'service.test.ts',
      'tsconfig.json',
      'vitest.config.ts',
    ]);
    const installs = commands.filter((line) => line.startsWith('npm install '));
    expect(installs, 'the page gives the install command').not.toEqual([]);
    const tests = commands.find((line) => line.includes('vitest run'));
    expect(tests, 'the page gives the command that runs the tests').toBeDefined();

    const reader = path.join(scratch, 'reader');
    mkdirSync(reader, { recursive: true });
    const packed = archivesOfCommit();
    const overrides = Object.fromEntries(Object.entries(packed).map(([name, file]) => [name, `file:${file}`]));
    // No package manifest of the example: the overrides alone send the product's packages to the archives.
    writeFileSync(path.join(reader, 'package.json'), `${JSON.stringify({ private: true, pnpm: { overrides } }, null, 2)}\n`);
    for (const line of installs) {
      const specs = line.split(' ').slice(2).map((word) => word.replaceAll('"', ''));
      const added = run(`pnpm add ${specs.map((spec) => `'${overrides[spec] ?? spec}'`).join(' ')}`, reader);
      expect(added.status, added.output).toBe(0);
    }
    for (const { include, name } of files) writeFileSync(path.join(reader, name ?? ''), read(include));

    const ran = run(tests ?? '', reader);

    expect(ran.status, ran.output).toBe(0);
    expect(ran.output).toMatch(/Tests\s+2 passed \(2\)/);
  });
});
