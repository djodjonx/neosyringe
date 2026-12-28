import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';
import { executeCompatible } from './helpers/t20-compat';

// T20 NS009 NS010 NS015 NS016 NS017: the published examples and guides must say what the build does.
// Needs a fresh `pnpm build` (executeFixture checks it). Nothing here reads a clock.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const examplesDir = path.join(repoRoot, 'examples/new-api');
const docsDir = path.join(repoRoot, 'docs');
const cli = path.join(repoRoot, 'packages/cli/dist/index.mjs');
const pluginRequire = createRequire(path.join(repoRoot, 'packages/unplugin/package.json'));

interface BuildOptions {
  validation?: 'strict' | 'compatible';
  testOverrides?: boolean;
}

const WITH_TEST_API: BuildOptions = { validation: 'strict', testOverrides: true };
const STRICT: BuildOptions = { validation: 'strict' };

/** The wrong configs the pages show: file of examples/new-api/errors, and the code its strict build fails with. */
const ERROR_EXAMPLES: Record<string, string> = {
  'factory-dependencies.ts': 'NEO_FACTORY_DEPENDENCIES_REQUIRED',
  'receiver-field.ts': 'NEO_UNKNOWN_CONTAINER',
  'receiver-function.ts': 'NEO_UNKNOWN_CONTAINER',
  'receiver-parameter.ts': 'NEO_UNKNOWN_CONTAINER',
  'receiver-property.ts': 'NEO_UNKNOWN_CONTAINER',
};

/** The examples of the Essentials pages: what `run` returns, and the literals the page holds in code spans. */
const ESSENTIAL_EXAMPLES = [
  { file: 'class.ts', page: 'registering', value: 'ana, bob; no telemetry', literals: ['ana, bob', 'no telemetry'] },
  { file: 'interface.ts', page: 'registering', value: 'console: hello', literals: ['console: hello'] },
  { file: 'explicit-provider.ts', page: 'registering', value: 'skipped', literals: ['skipped'] },
  { file: 'value.ts', page: 'registering', value: 'http://localhost', literals: ['http://localhost'] },
  { file: 'property-token.ts', page: 'registering', value: 'https://api.example.com 5000', literals: ['https://api.example.com 5000'] },
  { file: 'lifecycle.ts', page: 'lifecycle', value: 'logger shared: true; context shared: false', literals: ['logger shared: true', 'context shared: false'] },
  { file: 'partials.ts', page: 'partials', value: 'console: order placed; cache hit', literals: ['console: order placed', 'cache hit'] },
] as const;

const loadTimeNodeEnv = process.env.NODE_ENV;

const scratch: string[] = [];

function scratchDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

function example(file: string): string {
  const full = path.join(examplesDir, file);
  expect(existsSync(full), `missing examples/new-api/${file}`).toBe(true);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

/** The entry of a code in the error reference: from its H2 `## NEO_X` to the next H2. */
function errorEntry(code: string): string {
  const text = readFileSync(path.join(docsDir, 'api/errors.md'), 'utf8');
  const from = text.search(new RegExp(`^## ${code}\\b`, 'm'));
  const to = text.indexOf('\n## ', from + 1);
  expect(from, `docs/api/errors.md has no H2 for ${code}`).toBeGreaterThanOrEqual(0);
  return text.slice(from, to === -1 ? undefined : to);
}

function guideText(relative: string): string {
  const full = path.join(docsDir, relative);
  expect(existsSync(full), `missing ${path.join('docs', relative)}`).toBe(true);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

async function runExample(file: string, options: BuildOptions): Promise<unknown> {
  const outcome = await executeFixture(example(file), options);
  expect(outcome, `${file}: ${JSON.stringify(outcome)}`).toMatchObject({ phase: 'ok' });
  return outcome.phase === 'ok' ? outcome.value : undefined;
}

function fencedBlocks(markdown: string): string[] {
  return [...markdown.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((match) => match[1] ?? '');
}

/** The text a reader sees for every `<<< @/../examples/new-api/<file>[#region]` line of a page. */
function includedRegions(markdown: string): string[] {
  return [...markdown.matchAll(/^<<< @\/\.\.\/examples\/new-api\/([\w./-]+?)(?:#([\w-]+))?(?:[\s{]|$)/gm)].map((match) => {
    const text = example(match[1] ?? '');
    const region = match[2];
    if (region === undefined) return text;
    const lines = text.split('\n');
    const from = lines.findIndex((line) => line.trim() === `// #region ${region}`);
    const to = lines.findIndex((line) => line.trim() === `// #endregion ${region}`);
    expect(from, `${match[1]} has the region ${region}`).toBeGreaterThanOrEqual(0);
    expect(to, `${match[1]} closes the region ${region}`).toBeGreaterThan(from);
    return lines.slice(from + 1, to).join('\n');
  });
}

/** The CLI text without colour codes and without the folder it ran in. */
function plainCli(text: string, dir: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '').split(dir).join('').replace(/\r/g, '');
}

function markdownFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.vitepress' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...markdownFiles(full));
    else if (entry.name.endsWith('.md')) found.push(full);
  }
  return found;
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts')) found.push(full);
  }
  return found;
}

function typecheck(dir: string, expectFile?: string): { status: number | null; output: string } {
  const args = [path.join(repoRoot, 'scripts/ci/consumer-types.mjs'), dir];
  if (expectFile !== undefined) args.push('--expect-file', expectFile);
  const result = spawnSync(process.execPath, args, { cwd: repoRoot, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` };
}

function writeConsumer(dir: string, files: Record<string, string>): void {
  const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      strict: true,
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      noEmit: true,
      skipLibCheck: true,
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    files: Object.keys(files).filter((name) => name.endsWith('.ts')),
  }));
}

interface EsbuildBundle {
  build: (options: {
    absWorkingDir: string;
    entryPoints: string[];
    bundle: boolean;
    write: boolean;
    format: 'cjs';
    platform: 'node';
    define: Record<string, string>;
    plugins: { name: string; setup: (build: object) => void }[];
  }) => Promise<{ outputFiles?: { text: string }[] }>;
}

interface PluginBundle {
  neoSyringePlugin: { esbuild: (options: { project: string }) => { name: string; setup: (build: object) => void } };
}

/** Bundles `source` as app.ts with the real esbuild plugin, production mode. Returns the JavaScript text. */
async function bundle(source: string): Promise<string> {
  const dir = scratchDir('t20-bundle-');
  const syringe = path.join(repoRoot, 'packages/neosyringe').replace(/\\/g, '/');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'app.ts'), source);
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      paths: { '@djodjonx/neosyringe': [syringe] },
    },
    include: ['**/*.ts'],
  }));
  const plugin = pluginRequire('./dist/index.cjs') as PluginBundle;
  const esbuild = pluginRequire('esbuild') as EsbuildBundle;
  vi.stubEnv('NODE_ENV', 'production');
  try {
    const result = await esbuild.build({
      absWorkingDir: dir,
      entryPoints: ['app.ts'],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [plugin.neoSyringePlugin.esbuild({ project: path.join(dir, 'tsconfig.json') })],
    });
    return result.outputFiles?.[0]?.text ?? '';
  } finally {
    vi.unstubAllEnvs();
  }
}

async function runBundle(code: string): Promise<unknown> {
  const record: { exports: { run?: () => unknown } } = { exports: {} };
  const execute = new Function('module', 'exports', 'require', code) as (
    module: typeof record,
    exports: typeof record.exports,
    require: (id: string) => unknown,
  ) => void;
  execute(record, record.exports, (id: string) => {
    throw new Error(`unexpected require ${id}`);
  });
  const run = record.exports.run;
  if (typeof run !== 'function') throw new Error('bundle did not export run');
  return run();
}

interface CliReport {
  ok: boolean;
  errors: { code?: string; message: string }[];
}

function cliCodes(dir: string): string[] {
  const result = spawnSync(process.execPath, [cli, '--json'], { cwd: dir, encoding: 'utf8' });
  const report = JSON.parse(result.stdout) as CliReport;
  expect(report.ok, result.stdout).toBe(false);
  return report.errors.map((error) => error.code ?? '');
}

describe('T20 documentation examples', () => {
  beforeAll(() => {
    expect(existsSync(cli), `missing ${cli}; run pnpm build`).toBe(true);
  });

  afterAll(() => {
    for (const dir of scratch) rmSync(dir, { recursive: true, force: true });
    scratch.length = 0;
  });

  it('T20-A01 every examples/new-api file typechecks against the built packages', () => {
    const files = readdirSync(examplesDir).filter((name) => name.endsWith('.ts')).sort();
    // The In depth examples (#182 part 2): alias-override, how-it-works, multi, multi-containers, observability.
    expect(files).toEqual([
      'abstract-token.ts',
      'alias-override.ts',
      'alias.ts',
      'async.ts',
      'class.ts',
      'closed-parent.ts',
      'closed.ts',
      'concurrency.ts',
      'disposal.ts',
      'explicit-provider.ts',
      'factories.ts',
      'how-it-works.ts',
      'interface.ts',
      'lifecycle.ts',
      'migration-after.ts',
      'migration-before.ts',
      'mock.ts',
      'multi-containers.ts',
      'multi.ts',
      'observability.ts',
      'parent-mock.ts',
      'parent.ts',
      'partials.ts',
      'profiles.ts',
      'property-token.ts',
      'receiver-compatible.ts',
      'receiver-typeof.ts',
      'resolve-many.ts',
      'scope-inputs.ts',
      'scopes.ts',
      'signal.ts',
      'testing.ts',
      'usage-recipes.ts',
      'value.ts',
    ]);
    const dir = scratchDir('t20-types-');
    writeConsumer(dir, Object.fromEntries(files.map((name) => [name, example(name)])));
    const result = typecheck(dir);
    expect(result.status, result.output).toBe(0);
  });

  it('the abstract class example builds and returns what Registering services states', async () => {
    expect(await runExample('abstract-token.ts', STRICT)).toBe('smtp: ana');
    expect(guideText('guide/registering.md')).toContain('`smtp: ana`');
  }, 60_000);

  it('T20-A01 every snippet a guide includes is a file of examples/new-api', () => {
    const included: string[] = [];
    for (const file of markdownFiles(docsDir)) {
      for (const match of readFileSync(file, 'utf8').matchAll(/^<<<\s+@\/\.\.\/examples\/new-api\/([\w.-]+)/gm)) {
        included.push(match[1] ?? '');
      }
    }
    expect(included.length).toBeGreaterThan(0);
    const missing = included.filter((name) => !existsSync(path.join(examplesDir, name)));
    expect(missing).toEqual([]);
  });

  it('T20-A01 the In depth examples build and return what their page states', async () => {
    expect(await runExample('multi.ts', STRICT)).toEqual(['auth', 'log', 'metrics']);
    expect(await runExample('multi-containers.ts', STRICT)).toEqual({ user: 'users', product: 'products', distinctClasses: true });
    expect(await runExample('how-it-works.ts', STRICT)).toBe('api via console');
    // A build without the option `observation` has no observe() and no stateSnapshot().
    expect(await runExample('observability.ts', STRICT)).toEqual({ observe: 'undefined', stateSnapshot: 'undefined' });
    expect(await runExample('alias-override.ts', WITH_TEST_API)).toEqual({ viaAlias: 'silent', viaTarget: 'silent', refused: 'NEO_OVERRIDE_ALIAS_UNSUPPORTED', restored: 'console' });
  }, 60_000);

  it('T20-A01 factories example: every factory shape the guides show builds and returns its value', async () => {
    const value = await runExample('factories.ts', STRICT);
    expect(value).toEqual({
      arrow: 'http://localhost',
      withDependencies: 'client for http://localhost via console',
      namedFunction: 'connected to db://main',
      existingInstance: 'prebuilt',
      properties: 'https://api.example.com 5000 3',
      transient: ['request-1', 'request-2'],
      typedFactory: 'http://localhost logs through console',
      allDependency: ['auth', 'log'],
      combined: 'console http://localhost 5000',
    });
  });

  it('T20-A06 errors examples fail with their NEO code', async () => {
    const dir = path.join(examplesDir, 'errors');
    expect(existsSync(dir), 'missing examples/new-api/errors').toBe(true);
    const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.ts')).sort() : [];
    expect(files).toEqual(Object.keys(ERROR_EXAMPLES).sort());

    const scratch = scratchDir('t20-errors-');
    writeConsumer(scratch, Object.fromEntries(files.map((name) => [name, readFileSync(path.join(dir, name), 'utf8')])));
    const checked = typecheck(scratch);
    expect(checked.status, checked.output).toBe(0);

    for (const name of files) {
      const outcome = await executeFixture(readFileSync(path.join(dir, name), 'utf8'), STRICT);
      expect(outcome, name).toMatchObject({ phase: 'build' });
      if (outcome.phase === 'build') expect(outcome.diagnostic, name).toContain(ERROR_EXAMPLES[name] ?? '');
    }
  }, 60_000);

  it('T20-A07 essentials examples print what the page states', async () => {
    for (const { file, page, value, literals } of ESSENTIAL_EXAMPLES) {
      expect(await runExample(file, STRICT), file).toBe(value);
      const text = guideText(`guide/${page}.md`);
      expect(text, `${page}.md includes ${file}`).toContain(`<<< @/../examples/new-api/${file}#`);
      for (const literal of literals) expect(text, `${page}.md states \`${literal}\``).toContain(`\`${literal}\``);
    }
  }, 60_000);

  it('T20-A01 the pages that show a factory include it from examples/new-api/factories.ts and keep none inline', () => {
    const pages = [
      'guide/factories.md',
      'guide/lifecycle.md',
      // #182: container-states.md (the successor of states-and-ownership.md) includes signal.ts and async.ts, no factory: its row is cut.
      'api/configuration.md',
      'api/functions.md',
      'api/container.md',
      'api/types.md',
    ];
    const inline: string[] = [];
    const missing: string[] = [];
    for (const page of pages) {
      const text = guideText(page);
      if (!text.includes('<<< @/../examples/new-api/factories.ts#')) missing.push(page);
      fencedBlocks(text).forEach((block) => {
        if (/useFactory:\s*true/.test(block)) inline.push(`${page}: ${block.split('\n').find((line) => /useFactory/.test(line))?.trim() ?? ''}`);
      });
    }
    expect(missing).toEqual([]);
    expect(inline).toEqual([]);
    const regions = [...readFileSync(path.join(examplesDir, 'factories.ts'), 'utf8').matchAll(/\/\/ #region ([\w-]+)/g)].map((match) => match[1] ?? '');
    const used = new Set<string>();
    for (const page of pages) {
      for (const match of guideText(page).matchAll(/factories\.ts#([\w-]+)/g)) used.add(match[1] ?? '');
    }
    expect([...used].filter((name) => !regions.includes(name))).toEqual([]);
  });

  it('T20-A01 the minimal profile does not offer override: the type says so', () => {
    const dir = scratchDir('t20-negative-');
    writeConsumer(dir, {
      'consumer.ts': [
        "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
        'class Counter {}',
        "const lean = defineBuilderConfig({ runtime: { profile: 'minimal' }, injections: [{ token: Counter }] });",
        'lean.override(Counter, () => new Counter());',
        '',
      ].join('\n'),
      'expected-diagnostic.txt': "Property 'override' does not exist on type 'CoreContainer'",
    });
    const result = typecheck(dir, 'expected-diagnostic.txt');
    expect(result.status, result.output).toBe(0);
  });

  it('T20-A02 mock example: the consumer sees the mock, the parent-owned consumer keeps the real dependency', async () => {
    const value = await runExample('mock.ts', WITH_TEST_API);
    expect(value).toEqual({
      fromChild: 'fake',
      fromParent: 'real',
      seen: ['real', 'fake', 'real'],
      consumerRebuilt: true,
    });
  });

  it('T20-A02 the guides show the consumer assertion, not only resolve(Logger)', () => {
    const testing = guideText('guide/testing.md');
    expect(testing).toContain('<<< @/../examples/new-api/mock.ts');
    expect(testing).toContain('parent-owned');
    expect(testing).not.toContain('// UserService uses mocked dependencies');
  });

  it('T20-A02 the testing.ts file the Testing page includes passes with testOverrides', async () => {
    const text = guideText('guide/testing.md');
    expect(text, 'testing.md includes testing.ts').toMatch(/^<<< @\/\.\.\/examples\/new-api\/testing\.ts#reset/m);
    const value = await runExample('testing.ts', WITH_TEST_API);
    expect(value).toEqual({
      smallest: 'fake:ana',
      many: ['a:ana', 'b:ana', 'smtp:ana'],
      closed: true,
      service: { real: 'real', fake: 'fake', restored: 'real' },
    });
  });

  it('T20-A03 async example: resolve before initialize fails with NEO_NOT_INITIALIZED, then works', async () => {
    const value = await runExample('async.ts', STRICT);
    expect(value).toMatchObject({
      endpoint: '/api',
      closed: true,
      disposed: 1,
    });
    const { beforeInit, afterDestroy } = value as { beforeInit: string; afterDestroy: string };
    expect(beforeInit.startsWith('NEO_NOT_INITIALIZED')).toBe(true);
    expect(afterDestroy.startsWith('NEO_CONTAINER_DESTROYED')).toBe(true);
  });

  it('T20-A03 no guide calls override or clearOverrides without await', () => {
    const offenders: string[] = [];
    for (const file of [path.join(repoRoot, 'README.md'), ...markdownFiles(docsDir)]) {
      const relative = path.relative(repoRoot, file);
      for (const block of fencedBlocks(readFileSync(file, 'utf8'))) {
        for (const line of block.split('\n')) {
          if (/\w\.(override|clearOverrides)\(/.test(line) && !/\bawait\b/.test(line)) offenders.push(`${relative}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('T20-A03 the async page initializes before each resolve', () => {
    const text = guideText('guide/async.md');
    expect(text).toContain('<<< @/../examples/new-api/async.ts');
    const blocks = [...fencedBlocks(text), ...includedRegions(text)].filter((block) => /\.initialize\(/.test(block) && /\.resolve\(/.test(block));
    expect(blocks.length).toBeGreaterThan(0);
    const early = blocks.filter((block) => block.search(/\.resolve\(/) < block.search(/\.initialize\(/));
    expect(early).toEqual([]);
  });

  it('T20-A04 closed example: unreachable provider absent, effect kept once, eager started once', { timeout: 30_000 }, async () => {
    const closedCode = await bundle(example('closed.ts'));
    expect(closedCode).not.toContain('NEO_T20_SENTINEL_UNREACHABLE');
    expect(closedCode).toContain('NEO_T20_SENTINEL_BANNER');
    expect(await runBundle(closedCode)).toEqual({ names: ['auth', 'log'], workerStarts: 1, bannerStamps: 1 });
  });

  it('T20-A04 the same container left open keeps every registration', { timeout: 30_000 }, async () => {
    const closed = "optimization: { mode: 'closed', roots: [pipeline], eager: [worker] },";
    const open = example('closed.ts').replace(closed, "optimization: { mode: 'open' },");
    expect(open).not.toBe(example('closed.ts'));
    const openCode = await bundle(open);
    expect(openCode).toContain('NEO_T20_SENTINEL_UNREACHABLE');
    expect(await runBundle(openCode)).toEqual({ names: ['auth', 'log'], workerStarts: 1, bannerStamps: 1 });
  });

  it('T20-A04 an open parent stays a boundary: its registrations stay, the closed child is pruned', { timeout: 30_000 }, async () => {
    const code = await bundle(example('closed-parent.ts'));
    expect(code).toContain('NEO_T20_SENTINEL_PARENT_ONLY');
    expect(code).not.toContain('NEO_T20_SENTINEL_CHILD_ONLY');
    expect(await runBundle(code)).toBe('eu');
  });

  it('T20-A04 the closed-mode guide does not promise to prune an open container', () => {
    // The closed mode rules are on Profiles and closed mode since #182.
    const text = guideText('guide/profiles.md');
    expect(text).toContain('An open container keeps every registration');
    expect(text).not.toMatch(/removes? (the )?unused (registrations|providers)/i);
    expect(text).not.toMatch(/automatically (removes|prunes)/i);
    expect(text).toContain('<<< @/../examples/new-api/closed.ts');
    expect(text).toContain('<<< @/../examples/new-api/closed-parent.ts');
  });

  it('T20-NS015 no page promises zero overhead or a zero-byte runtime', () => {
    const offenders: string[] = [];
    const files = [path.join(repoRoot, 'README.md'), ...markdownFiles(docsDir), path.join(docsDir, '.vitepress/config.ts')];
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, index) => {
        if (/zero[- ](runtime )?overhead|~?\b0\s?KB\b|no runtime overhead|zero DI library/i.test(line)) {
          offenders.push(`${path.relative(repoRoot, file)}:${index + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });

  it('T20-NS015 the profiles guide cites the measurement command, its date and its feature sets', () => {
    // The measurements moved from the profiles guide to the benchmark page it links (#182).
    const text = readFileSync(path.join(repoRoot, 'contributing/benchmarks/chunk-split-size.md'), 'utf8');
    expect(text).toContain('node scripts/measure-t17-size.mjs');
    expect(text).toContain('2026-11-06');
    expect(text).toMatch(/different feature set/i);
  });

  it('T20-A05 disposal example closes an await using scope in order', async () => {
    const value = await runExample('disposal.ts', STRICT);
    expect(value).toMatchObject({ afterUsing: ['repo', 'connection'] });
    const page = guideText('guide/disposable.md');
    expect(page).toContain('<<< @/../examples/new-api/disposal.ts#using');
    expect(page).toContain('`repo, connection`');
    expect(includedRegions(page).some((region) => region.includes('await using'))).toBe(true);
  });

  it('T20-A05 the errors page fences equal the real diagnostic', async () => {
    const name = 'factory-dependencies.ts';
    const source = readFileSync(path.join(examplesDir, 'errors', name), 'utf8');
    const page = guideText('guide/errors.md');
    expect(page).toContain(`<<< @/../examples/new-api/errors/${name}`);
    const fences = [...page.matchAll(/^```text[^\n]*\n([\s\S]*?)^```/gm)].map((match) => (match[1] ?? '').trim());
    expect(fences).toHaveLength(3);
    const [editor, build, check] = fences;

    // Build: the diagnostic of the strict build. The harness names its virtual file; the page names the example.
    const outcome = await executeFixture(source, STRICT);
    expect(outcome).toMatchObject({ phase: 'build' });
    const diagnostic = outcome.phase === 'build' ? outcome.diagnostic.replace(/^\S+\.ts(?=:\d+:\d+ error )/, name).trim() : '';
    expect(build).toBe(diagnostic);
    // Editor: the message only, that is the diagnostic without its first line (file, line, column, code).
    expect(editor).toBe(diagnostic.split('\n').slice(1).join('\n'));

    // neosyringe-check: `node packages/cli/dist/index.mjs`, no argument, cwd = a scratch folder with the file and its
    // tsconfig. The error block is on stderr; it starts at the line of the file.
    const dir = scratchDir('t20-errors-page-');
    writeConsumer(dir, { [name]: source });
    const result = spawnSync(process.execPath, [cli], { cwd: dir, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(1);
    const stderr = plainCli(result.stderr, dir);
    expect(stderr.slice(stderr.indexOf(`${name}:`)).trim()).toBe(check);
  }, 60_000);

  it('T20-A05 build diagnostics carry the announced code', () => {
    const header = [
      "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
      'function defineBuilderConfig(config: any) { return config; }',
      'function useInterface<T>(): any { return null; }',
      '',
    ].join('\n');
    const dir = scratchDir('t20-cli-');
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, lib: ['ES5'], types: [], skipLibCheck: true },
      include: ['src/**/*.ts'],
    }));
    const sources: Record<string, string> = {
      'factory-deps.ts': `${header}
        interface FdA { n: number }
        export const fd = defineBuilderConfig({ name: 'FactoryDeps', injections: [
          { token: useInterface<FdA>(), useFactory: true, provider: () => ({ n: 1 }) },
        ] });`,
      'async-transient.ts': `${header}
        interface AtA { n: number }
        export const at = defineBuilderConfig({ name: 'AsyncTransient', injections: [
          { token: useInterface<AtA>(), useFactory: true, dependencies: [], lifecycle: 'transient', provider: async () => ({ n: 1 }) },
        ] });`,
      'root-not-exported.ts': `${header}
        interface RnA { n: number } interface RnB { n: number }
        const rnA = useInterface<RnA>(); const rnB = useInterface<RnB>();
        export const rn = defineBuilderConfig({ name: 'RootNotExported', optimization: { mode: 'closed', roots: [rnB] }, injections: [
          { token: rnA, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
          { token: rnB, useFactory: true, dependencies: [rnA], provider: (context: any) => ({ n: context.resolve(rnA).n }) },
        ] });
        rn.resolve(rnA);`,
      'config-unsupported.ts': `${header}
        class CuA {}
        declare function pickProfile(): 'full' | 'minimal';
        export const cu = defineBuilderConfig({ name: 'ConfigUnsupported', runtime: { profile: pickProfile() }, injections: [{ token: CuA }] });`,
      'multi-resolve.ts': `${header}
        interface MrA { n: number }
        const mrA = useInterface<MrA>();
        export const mr = defineBuilderConfig({ name: 'MultiResolve', injections: [
          { token: mrA, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
        ] });
        mr.resolve(mrA);`,
    };
    for (const [name, text] of Object.entries(sources)) writeFileSync(path.join(dir, 'src', name), text);
    const codes = cliCodes(dir);
    expect(codes).toEqual(expect.arrayContaining([
      'NEO_FACTORY_DEPENDENCIES_REQUIRED',
      'NEO_ASYNC_TRANSIENT',
      'NEO_ROOT_NOT_EXPORTED',
      'NEO_CONFIG_UNSUPPORTED',
      'NEO_MULTI_REQUIRES_RESOLVE_ALL',
    ]));
  });

  it('T20-A05 closed mode with validation compatible is refused with NEO_CLOSED_REQUIRES_STRICT', async () => {
    const source = [
      "import { defineBuilderConfig } from '@djodjonx/neosyringe';",
      'class Only {}',
      "export const c = defineBuilderConfig({ name: 'ClosedCompat', optimization: { mode: 'closed', roots: [Only] }, injections: [{ token: Only }] });",
      '',
    ].join('\n');
    const outcome = await executeCompatible(source, false);
    expect(outcome.phase).toBe('build');
    if (outcome.phase === 'build') expect(outcome.errors.join('\n')).toContain('NEO_CLOSED_REQUIRES_STRICT');
  });

  it('T20-A05 runtime refusals carry the announced code', async () => {
    const source = [
      "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';",
      'interface Plugin { n: number }',
      'const plugin = useInterface<Plugin>();',
      "export const c = defineBuilderConfig({ name: 'Refusals', injections: [",
      '  { token: plugin, multi: true, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },',
      '] });',
      'function codeOf(error: unknown): string { return (error as { code?: string }).code ?? String(error); }',
      'export async function run() {',
      '  const out: Record<string, string> = {};',
      "  try { await c.override(plugin, () => ({ n: 2 })); } catch (error) { out.override = codeOf(error); }",
      '  return out;',
      '}',
      '',
    ].join('\n');
    const withoutTestApi = await executeFixture(source, STRICT);
    expect(withoutTestApi).toMatchObject({ phase: 'ok', value: { override: 'NEO_TEST_API_DISABLED' } });
    const withTestApi = await executeFixture(source, WITH_TEST_API);
    expect(withTestApi).toMatchObject({ phase: 'ok', value: { override: 'NEO_OVERRIDE_MULTI_UNSUPPORTED' } });
  });

  it('T20-A05 the example the Testing page includes rejects override without testOverrides', async () => {
    const text = guideText('guide/testing.md');
    // Every included file whose code calls `.override(`: built without testOverrides, its run() rejects with the code.
    const files = [...new Set([...text.matchAll(/^<<< @\/\.\.\/examples\/new-api\/([\w.-]+?)(?:#[\w-]+)?(?:[\s{]|$)/gm)].map((match) => match[1] ?? ''))].filter((file) =>
      /\.override\(/.test(example(file)),
    );
    expect(files, 'the includes of testing.md that call override').toEqual(expect.arrayContaining(['testing.ts', 'mock.ts']));
    for (const file of files) {
      const outcome = await executeFixture(example(file), STRICT);
      expect(outcome, file).toMatchObject({ phase: 'runtime', stage: 'run' });
      if (outcome.phase === 'runtime') expect(outcome.error, file).toContain('NEO_TEST_API_DISABLED');
    }
  });

  it('T20-A05 testOverrides is refused at build when NODE_ENV is production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const outcome = await executeFixture(example('mock.ts'), WITH_TEST_API);
      expect(outcome.phase).toBe('build');
      if (outcome.phase === 'build') expect(outcome.diagnostic).toContain('NEO_TEST_API_DISABLED');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('T20-A05 the minimal profile has no override and no on at run time', async () => {
    const value = await runExample('profiles.ts', STRICT);
    expect(value).toEqual({
      sameInstance: true,
      fullHasOverride: 'function',
      fullHasOn: 'function',
      minimalHasOverride: 'undefined',
      minimalHasOn: 'undefined',
    });
  });

  it('T20 scopes example: isolated caches, owned connection closed once per scope, terminal destroy', async () => {
    const outcome = await executeFixture(example('scopes.ts'), STRICT);
    expect(outcome).toMatchObject({ phase: 'ok' });
    if (outcome.phase !== 'ok') return;
    const value = outcome.value as { afterDestroy: string };
    expect(value).toMatchObject({
      isolated: true,
      stable: true,
      closedAfterFirst: 1,
      closedAfterSecondCall: 1,
      closedTotal: 2,
    });
    expect(value.afterDestroy.startsWith('NEO_CONTAINER_DESTROYED')).toBe(true);
  });

  it('T20 scopes example builds in strict', async () => {
    const outcome = await executeFixture(example('scopes.ts'), STRICT);
    expect(outcome.phase, JSON.stringify(outcome)).toBe('ok');
    if (outcome.phase !== 'ok') return;
    const value = outcome.value as { isolated: boolean };
    expect(value.isolated).toBe(true);
    const states = guideText('guide/scopes.md');
    const asyncGuide = guideText('guide/container-states.md');
    expect(states).not.toMatch(/scope\.resolve\(Repo\)` fails the build with `NEO_UNKNOWN_CONTAINER/);
    expect(asyncGuide).not.toMatch(/createScope\(\)` fails the build with `NEO_UNKNOWN_CONTAINER/);
    const unknownRow = errorEntry('NEO_UNKNOWN_CONTAINER');
    expect(unknownRow).toMatch(/undecidable/);
    expect(unknownRow).toContain('get().createScope()');
    expect(states).toContain('<<< @/../examples/new-api/scopes.ts');
  });

  it('T20 error reference lists only codes the packages emit, with the plugin option that does not reach the transform', () => {
    const text = guideText('api/errors.md');
    const listed = new Set([...text.matchAll(/`(NEO_[A-Z_]+)`/g)].map((match) => match[1] ?? ''));
    expect(listed.size).toBeGreaterThan(15);
    const emitted = new Set<string>();
    for (const pkg of ['core', 'unplugin', 'cli', 'lsp', 'neosyringe']) {
      const srcDir = path.join(repoRoot, 'packages', pkg, 'src');
      if (!existsSync(srcDir)) continue;
      for (const file of sourceFiles(srcDir)) {
        for (const match of readFileSync(file, 'utf8').matchAll(/NEO_[A-Z_]+/g)) emitted.add(match[0]);
      }
    }
    const unknown = [...listed].filter((code) => !emitted.has(code));
    expect(unknown).toEqual([]);
    expect(text).toMatch(/NEO_IMPORT_UNRESOLVED[^\n]*(not emitted|not raised|reserved)/i);
  });

  it('T20 the error reference lists NEO_BUNDLER_UNSUPPORTED and a package emits it', () => {
    const row = errorEntry('NEO_BUNDLER_UNSUPPORTED');
    expect(row, 'an entry of docs/api/errors.md names the code').not.toBe('');
    expect(row).toContain('@rollup/plugin-typescript');
    expect(row).toContain('rollup-plugin-esbuild');
    const emitting: string[] = [];
    for (const pkg of ['core', 'unplugin', 'cli', 'lsp', 'neosyringe']) {
      const srcDir = path.join(repoRoot, 'packages', pkg, 'src');
      if (!existsSync(srcDir)) continue;
      for (const file of sourceFiles(srcDir)) {
        if (readFileSync(file, 'utf8').includes('NEO_BUNDLER_UNSUPPORTED')) emitting.push(path.relative(repoRoot, file).replace(/\\/g, '/'));
      }
    }
    expect(emitting).toEqual(['packages/unplugin/src/bundlerSupport.ts']);
  });
});

const HEADER = "import { defineBuilderConfig, useInterface } from '@djodjonx/neosyringe';\n";

function codeOfError(): string {
  return 'function codeOf(error: unknown): string { return (error as { code?: string }).code ?? String(error); }';
}

async function runInline(body: string, options: BuildOptions): Promise<unknown> {
  const outcome = await executeFixture(`${HEADER}${codeOfError()}\n${body}`, options);
  expect(outcome, JSON.stringify(outcome)).toMatchObject({ phase: 'ok' });
  return outcome.phase === 'ok' ? outcome.value : undefined;
}

describe('T20 states and ownership', () => {
  it('a rejected initialize keeps its error, resolve is NEO_CONTAINER_FAILED, destroy then ends it', async () => {
    const value = await runInline(`
      interface V { n: number }
      const v = useInterface<V>();
      export const c = defineBuilderConfig({ name: 'Failing', injections: [
        { token: v, useFactory: true, dependencies: [], provider: async () => { throw new Error('boom'); } },
      ] });
      export async function run() {
        const out: Record<string, string> = {};
        try { await c.initialize(); } catch (error) { out.first = (error as Error).message; }
        try { await c.initialize(); } catch (error) { out.again = (error as Error).message; }
        try { c.resolve(v); } catch (error) { out.resolve = codeOf(error); }
        await c.destroy();
        try { c.resolve(v); } catch (error) { out.destroyed = codeOf(error); }
        return out;
      }`, STRICT);
    expect(value).toEqual({ first: 'boom', again: 'boom', resolve: 'NEO_CONTAINER_FAILED', destroyed: 'NEO_CONTAINER_DESTROYED' });
  });

  it('a factory may resolve only what it declares, and only while it runs', async () => {
    const value = await runInline(`
      interface A { n: number } interface B { n: number } interface L { late: () => number }
      const a = useInterface<A>(); const b = useInterface<B>(); const l = useInterface<L>();
      function helper(context: { resolve: (token: unknown) => unknown }, token: unknown): unknown { return context.resolve(token); }
      export const c = defineBuilderConfig({ name: 'Declared', injections: [
        { token: a, useFactory: true, dependencies: [], provider: () => ({ n: 1 }) },
        { token: b, useFactory: true, dependencies: [], provider: (context) => ({ n: (helper(context as never, a) as A).n }) },
        { token: l, useFactory: true, dependencies: [a], provider: (context) => ({ late: () => context.resolve(a).n }) },
      ] });
      export function run() {
        const out: Record<string, string> = {};
        try { c.resolve(b); } catch (error) { out.undeclared = codeOf(error); }
        const held = c.resolve(l);
        try { held.late(); } catch (error) { out.expired = codeOf(error); }
        return out;
      }`, STRICT);
    expect(value).toEqual({ undeclared: 'NEO_UNDECLARED_FACTORY_DEP', expired: 'NEO_FACTORY_CONTEXT_EXPIRED' });
  });

  it('borrowed values and borrowed factory results are not disposed, an owned class is', async () => {
    const value = await runInline(`
      interface V { dispose(): void }
      interface W { dispose(): void }
      class Owned { static closed = 0; dispose(): void { Owned.closed += 1; } }
      const v = useInterface<V>(); const w = useInterface<W>();
      let borrowedCloses = 0;
      const shared = { dispose() { borrowedCloses += 1; } };
      export const c = defineBuilderConfig({ name: 'Owners', injections: [
        { token: v, useValue: { dispose() { borrowedCloses += 1; } } },
        { token: w, useFactory: true, dependencies: [], ownership: 'borrowed', provider: () => shared },
        { token: Owned },
      ] });
      export async function run() {
        c.resolve(v); c.resolve(w); c.resolve(Owned);
        await c.destroy();
        return { borrowedCloses, owned: Owned.closed };
      }`, STRICT);
    expect(value).toEqual({ borrowedCloses: 0, owned: 1 });
  });

  it('useValue cannot be declared owned: NEO_CONFIG_UNSUPPORTED', async () => {
    const outcome = await executeFixture(`${HEADER}
      interface V { n: number }
      const v = useInterface<V>();
      export const c = defineBuilderConfig({ name: 'OwnedValue', injections: [{ token: v, useValue: { n: 1 }, ownership: 'owned' }] });
      export function run() { return c.resolve(v).n; }`, STRICT);
    expect(outcome.phase).toBe('build');
    if (outcome.phase === 'build') expect(outcome.diagnostic).toContain('NEO_CONFIG_UNSUPPORTED');
  });

  it('a disposable transient injected into a singleton fails the strict build', async () => {
    const outcome = await executeFixture(`${HEADER}
      class Conn { static closed = 0; dispose(): void { Conn.closed += 1; } }
      class Svc { constructor(readonly conn: Conn) {} }
      export const c = defineBuilderConfig({ name: 'Transient', injections: [{ token: Conn, lifecycle: 'transient' }, { token: Svc }] });
      export async function run() {
        const svc = c.resolve(Svc);
        await c.destroy();
        return { built: svc.conn instanceof Conn, closed: Conn.closed };
      }`, STRICT);
    expect(outcome.phase).toBe('build');
    if (outcome.phase === 'build') expect(outcome.diagnostic).toContain('NEO_DISPOSABLE_TRANSIENT_CAPTURED');
  });

  it('allowed ownership graphs still run', async () => {
    const value = await runInline(`
      class Plain {}
      class Host { constructor(readonly plain: Plain) {} }
      class Leak { static closed = 0; dispose(): void { Leak.closed += 1; } }
      class TransientHost { constructor(readonly leak: Leak) {} }
      class Owned { static closed = 0; dispose(): void { Owned.closed += 1; } }
      export const c = defineBuilderConfig({ name: 'Allowed', injections: [
        { token: Plain, lifecycle: 'transient' },
        { token: Host },
        { token: Leak, lifecycle: 'transient' },
        { token: TransientHost, lifecycle: 'transient' },
        { token: Owned },
      ] });
      export async function run() {
        const host = c.resolve(Host);
        const first = c.resolve(Leak);
        const second = c.resolve(Leak);
        const viaTransient = c.resolve(TransientHost);
        c.resolve(Owned);
        await c.destroy();
        return {
          plain: host.plain instanceof Plain,
          distinct: first !== second,
          leakClosed: Leak.closed,
          via: viaTransient.leak instanceof Leak,
          owned: Owned.closed,
        };
      }`, STRICT);
    expect(value).toEqual({ plain: true, distinct: true, leakClosed: 0, via: true, owned: 1 });
  });

  it('a child that needs a destroyed parent throws NEO_SCOPE_PARENT_DESTROYED, cached services included', async () => {
    const value = await runInline(`
      class Logger { name(): string { return 'p'; } }
      class Child { constructor(readonly logger: Logger) {} }
      export const parent = defineBuilderConfig({ name: 'P', injections: [{ token: Logger }] });
      export const child = defineBuilderConfig({ name: 'C', useContainer: parent, injections: [
        { token: Child, useFactory: true, dependencies: [Logger], provider: (context) => new Child(context.resolve(Logger)) },
      ] });
      export async function run() {
        const out: Record<string, unknown> = {};
        out.sameLogger = child.resolve(Child).logger === parent.resolve(Logger);
        await parent.destroy();
        try { child.resolve(Logger); } catch (error) { out.delegated = codeOf(error); }
        try { child.resolve(Child); } catch (error) { out.cached = codeOf(error); }
        return out;
      }`, STRICT);
    expect(value).toEqual({ sameLogger: true, delegated: 'NEO_SCOPE_PARENT_DESTROYED', cached: 'NEO_SCOPE_PARENT_DESTROYED' });
  });

  it('scopes share a useValue by reference, evaluate it once, and cannot be created after destroy', async () => {
    const value = await runInline(`
      interface V { n: number }
      const v = useInterface<V>();
      let evaluations = 0;
      function make(): V { evaluations += 1; return { n: evaluations }; }
      export const c = defineBuilderConfig({ name: 'Shared', injections: [{ token: v, useValue: make() }] });
      export async function run() {
        const first = c.createScope();
        const second = c.createScope();
        const same = first.resolve(v) === second.resolve(v);
        await c.destroy();
        let afterDestroy = 'no error';
        try { c.createScope(); } catch (error) { afterDestroy = codeOf(error); }
        return { same, evaluations, afterDestroy };
      }`, STRICT);
    expect(value).toEqual({ same: true, evaluations: 1, afterDestroy: 'NEO_CONTAINER_DESTROYED' });
  });

  it('a child of an async parent: resolve before initialize fails, child.initialize() readies the parent too', async () => {
    const value = await runInline(`
      interface Db { ready: boolean }
      const db = useInterface<Db>();
      class Repo { constructor(readonly db: Db) {} }
      export const parent = defineBuilderConfig({ name: 'AsyncParent', injections: [
        { token: db, useFactory: true, dependencies: [], provider: async () => ({ ready: true }) },
      ] });
      export const child = defineBuilderConfig({ name: 'SyncChild', useContainer: parent, injections: [
        { token: Repo, useFactory: true, dependencies: [db], provider: (context) => new Repo(context.resolve(db)) },
      ] });
      export async function run() {
        let early = 'no error';
        try { child.resolve(Repo); } catch (error) { early = codeOf(error); }
        await child.initialize();
        return { early, ready: child.resolve(Repo).db.ready };
      }`, STRICT);
    expect(value).toEqual({ early: 'NEO_NOT_INITIALIZED', ready: true });
  });

  it('concurrent initialize calls run a factory once; an override of an async token needs initialize again', async () => {
    const value = await runInline(`
      interface Db { id: string }
      const db = useInterface<Db>();
      let starts = 0;
      export const c = defineBuilderConfig({ name: 'AsyncOverride', injections: [
        { token: db, useFactory: true, dependencies: [], provider: async () => { starts += 1; return { id: 'real' }; } },
      ] });
      export async function run() {
        await Promise.all([c.initialize(), c.initialize()]);
        const out: Record<string, unknown> = { starts, real: c.resolve(db).id };
        await c.override(db, () => ({ id: 'fake' }));
        await c.initialize();
        out.fake = c.resolve(db).id;
        await c.clearOverrides();
        await c.initialize();
        out.restored = c.resolve(db).id;
        out.startsAfterRestore = starts;
        return out;
      }`, WITH_TEST_API);
    expect(value).toEqual({ starts: 1, real: 'real', fake: 'fake', restored: 'real', startsAfterRestore: 2 });
  });

  it('on(resolve) fires for cache hits and stops after unsubscribe', async () => {
    const value = await runInline(`
      class Logger {}
      class Other {}
      export const c = defineBuilderConfig({ name: 'Events', injections: [{ token: Logger }, { token: Other }] });
      export function run() {
        const seen: string[] = [];
        const off = c.on('resolve', (_token, instance) => { seen.push((instance as object).constructor.name); });
        c.resolve(Logger); c.resolve(Logger); c.resolve(Other);
        off();
        c.resolve(Other);
        return seen;
      }`, STRICT);
    expect(value).toEqual(['Logger', 'Logger', 'Other']);
  });
});

const ATTEMPT = `async function attempt(action: () => unknown): Promise<string> {
  try { await action(); return 'no error'; } catch (error) { return codeOf(error); }
}`;

describe('T20 failed initialize, busy states, captured containers, closed overrides', () => {
  function failing(secondDispose: string): string {
    return `
    const order: string[] = [];
    class First { dispose(): void { order.push('First'); } }
    class Second { constructor(readonly first: First) {} dispose(): void { order.push('Second'); ${secondDispose} } }
    interface Late { n: number }
    const late = useInterface<Late>();
    export const c = defineBuilderConfig({ name: 'Rollback', injections: [
      { token: First },
      { token: Second },
      { token: late, useFactory: true, dependencies: [Second], provider: async (context) => { context.resolve(Second); throw new Error('boom'); } },
    ] });`;
  }

  it('a failed initialize disposes the instances it built in reverse order and rejects with the factory error itself', async () => {
    const value = await runInline(`${failing('')}
      ${ATTEMPT}
      export async function run() {
        let first: unknown;
        let again: unknown;
        try { await c.initialize(); } catch (error) { first = error; }
        try { await c.initialize(); } catch (error) { again = error; }
        const out = {
          order: [...order],
          message: (first as Error).message,
          hasCause: 'cause' in (first as object),
          hasCleanupErrors: 'cleanupErrors' in (first as object),
          sameErrorAgain: first === again,
          resolve: await attempt(() => c.resolve(late)),
          createScope: await attempt(() => c.createScope()),
        };
        await c.destroy();
        return out;
      }`, STRICT);
    expect(value).toEqual({
      order: ['Second', 'First'],
      message: 'boom',
      hasCause: false,
      hasCleanupErrors: false,
      sameErrorAgain: true,
      resolve: 'NEO_CONTAINER_FAILED',
      createScope: 'NEO_CONTAINER_FAILED',
    });
  });

  it('when a dispose throws during the rollback, initialize rejects with a wrapper that has cause and cleanupErrors', async () => {
    const value = await runInline(`${failing("throw new Error('cleanup-failed');")}
      export async function run() {
        let first: unknown;
        let again: unknown;
        try { await c.initialize(); } catch (error) { first = error; }
        try { await c.initialize(); } catch (error) { again = error; }
        const wrapper = first as Error & { cause?: Error; cleanupErrors?: Error[] };
        const out = {
          order: [...order],
          message: wrapper.message,
          cause: wrapper.cause?.message,
          cleanupErrors: (wrapper.cleanupErrors ?? []).map((error) => error.message),
          sameErrorAgain: first === again,
        };
        await c.destroy();
        return out;
      }`, STRICT);
    expect(value).toEqual({
      order: ['Second', 'First'],
      message: 'boom',
      cause: 'boom',
      cleanupErrors: ['cleanup-failed'],
      sameErrorAgain: true,
    });
  });

  it('a root that never ran initialize still gives scopes after a scope failed; the failed container does not', async () => {
    const value = await runInline(`
      interface Late { n: number }
      const late = useInterface<Late>();
      let attempts = 0;
      export const root = defineBuilderConfig({ name: 'RetryRoot', injections: [
        { token: late, useFactory: true, dependencies: [], provider: async () => { attempts += 1; if (attempts === 1) throw new Error('first attempt'); return { n: attempts }; } },
      ] });
      ${ATTEMPT}
      export async function run() {
        const failed = root.createScope();
        const out: Record<string, unknown> = {};
        out.failed = await attempt(() => failed.initialize());
        out.failedScopeResolve = await attempt(() => failed.resolve(late));
        out.failedScopeCreateScope = await attempt(() => failed.createScope());
        const retry = root.createScope();
        await retry.initialize();
        out.retry = retry.resolve(late).n;
        await failed.destroy();
        await retry.destroy();
        await root.destroy();
        return out;
      }`, STRICT);
    expect(value).toEqual({
      failed: 'Error: first attempt',
      failedScopeResolve: 'NEO_CONTAINER_FAILED',
      failedScopeCreateScope: 'NEO_CONTAINER_FAILED',
      retry: 2,
    });
  });

  it('during a reconfiguration every other operation of the container is refused with NEO_CONTAINER_BUSY', async () => {
    const value = await runInline(`
      interface Db { id: string; dispose(): Promise<void> }
      const db = useInterface<Db>();
      class Res { async dispose(): Promise<void> { await Promise.resolve(); } }
      export const asyncC = defineBuilderConfig({ name: 'BusyAsync', injections: [
        { token: db, useFactory: true, dependencies: [], provider: async () => ({ id: 'real', dispose: async () => { await Promise.resolve(); } }) },
      ] });
      export const syncC = defineBuilderConfig({ name: 'BusySync', injections: [{ token: Res }] });
      // Every call starts in the same tick, while the reconfiguration is still closing the old instance.
      function probe(action: () => unknown): Promise<string> {
        try { return Promise.resolve(action()).then(() => 'no error', (error) => codeOf(error)); } catch (error) { return Promise.resolve(codeOf(error)); }
      }
      export async function run() {
        await asyncC.initialize();
        asyncC.resolve(db);
        const asyncPending = asyncC.override(db, () => ({ id: 'fake', dispose: async () => {} }));
        const asyncDuring = await Promise.all([
          probe(() => asyncC.resolve(db)),
          probe(() => asyncC.initialize()),
          probe(() => asyncC.destroy()),
          probe(() => asyncC.createScope()),
          probe(() => asyncC.override(db, () => ({ id: 'other', dispose: async () => {} }))),
          probe(() => asyncC.clearOverrides()),
        ]);
        await asyncPending;
        await asyncC.destroy();

        syncC.resolve(Res);
        const syncPending = syncC.override(Res, () => new Res());
        const syncDuring = await Promise.all([
          probe(() => syncC.resolve(Res)),
          probe(() => syncC.initialize()),
          probe(() => syncC.destroy()),
          probe(() => syncC.createScope()),
          probe(() => syncC.override(Res, () => new Res())),
          probe(() => syncC.clearOverrides()),
        ]);
        await syncPending;
        await syncC.destroy();
        return { asyncDuring, syncDuring };
      }`, WITH_TEST_API);
    // resolve, initialize, destroy, createScope, override, clearOverrides
    const busy = Array(6).fill('NEO_CONTAINER_BUSY');
    expect(value).toEqual({ asyncDuring: busy, syncDuring: busy });
  });

  it('while initialize is still running override, clearOverrides and createScope are BUSY and resolve is NOT_INITIALIZED', async () => {
    const value = await runInline(`
      interface Db { id: string }
      const db = useInterface<Db>();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      export const c = defineBuilderConfig({ name: 'BusyInit', injections: [
        { token: db, useFactory: true, dependencies: [], provider: async () => { await gate; return { id: 'real' }; } },
      ] });
      ${ATTEMPT}
      export async function run() {
        const starting = c.initialize();
        const during = {
          resolve: await attempt(() => c.resolve(db)),
          override: await attempt(() => c.override(db, () => ({ id: 'fake' }))),
          clearOverrides: await attempt(() => c.clearOverrides()),
          createScope: await attempt(() => c.createScope()),
        };
        release();
        await starting;
        await c.destroy();
        return during;
      }`, WITH_TEST_API);
    expect(value).toEqual({
      resolve: 'NEO_NOT_INITIALIZED',
      override: 'NEO_CONTAINER_BUSY',
      clearOverrides: 'NEO_CONTAINER_BUSY',
      createScope: 'NEO_CONTAINER_BUSY',
    });
  });

  it('a factory that resolves a captured container directly fails the build with NEO_UNDECLARED_FACTORY_DEP', async () => {
    const outcome = await executeFixture(`${HEADER}
      class Dep { value = 1; }
      export const other = defineBuilderConfig({ name: 'Other', injections: [{ token: Dep }] });
      interface V { n: number }
      const v = useInterface<V>();
      export const c = defineBuilderConfig({ name: 'Direct', injections: [
        { token: v, useFactory: true, dependencies: [], provider: () => ({ n: other.resolve(Dep).value }) },
      ] });
      export async function run() { const n = c.resolve(v).n; await c.destroy(); await other.destroy(); return n; }`, STRICT);
    expect(outcome.phase).toBe('build');
    if (outcome.phase === 'build') {
      expect(outcome.diagnostic).toContain('NEO_UNDECLARED_FACTORY_DEP');
      expect(outcome.diagnostic).toContain('resolves a captured container instead of its context');
    }
  });

  it('a captured container reached through a helper is not seen by the build', async () => {
    const value = await runInline(`
      class Dep { value = 1; }
      export const other = defineBuilderConfig({ name: 'Other', injections: [{ token: Dep }] });
      function viaHelper(): Dep { return other.resolve(Dep); }
      interface V { n: number }
      const v = useInterface<V>();
      export const c = defineBuilderConfig({ name: 'Indirect', injections: [
        { token: v, useFactory: true, dependencies: [], provider: () => ({ n: viaHelper().value }) },
      ] });
      export async function run() { const n = c.resolve(v).n; await c.destroy(); await other.destroy(); return n; }`, STRICT);
    expect(value).toBe(1);
  });

  it('a missing constructor dependency is reported with the real message, not an invented one', async () => {
    const outcome = await executeFixture(`${HEADER}
      interface ILogger { log(message: string): void }
      class UserService { constructor(readonly logger: ILogger) {} }
      export const c = defineBuilderConfig({ name: 'Missing', injections: [{ token: UserService }] });
      export function run() { return c.resolve(UserService); }`, STRICT);
    expect(outcome.phase).toBe('build');
    if (outcome.phase === 'build') {
      expect(outcome.diagnostic).toMatch(/error NEO_MISSING_PROVIDER\n/);
      expect(outcome.diagnostic).toContain([
        "Missing injection: 'ILogger' required by 'UserService' is not registered in this builder nor its parents/extends",
        'Dependency chain: UserService -> ILogger',
        "Fix: Register 'ILogger' in the same container as 'UserService', in a parent container (useContainer) or in an extended partial.",
      ].join('\n'));
    }
  });

  it('in a closed container override accepts a token that is not a root, and one that was pruned', async () => {
    const value = await runInline(`
      class Database { label(): string { return 'real'; } }
      class FakeDatabase extends Database { label(): string { return 'fake'; } }
      class Report { constructor(readonly db: Database) {} summary(): string { return this.db.label(); } }
      class Unused { label(): string { return 'unused'; } }
      export const c = defineBuilderConfig({
        name: 'ClosedOverride',
        optimization: { mode: 'closed', roots: [Report] },
        injections: [{ token: Database }, { token: Report }, { token: Unused }],
      });
      ${ATTEMPT}
      export async function run() {
        const nonRoot = await attempt(() => c.override(Database, () => new FakeDatabase()));
        const seen = c.resolve(Report).summary();
        const pruned = await attempt(() => c.override(Unused, () => new Unused()));
        await c.clearOverrides();
        const restored = c.resolve(Report).summary();
        await c.destroy();
        return { nonRoot, seen, pruned, restored };
      }`, WITH_TEST_API);
    expect(value).toEqual({ nonRoot: 'no error', seen: 'fake', pruned: 'no error', restored: 'real' });
  });
});

describe('T20 guide claims that round 1 got wrong', () => {
  it('the failure rules name the rollback, the wrapper, and createScope() on a failed container', () => {
    for (const page of ['guide/container-states.md']) {
      const text = guideText(page);
      expect(text, page).toContain('cleanupErrors');
      expect(text, page).toContain('`createScope()` throws `NEO_CONTAINER_FAILED`');
      expect(text, page).toContain('reverse order');
      expect(text, page).not.toMatch(/create a new scope with/i);
      expect(text, page).not.toMatch(/To try again, create a new scope/i);
      expect(text, page).not.toContain('rejection is the factory\'s own error');
    }
  });

  it('the missing provider example quotes the message the build prints', () => {
    const text = guideText('guide/index.md');
    expect(text).toContain("Missing injection: 'ILogger' required by 'UserService' is not registered.");
    expect(text).not.toContain('is required by UserService and is not registered');
  });

  it('the factory rules say a direct resolve on a captured container fails the build, and only indirect access is out of reach', () => {
    // The factory rules moved to the API reference of the Factory type (#182).
    const states = guideText('api/types.md');
    expect(states).toMatch(/captured container[^\n]*`NEO_UNDECLARED_FACTORY_DEP`|`NEO_UNDECLARED_FACTORY_DEP`[^\n]*captured container/);
    expect(states).toMatch(/helper/);
    expect(states).not.toContain('is outside what the analysis can see');
    expect(errorEntry('NEO_UNDECLARED_FACTORY_DEP')).toMatch(/NEO_UNDECLARED_FACTORY_DEP[^\n]*captured container/);
  });

  it('no page, except the sourced alternatives page, states how other DI libraries work', () => {
    const offenders: string[] = [];
    const files = [path.join(repoRoot, 'README.md'), ...markdownFiles(docsDir)].filter((file) => !file.endsWith('comparison.md'));
    for (const file of files) {
      readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (/(inversify|tsyringe|awilix|nestjs)/i.test(line) && /(decorator|reflect-metadata|erased|erasure|runtime resolution|work the same|all work)/i.test(line)) {
          offenders.push(`${path.relative(repoRoot, file)}:${index + 1}`);
        }
      });
    }
    expect(offenders).toEqual([]);
    const introduction = guideText('guide/index.md');
    expect(introduction).not.toContain('Traditional DI containers (InversifyJS, tsyringe, Awilix)');
    expect(guideText('index.md')).not.toContain('Traditional DI containers like InversifyJS and tsyringe');
  });

  it('a closed container is documented as accepting override of a token that is not a root', () => {
    const text = guideText('guide/profiles.md');
    expect(text).toMatch(/override\(\)[^\n]*not a root[^\n]*accept/i);
    expect(text).toMatch(/unlike the plan|differs from the plan|the plan (for the next major )?asked for a refusal/i);
  });

  it('the busy row of the error reference and the state table list what the source refuses', () => {
    const row = errorEntry('NEO_CONTAINER_BUSY');
    expect(row).toContain('`resolve`, `initialize`, `destroy`, `createScope`, `override` and `clearOverrides` during a reconfiguration');
    expect(row).toContain('`override`, `clearOverrides` and `createScope` also while `initialize()` is running');
    expect(guideText('guide/container-states.md')).not.toContain('Not checked here');
  });

  it('the alternatives page names NEO_TOKEN_BOUNDARY_UNSUPPORTED for an undeclared token boundary', () => {
    const text = guideText('guide/comparison.md');
    expect(text).not.toContain('generator/tokensManifest.ts:251');
    expect(text).toContain('an undeclared boundary is reported with `NEO_TOKEN_BOUNDARY_UNSUPPORTED`');
    expect(text).not.toContain('packages/core/');
  });

  it('T20 configuration page refuses a definePartialConfig call inside extends', () => {
    const page = guideText('api/configuration.md');
    const row = page.split('\n').find((line) => line.startsWith('| `extends` |')) ?? '';
    const errorRow = errorEntry('NEO_CONFIG_UNSUPPORTED');

    expect(page).not.toContain('is not refused');
    expect(row).toContain('definePartialConfig(...)');
    expect(errorRow).toContain('a `definePartialConfig(...)` call inside `extends`');
  });

  it('T20 configuration page lists the provider shapes', () => {
    const page = guideText('api/configuration.md');
    const row = page.split('\n').find((line) => line.startsWith('| `provider` |')) ?? '';
    const errorRow = errorEntry('NEO_CONFIG_UNSUPPORTED');

    expect(row).toContain('A class name');
    expect(row).toContain('a conditional');
    expect(row).toContain('a parenthesised name');
    expect(row).toContain('an `as` cast');
    expect(row).toContain('a non-null assertion');
    expect(errorRow).toContain('a `provider` that is not a class name or a namespace member');
  });

  it('the migration table does not tell you to create a scope after destroy', () => {
    // The row is on Upgrading, and on the contributor table that holds the full rows.
    const table = path.join(repoRoot, 'contributing/release/breaking-changes.md');
    expect(existsSync(table), 'missing contributing/release/breaking-changes.md').toBe(true);
    const pages = [guideText('guide/upgrading.md'), existsSync(table) ? readFileSync(table, 'utf8') : ''];
    for (const text of pages) {
      const row = text.split('\n').find((line) => line.startsWith('|') && line.includes('createScope') && line.includes('`destroy()` is final')) ?? '';
      expect(row).not.toContain('Create a new scope');
      expect(row).toContain('keep alive');
    }
  });
});

describe('T20-R the receiver section of the resolving guide', () => {
  const RECEIVER_HEADING = '## Where the build checks `resolve`';
  const RECEIVER_INCLUDE = '<<< @/../examples/production-http/src/container.ts#bind';
  const EXAMPLES = '<<< @/../examples/new-api/';

  /** The receiver section of resolving.md: from its H2 to the end of the page, it is the last H2. */
  function receiverSection(): string {
    const page = guideText('guide/resolving.md');
    const start = page.indexOf(`${RECEIVER_HEADING}\n`);
    expect(start, 'missing the receiver section').toBeGreaterThanOrEqual(0);
    expect(page.indexOf('\n## ', start + 1), 'the receiver section is the last H2 of resolving.md').toBe(-1);
    return page.slice(start);
  }

  function includedFiles(section: string, folder: string): string[] {
    return [...section.matchAll(new RegExp(`^${EXAMPLES}${folder}([\\w-]+\\.ts)`, 'gm'))].map((match) => match[1] ?? '');
  }

  it('T20-R1 resolving receiver forms build or fail NEO_UNKNOWN_CONTAINER', async () => {
    const section = receiverSection();
    // The working form is the region of the pilot example, built and run by tests/e2e/production-http.test.ts.
    expect(section).toContain(RECEIVER_INCLUDE);
    expect(readFileSync(path.join(repoRoot, 'examples/production-http/src/container.ts'), 'utf8')).toContain('// #region bind');

    // The unsupported forms are files of examples/new-api/errors, the compatible one a file of examples/new-api.
    const unsupported = includedFiles(section, 'errors/');
    const compatible = [...section.matchAll(/^<<< @\/\.\.\/examples\/new-api\/(receiver-compatible\.ts)/gm)].map((match) => match[1] ?? '');
    expect(unsupported.sort()).toEqual(['receiver-field.ts', 'receiver-function.ts', 'receiver-parameter.ts', 'receiver-property.ts']);
    expect(compatible).toEqual(['receiver-compatible.ts']);

    for (const name of unsupported) {
      const source = readFileSync(path.join(examplesDir, 'errors', name), 'utf8');
      const outcome = await executeFixture(source, STRICT);
      expect(outcome, name).toMatchObject({ phase: 'build' });
      if (outcome.phase === 'build') expect(outcome.diagnostic, name).toContain('NEO_UNKNOWN_CONTAINER');
    }

    // The plugin judges the usages: its warning reaches console.warn when the bundler context has no warn.
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const warned = await executeFixture(example('receiver-compatible.ts'), { validation: 'compatible' });
      expect(warned, JSON.stringify(warned)).toMatchObject({ phase: 'ok' });
      const unknown = warnings.mock.calls.map((call) => String(call[0])).filter((text) => text.includes('NEO_UNKNOWN_CONTAINER'));
      expect(unknown).toHaveLength(1);
    } finally {
      warnings.mockRestore();
    }
  }, 60_000);

  it('T20-R3 resolving typeof form builds', async () => {
    const section = receiverSection();
    const followed = section.slice(section.indexOf('It follows:'), section.indexOf('Bind a scope'));
    const changelog = readFileSync(path.join(repoRoot, 'contributing/release/candidate-changelog.md'), 'utf8');
    const entries = changelog.split('\n').filter((line) => line.startsWith('- ') && line.includes('`typeof'));

    expect(followed).toMatch(/^- [^\n]*`typeof`/m);
    expect(section).toContain('trusts the annotation');
    expect(section.split('\n').filter((line) => line.startsWith(`${EXAMPLES}receiver-typeof.ts`))).toHaveLength(1);
    const outcome = await executeFixture(example('receiver-typeof.ts'), STRICT);
    expect(outcome, JSON.stringify(outcome)).toMatchObject({ phase: 'ok' });
    expect((outcome.phase === 'ok' ? (outcome.value as object) : undefined)?.constructor.name).toBe('Repo');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatch(/\*\*Breaking\*\* \[MG-35\]/);
    expect(entries[0]).toContain('NEO_MISSING_PROVIDER');
  }, 60_000);

  it('T20-R2 getting-started links to the receiver section and no page cites a line of resolutionUsages.ts', () => {
    expect(guideText('guide/quick-start.md')).toContain('(/guide/resolving#where-the-build-checks-resolve)');

    for (const page of ['api/errors.md', 'guide/container-states.md']) {
      expect(guideText(page), page).not.toMatch(/resolutionUsages\.ts:\d+/);
    }
  });
});

describe('T20-ENV env isolation', () => {
  it('a test can stub NODE_ENV to production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(process.env.NODE_ENV).toBe('production');
  });

  it('T20-ENV the env of a test does not reach the next one', () => {
    expect(process.env.NODE_ENV).toBe(loadTimeNodeEnv);
  });
});
