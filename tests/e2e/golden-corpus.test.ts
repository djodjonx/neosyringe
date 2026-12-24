import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { skipOnNative } from './helpers/native-skip';
import {
  DEBUGS,
  EMITTERS,
  EXPECTED_DIR,
  GOLDEN_ROOT,
  REPO_ROOT,
  RUNTIME_CODES,
  diagnosticCodes,
  entryOf,
  goldenCases,
  sourceDirOf,
  sourceFilesOf,
  storedLayout,
  type GoldenCase,
} from './helpers/golden-corpus';
import {
  cliReportOf,
  copiesOf,
  diagnosticsOf,
  generatedCode,
  isInside,
  pluginOutputOf,
  tokensManifestOf,
  transformerOutputOf,
} from './helpers/golden-outputs';

// GWEN golden corpus (#311): every output of analyse-and-generate for a fixed set of sources is stored under
// tests/golden/expected and compared byte for byte. `pnpm golden:update` rewrites the stored files; CI never does:
// with CI set, vitest fails on a missing file and writes nothing. Needs a fresh `pnpm build` for the plugin cases.
//
// A case is a container source file of `examples/` with every local file it imports, copied under
// `sources/<case>/` with the same layout below their common directory, and named by the path of the container
// below `examples/` with `/` as `-` and no extension (`setup-vite-src-container`). Third-party imports resolve from
// the repository `node_modules`. `diag-<code>` and the cases of CONFIG_CASES are written for the corpus.

const SLOW = 900_000;

/** `GOLDEN_CASES=a,b` restricts a run to those cases. The check of a missing file uses it to stay short. */
function selectedCases(): GoldenCase[] {
  const only = (process.env.GOLDEN_CASES ?? '').split(',').filter((name) => name !== '');
  return goldenCases().filter((golden) => only.length === 0 || only.includes(golden.name));
}

function stored(golden: GoldenCase, file: string): string {
  return path.join(EXPECTED_DIR, golden.name, file);
}

function hasSource(golden: GoldenCase): boolean {
  const present = existsSync(entryOf(golden));
  expect.soft(present, `case ${golden.name}: missing source sources/${golden.name}/${golden.entry}`).toBe(true);
  return present;
}

async function lock(text: string, file: string, label: string): Promise<void> {
  await expect.soft(text, label).toMatchFileSnapshot(file, label);
}

describe('golden corpus', () => {
  it('generated code of every case and variant', async () => {
    for (const golden of selectedCases()) {
      if (!hasSource(golden)) continue;
      for (const emitter of EMITTERS) {
        for (const debug of DEBUGS) {
          const variant = `${emitter}.${debug}`;
          await lock(generatedCode(golden, emitter, debug), stored(golden, `generated.${variant}.ts`), `case ${golden.name}, variant ${variant}`);
        }
      }
    }
  }, SLOW);

  it('copy mappings of every case and emitter', async () => {
    for (const golden of selectedCases()) {
      if (!hasSource(golden)) continue;
      for (const emitter of EMITTERS) {
        await lock(copiesOf(golden, emitter), stored(golden, `copies.${emitter}.json`), `case ${golden.name}, emitter ${emitter}`);
      }
    }
  }, SLOW);

  it('plugin output and map of every case', async () => {
    for (const golden of selectedCases()) {
      if (!hasSource(golden)) continue;
      const output = await pluginOutputOf(golden);
      await lock(output.code, stored(golden, 'plugin.js'), `case ${golden.name}, plugin output`);
      await lock(output.map, stored(golden, 'plugin.js.map'), `case ${golden.name}, plugin map`);
    }
  }, SLOW);

  it.skipIf(skipOnNative('the tsc transformer (ts-patch) is refused on 7.1: it runs on a classic program'))('transformer output of every case', async () => {
    for (const golden of selectedCases()) {
      if (!hasSource(golden)) continue;
      await lock(await transformerOutputOf(golden), stored(golden, 'transformer.js'), `case ${golden.name}, transformer output`);
    }
  }, SLOW);

  it('diagnostics of every case, start 0 and end of file included', async () => {
    const starts = { zero: [] as string[], endOfFile: [] as string[], none: [] as string[] };
    for (const golden of selectedCases()) {
      if (!hasSource(golden)) continue;
      const text = diagnosticsOf(golden);
      await lock(text, stored(golden, 'diagnostics.json'), `case ${golden.name}, diagnostics`);
      const rows = JSON.parse(text) as { start: number; file: string }[];
      if (rows.length === 0) starts.none.push(golden.name);
      for (const row of rows) {
        if (row.start === 0) starts.zero.push(golden.name);
        const source = readFileSync(path.join(GOLDEN_ROOT, row.file), 'utf8');
        if (row.start === source.length) starts.endOfFile.push(golden.name);
      }
    }
    if (process.env.GOLDEN_CASES) return;
    expect.soft(starts.zero, 'no case has a diagnostic at start 0').not.toEqual([]);
    expect.soft(starts.endOfFile, 'no case has a diagnostic at start = end of file').not.toEqual([]);
    expect.soft(starts.none, 'no case has zero diagnostics').not.toEqual([]);
  }, SLOW);

  it('cli report of the corpus project', async () => {
    expect(existsSync(path.join(GOLDEN_ROOT, 'tsconfig.json')), 'the corpus project has no tests/golden/tsconfig.json').toBe(true);
    await lock(cliReportOf(), path.join(EXPECTED_DIR, 'cli-report.json'), 'cli report of the corpus project');
  }, SLOW);

  it('tokens manifest of the corpus project', async () => {
    for (const golden of selectedCases()) {
      if (!hasSource(golden)) continue;
      await lock(tokensManifestOf(golden), path.join(EXPECTED_DIR, 'tokens-manifest', `${golden.name}.json`), `case ${golden.name}, tokens manifest`);
    }
  }, SLOW);

  it('stored files are portable: no absolute path, no backslash in path fields', () => {
    const files = storedFiles(EXPECTED_DIR);
    expect(files, 'no stored file under tests/golden/expected').not.toEqual([]);
    const absolute = /(?:^|[\s"'(=])(?:\/(?:Users|home|var|tmp|private|root|opt)\/|[A-Za-z]:[\\/])/;
    const leaks: string[] = [];
    const backslashes: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const name = path.relative(GOLDEN_ROOT, file).split(path.sep).join('/');
      if (absolute.test(text) || text.includes(tmpdir()) || text.includes(REPO_ROOT)) leaks.push(name);
      if (name.endsWith('plugin.js.map')) {
        const map = JSON.parse(text) as { sources?: string[]; file?: string } | null;
        for (const field of [...(map?.sources ?? []), map?.file ?? '']) if (field.includes('\\')) backslashes.push(`${name}: ${field}`);
      }
      if (name.endsWith('diagnostics.json') || name.endsWith('cli-report.json')) {
        collectPaths(JSON.parse(text) as unknown).filter((value) => value.includes('\\')).forEach((value) => backslashes.push(`${name}: ${value}`));
      }
    }
    expect(leaks, 'stored files that hold an absolute path or the temp dir').toEqual([]);
    expect(backslashes, 'path fields that hold a backslash').toEqual([]);
  });

  it('corpus covers every example, code, profile and mode', () => {
    const misses: string[] = [];
    const cases = goldenCases();

    // Every example with a defineBuilderConfig call has its case: the container and every local file it imports, byte for byte.
    for (const golden of cases.filter((item) => item.kind === 'example')) {
      for (const [from, to] of storedLayout(golden.closure ?? [])) {
        const copy = path.join(sourceDirOf(golden), to);
        if (!existsSync(copy)) misses.push(`example ${golden.example}: no source sources/${golden.name}/${to}`);
        else if (!readFileSync(copy).equals(readFileSync(path.join(REPO_ROOT, from)))) misses.push(`example ${golden.example}: sources/${golden.name}/${to} differs from ${from}`);
      }
    }

    // One source per DiagnosticCode. The 15 build-time codes appear in one stored diagnostics.json, the 2 run-time codes in one generated file.
    const storedText = (pattern: RegExp): string[] => storedFiles(EXPECTED_DIR).filter((file) => pattern.test(file)).map((file) => readFileSync(file, 'utf8'));
    const diagnostics = storedText(/diagnostics\.json$/).join('\n');
    const generated = storedText(/generated\.[a-z]+\.(?:on|off)\.ts$/).join('\n');
    for (const code of diagnosticCodes()) {
      if (!existsSync(entryOf({ name: `diag-${code}`, kind: 'diagnostic', entry: 'container.ts' }))) misses.push(`code ${code}: no source sources/diag-${code}`);
      const runtime = (RUNTIME_CODES as readonly string[]).includes(code);
      if (runtime && !generated.includes(code)) misses.push(`code ${code}: in no generated.*.ts`);
      if (!runtime && !diagnostics.includes(`"code": "${code}"`)) misses.push(`code ${code}: in no diagnostics.json`);
    }

    // Profile and mode: the literal is written in the config of one source.
    const literals = new Set<string>();
    for (const golden of cases) {
      for (const file of sourceFilesOf(golden)) collectConfigLiterals(readFileSync(file, 'utf8'), literals);
    }
    for (const wanted of ['profile:full', 'profile:minimal', 'mode:open', 'mode:closed']) {
      if (!literals.has(wanted)) misses.push(`config literal ${wanted.replace(':', ': ')}: in no source`);
    }

    // A case with no diagnostic.
    if (!storedFiles(EXPECTED_DIR).some((file) => file.endsWith('diagnostics.json') && readFileSync(file, 'utf8').trim() === '[]')) {
      misses.push('no case with zero diagnostics');
    }
    expect(misses, 'corpus misses').toEqual([]);
  });

  // The NestJS example is an ES module: its imports name `.js` files, and the case still holds the `.ts` files behind them.
  it('NestJS case keeps five files', () => {
    const golden = goldenCases().find((item) => item.name === 'nestjs-src-di-container');
    const files = [
      'di/container.ts',
      'domain/cat.entity.ts',
      'domain/cats.service.ts',
      'domain/i-cat-repository.ts',
      'infrastructure/in-memory-cat.repository.ts',
    ];
    expect([...(golden?.closure ?? [])].sort()).toEqual(files.map((file) => `examples/nestjs/src/${file}`));
    if (golden === undefined) return;
    let imports = 0;
    for (const file of files) {
      const text = readFileSync(path.join(sourceDirOf(golden), file), 'utf8');
      for (const match of text.matchAll(/^import\b[^\n]*\bfrom '(\.{1,2}\/[^'\n]*)';$/gm)) {
        const specifier = match[1] ?? '';
        imports += 1;
        expect(specifier, `${file}: ${specifier}`).toMatch(/\.js$/);
        expect(files, `${file}: ${specifier}`).toContain(path.posix.join(path.posix.dirname(file), specifier.replace(/\.js$/, '.ts')));
      }
    }
    expect(imports, 'the case imports its own files').toBeGreaterThanOrEqual(4);
    expect(readFileSync(stored(golden, 'diagnostics.json'), 'utf8').trim()).toBe('[]');
  });

  // The container of the Deno example imports with `.ts`: its case holds what it imports, like the one of Bun.
  it('the Bun and Deno containers are cases of the corpus', () => {
    const cases = goldenCases();
    for (const runtime of ['bun', 'deno']) {
      const golden = cases.find((item) => item.name === `setup-${runtime}-src-container`);
      const local = ['container.ts', 'services/logger.ts', 'services/user.service.ts'];
      expect(golden?.closure, runtime).toEqual(local.map((file) => `examples/setup/${runtime}/src/${file}`));
      if (golden === undefined) continue;
      expect(sourceFilesOf(golden).map((file) => path.relative(sourceDirOf(golden), file).split(path.sep).join('/')), runtime).toEqual(local);
      expect(readFileSync(stored(golden, 'diagnostics.json'), 'utf8').trim(), runtime).toBe('[]');
      expect(readFileSync(stored(golden, 'generated.reference.off.ts'), 'utf8'), runtime).toMatch(/new Import_\d+\.ConsoleLogger\(\)/);
    }
  });

  it.skipIf(process.env.GOLDEN_CHILD === '1')('a missing stored file fails under CI and is not written', () => {
    expect(existsSync(GOLDEN_ROOT), 'tests/golden does not exist').toBe(true);
    if (!existsSync(GOLDEN_ROOT)) return;
    const golden = goldenCases().find((item) => item.name === 'diag-NEO_CYCLE');
    expect(golden, 'case diag-NEO_CYCLE is not in the corpus').toBeDefined();
    const name = golden?.name ?? '';
    const oneFile = `expected/${name}/generated.reference.off.ts`;
    const wholeCase = `expected/${name}`;
    for (const missing of [oneFile, wholeCase]) {
      const copy = mkdtempSync(path.join(tmpdir(), 'neosyringe-golden-ci-'));
      try {
        const root = path.join(copy, 'golden');
        cpSync(GOLDEN_ROOT, root, { recursive: true });
        // The copy reads the packages of this checkout, not the ones two levels above it.
        const tsconfigPath = path.join(root, 'tsconfig.json');
        const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf8')) as { compilerOptions: { paths: Record<string, string[]> } };
        tsconfig.compilerOptions.paths['@djodjonx/neosyringe'] = [path.join(REPO_ROOT, 'packages/neosyringe/src')];
        writeFileSync(tsconfigPath, JSON.stringify(tsconfig));
        rmSync(path.join(root, missing), { recursive: true, force: true });
        const run = spawnSync(
          process.execPath,
          [path.join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'), 'run', 'tests/e2e/golden-corpus.test.ts', '-t', 'generated code of every case and variant'],
          {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            env: { ...process.env, CI: '1', GOLDEN_ROOT: root, GOLDEN_CASES: name, GOLDEN_CHILD: '1' },
            timeout: 300_000,
          },
        );
        const output = `${run.stdout}\n${run.stderr}`;
        expect(run.status, `${missing}: the child run must fail\n${output}`).not.toBe(0);
        expect(output, `${missing}: the failure must name the case`).toContain(name);
        expect(existsSync(path.join(root, missing)), `${missing}: the file must not be written`).toBe(false);
      } finally {
        rmSync(copy, { recursive: true, force: true });
      }
    }
  }, SLOW);

  it('declarations are written below the scratch dir only, on every platform', () => {
    // On Windows the temp dir and the checkout may sit on two drives: path.relative then gives an absolute path, with no `..`.
    expect(isInside('C:\\Temp\\scratch', 'C:/Temp/scratch/dist/kit.d.ts', path.win32)).toBe(true);
    expect(isInside('C:\\Temp\\scratch', 'D:/a/repo/packages/neosyringe/src/index.d.ts', path.win32), 'another drive').toBe(false);
    expect(isInside('C:\\Temp\\scratch', 'C:/Users/packages/neosyringe/src/index.d.ts', path.win32), 'same drive, above').toBe(false);
    expect(isInside('/tmp/scratch', '/tmp/scratch/dist/kit.d.ts', path.posix)).toBe(true);
    expect(isInside('/tmp/scratch', '/repo/packages/neosyringe/src/index.d.ts', path.posix)).toBe(false);
  });

  it('a run of the corpus writes nothing under packages/*/src', () => {
    // `pnpm build` is older than a rewritten source: scripts/ci/consumer-dist.mjs then refuses the build output.
    const snapshot = (): string[] => {
      const lines: string[] = [];
      const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else lines.push(`${path.relative(REPO_ROOT, full)} ${String(statSync(full).mtimeMs)}`);
        }
      };
      for (const pkg of readdirSync(path.join(REPO_ROOT, 'packages'))) {
        const src = path.join(REPO_ROOT, 'packages', pkg, 'src');
        if (existsSync(src)) walk(src);
      }
      return lines.sort();
    };
    const before = snapshot();
    for (const golden of goldenCases().filter((item) => ['production-http-src-container', 'diag-NEO_CYCLE'].includes(item.name))) {
      tokensManifestOf(golden);
    }
    expect(snapshot(), 'a file under packages/*/src was written or added').toEqual(before);
  }, SLOW);

  it('golden:update script and workflows', () => {
    const manifest = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
    expect(manifest.scripts['golden:update'], 'package.json has no golden:update script').toBe('vitest run tests/e2e/golden-corpus.test.ts -u');

    const workflows = path.join(REPO_ROOT, '.github/workflows');
    const callers = readdirSync(workflows)
      .filter((file) => /\.ya?ml$/.test(file) && readFileSync(path.join(workflows, file), 'utf8').includes('golden:update'));
    expect(callers, 'workflows that call golden:update').toEqual([]);

    const tsconfig = JSON.parse(readFileSync(path.join(REPO_ROOT, 'tsconfig.json'), 'utf8')) as { exclude?: string[] };
    expect(tsconfig.exclude ?? [], 'tsconfig.json must leave tests/golden out of the typecheck').toContain('tests/golden');
    const oxlint = JSON.parse(readFileSync(path.join(REPO_ROOT, '.oxlintrc.json'), 'utf8')) as { ignorePatterns?: string[] };
    expect(oxlint.ignorePatterns ?? [], '.oxlintrc.json must leave tests/golden out of the lint').toContain('tests/golden/**');

    // The two CI jobs that matter run the whole of tests/e2e through this script.
    expect(manifest.scripts['test:e2e']).toBe('vitest run tests/e2e');
    const ci = readFileSync(path.join(workflows, 'ci.yml'), 'utf8');
    expect(ci.match(/run: pnpm test:e2e/g)?.length ?? 0, 'ci.yml jobs that run pnpm test:e2e').toBeGreaterThanOrEqual(2);
  });
});

function storedFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...storedFiles(full));
    else found.push(full);
  }
  return found.sort();
}

/** Every string of a JSON value that is the value of a `file`, `containerFile` or `exportPath` key. */
function collectPaths(value: unknown, key = ''): string[] {
  if (typeof value === 'string') return ['file', 'containerFile', 'exportPath'].includes(key) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((item) => collectPaths(item, key));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([name, item]) => collectPaths(item, name));
  }
  return [];
}

/** `runtime: { profile: 'full' }` and `optimization: { mode: 'open' }` as `profile:full` and `mode:open`. Comments do not count. */
function collectConfigLiterals(text: string, into: Set<string>): void {
  const source = ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && ts.isStringLiteral(node.initializer)) {
      const owner = node.parent.parent;
      const ownerName = ts.isPropertyAssignment(owner) && ts.isIdentifier(owner.name) ? owner.name.text : '';
      if (node.name.text === 'profile' && ownerName === 'runtime') into.add(`profile:${node.initializer.text}`);
      if (node.name.text === 'mode' && ownerName === 'optimization') into.add(`mode:${node.initializer.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}
