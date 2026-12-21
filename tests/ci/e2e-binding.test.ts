import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The e2e suite runs on TypeScript 7.1.2 in the job `TypeScript 7.1` (NEOSYRINGE_EXPECT_BINDING=typescript-native).
// These tests pin the three rules that make that run mean something: the binding of each e2e file is the expected one,
// a skip tied to the native run goes through one helper, and no file hands the Analyzer a classic program.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const E2E = path.join(root, 'tests/e2e');

interface Source {
  /** Relative to tests/e2e, with `/`. */
  file: string;
  text: string;
}

/** Every .ts, .mjs and .cjs under tests/e2e, but the fixtures and the stored snapshots. */
function sources(dir: string = E2E): Source[] {
  const found: Source[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__snapshots__' || entry.name === 'fixtures') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sources(full));
    else if (/\.(ts|mjs|cjs)$/.test(entry.name)) {
      found.push({ file: path.relative(E2E, full).split(path.sep).join('/'), text: readFileSync(full, 'utf8') });
    }
  }
  return found.sort((a, b) => a.file.localeCompare(b.file));
}

/** The text without `//` comments, so a comment that names a skip or a helper counts for nothing. */
function code(text: string): string {
  return text.split('\n').map((line) => line.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/\s.*$/, '')).join('\n');
}

describe('the e2e suite on the binding the job expects', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('an e2e file fails when the binding is not the expected one', () => {
    // The workspace of this run is classic (6.0.3 in CI, 5.9 on a machine): core selects `typescript-classic`.
    const env: NodeJS.ProcessEnv = { ...process.env, NEOSYRINGE_EXPECT_BINDING: 'typescript-native' };
    for (const key of Object.keys(env)) if (key.startsWith('VITEST')) delete env[key];
    const run = spawnSync(process.execPath, [path.join(root, 'node_modules/vitest/vitest.mjs'), 'run', 'tests/e2e/local-tokens.test.ts'], {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 120_000,
    });
    const output = `${run.stdout}\n${run.stderr}`;
    expect(run.status, output).not.toBe(0);
    expect(output).toContain('typescript-native');
    expect(output).toContain('typescript-classic');
  }, 130_000);

  it('skips in tests/e2e are the allow-list or skipOnNative', async () => {
    const helper = path.join(E2E, 'helpers/native-skip.ts');
    expect(existsSync(helper), 'tests/e2e/helpers/native-skip.ts').toBe(true);
    if (!existsSync(helper)) return;
    const { skipOnNative } = await import(helper) as { skipOnNative: (reason: string) => boolean };
    // The reason is mandatory, printed when the run is native, and the answer is true only then.
    expect(() => skipOnNative('')).toThrow(/reason/);
    expect(skipOnNative('no reason on a classic run')).toBe(false);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    vi.stubEnv('NEOSYRINGE_EXPECT_BINDING', 'typescript-native');
    expect(skipOnNative('the tsc transformer is refused on 7.1')).toBe(true);
    expect(info.mock.calls.flat().join('\n')).toContain('the tsc transformer is refused on 7.1');
    vi.stubEnv('NEOSYRINGE_EXPECT_BINDING', 'typescript-classic');
    expect(skipOnNative('the classic run keeps the test')).toBe(false);

    // A skip construct is the allow-list (the three that exist on the base), or a line that calls skipOnNative.
    const allowed = ['GOLDEN_CHILD', "process.platform === 'win32'", 'distTypesFile'];
    const construct = /\.(?:skip|skipIf|runIf|todo)\b|\b(?:xit|xtest|xdescribe)\(|\b(?:ctx|context|task)\.skip\(/;
    const problems: string[] = [];
    for (const { file, text } of sources()) {
      if (file === 'helpers/native-skip.ts') continue;
      code(text).split('\n').forEach((line, index) => {
        if (!construct.test(line)) return;
        if (line.includes('skipOnNative(') || allowed.some((token) => line.includes(token))) return;
        problems.push(`${file}:${index + 1}: ${line.trim()}`);
      });
      // The env of the job is read by the setup file and the helper, and by nothing else that decides to skip.
      if (/NEOSYRINGE_EXPECT_BINDING/.test(code(text)) && !['helpers/native-skip.ts', 'helpers/expect-binding.ts'].includes(file)) {
        problems.push(`${file}: reads NEOSYRINGE_EXPECT_BINDING`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('no e2e file builds a classic program for the Analyzer', () => {
    // The tsc transformer paths keep a classic program on purpose: the 7.1 run skips them with skipOnNative.
    const TRANSFORMER = ['helpers/golden-outputs.ts', 'helpers/t20-compat.ts'];
    const problems: string[] = [];
    for (const { file, text } of sources()) {
      if (file.endsWith('.mjs') || file.endsWith('.cjs')) continue;
      const body = code(text);
      const reachesCore = /\bnew Analyzer\(|\bsnapshotFor\(/.test(body) || TRANSFORMER.includes(file);
      if (!reachesCore) continue;
      const classic = /\bcreateProgram\(|\bcreateCompilerHost\(/.test(body);
      if (TRANSFORMER.includes(file)) {
        if (!body.includes('skipOnNative(')) problems.push(`${file}: a transformer path without skipOnNative`);
      } else if (classic) {
        problems.push(`${file}: builds a classic program and reaches core`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('each e2e file with an Analyzer opens it through program-view', () => {
    const all = sources().filter(({ file }) => file.endsWith('.ts'));
    const byFile = new Map(all.map((source) => [source.file, source]));
    const importsOf = (source: Source): string[] => {
      const found: string[] = [];
      for (const match of code(source.text).matchAll(/from\s+'(\.[^']*)'/g)) {
        const specifier = match[1] ?? '';
        const target = path.posix.join(path.posix.dirname(source.file), specifier);
        const resolved = [`${target}.ts`, `${target}/index.ts`].find((candidate) => byFile.has(candidate));
        if (resolved !== undefined) found.push(resolved);
      }
      return found;
    };
    const reaches = (start: string): boolean => {
      const seen = new Set<string>();
      const pending = [start];
      while (pending.length > 0) {
        const current = pending.pop();
        if (current === undefined || seen.has(current)) continue;
        if (current === 'helpers/program-view.ts') return true;
        seen.add(current);
        const source = byFile.get(current);
        if (source) pending.push(...importsOf(source));
      }
      return false;
    };
    expect(byFile.has('helpers/program-view.ts'), 'tests/e2e/helpers/program-view.ts').toBe(true);
    const view = byFile.get('helpers/program-view.ts')?.text ?? '';
    expect(code(view)).toContain('selectBinding(');
    expect(code(view)).toContain('.openView(');

    const named = [
      'generated-code.test.ts', 'generator-options.test.ts', 'inversify.test.ts', 'plain-facts.test.ts', 'snapshots.test.ts',
      't16-elagage.test.ts', 'local-tokens.test.ts', 'multi-file-tokens.test.ts', 'scoped.test.ts', 'span-hosts.test.ts',
      'standalone.test.ts', 't15-token-manifest.test.ts', 'tsyringe.test.ts', 'helpers/plain-facts.ts', 'helpers/golden-outputs.ts',
      'golden-corpus.test.ts',
    ];
    const withAnalyzer = all.filter(({ file, text }) => file !== 'helpers/program-view.ts' && /\bnew Analyzer\(|\bsnapshotFor\(/.test(code(text))).map(({ file }) => file);
    const missing = [...new Set([...named, ...withAnalyzer])].filter((file) => !reaches(file));
    expect(missing, 'files that reach core without program-view').toEqual([]);
    expect(named.filter((file) => !byFile.has(file)), 'files named here that do not exist').toEqual([]);
  });

  it('no e2e tsconfig fixture sets baseUrl', () => {
    // 7.1 removed `baseUrl`. The two files below hand their options to the classic compiler of the test itself, never to core.
    const classicOnly = ['t03-public-types.test.ts', 'helpers/t20-compat.ts'];
    const problems: string[] = [];
    for (const { file, text } of sources()) {
      if (classicOnly.includes(file)) continue;
      code(text).split('\n').forEach((line, index) => {
        if (/\bbaseUrl\b/.test(line)) problems.push(`${file}:${index + 1}`);
      });
    }
    expect(problems).toEqual([]);
  });
});
