import { type ChildProcess, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const libFile = path.join(root, 'tests/bench/lib/analysis-cost.mjs');
const wrapperFile = path.join(root, 'tests/bench/lib/counting-view.mjs');
const benchScript = path.join(root, 'tests/bench/analysis-cost.mjs');
const budgetScript = path.join(root, 'scripts/ci/analysis-budget.mjs');
const TIMEOUT = 300_000;
/** A real run of a script that measures the golden corpus in every process takes minutes: the test must reach its assertion. */
const REAL_TIMEOUT = 900_000;

const BINDINGS = ['typescript-classic', 'typescript-native'] as const;
type Binding = (typeof BINDINGS)[number];

interface Row {
  binding: string;
  project: string;
  files: number;
  analysisMs: number;
  compilerCalls: number;
  sessionOpenMs: number;
}

interface Loaded {
  dispose(): void;
}

interface Options {
  registrations: number[];
  repetitions: number;
  warmups: number;
  golden: boolean;
}

interface Lib {
  REGISTRATIONS_LARGE: number;
  loadCompilers(): Promise<Loaded>;
  measureAnalysisCost(loaded: Loaded, options: Options): Promise<Row[]>;
  countCalls(loaded: Loaded, binding: Binding, registrations: number, options?: { noLib?: boolean }): Promise<number>;
  countRegistrations(loaded: Loaded, binding: Binding, registrations: number): Promise<number>;
}

interface Counting {
  countingView(view: unknown): { view: { syntax: Record<string, (...args: unknown[]) => unknown> }; calls(): number };
}

const opened: Loaded[] = [];

afterAll(() => {
  for (const loaded of opened.splice(0)) loaded.dispose();
});

async function lib(): Promise<Lib> {
  expect(existsSync(libFile), 'tests/bench/lib/analysis-cost.mjs exists').toBe(true);
  return (await import(pathToFileURL(libFile).href)) as Lib;
}

async function loaded(surface: Lib): Promise<Loaded> {
  const compilers = await surface.loadCompilers();
  opened.push(compilers);
  return compilers;
}

const running = new Set<ChildProcess>();

afterEach(() => {
  for (const child of running) child.kill();
  running.clear();
});

interface Ran {
  status: number | null;
  stdout: string;
  output: string;
}

/** Runs a script of this checkout for real. Not `spawnSync`: the bench takes long enough to starve the test worker. */
function runNode(script: string, args: string[]): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd: root });
    running.add(child);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => {
      running.delete(child);
      resolve({ status, stdout, output: stdout + stderr });
    });
  });
}

const namesOf = (rows: Row[]): string[] => rows.map((row) => `${row.binding}|${row.project}`).sort();

/** The rows of a bench with no golden part. */
const GENERATED_ONLY = ['typescript-classic|generated-500', 'typescript-native|generated-500'];

/** The rows of the `ANALYSIS_ROWS` line of the budget script. */
function printedRows(stdout: string): Row[] {
  const line = stdout.split('\n').find((item) => item.startsWith('ANALYSIS_ROWS '));
  if (line === undefined) throw new Error(`no ANALYSIS_ROWS line: ${stdout}`);
  return JSON.parse(line.slice('ANALYSIS_ROWS '.length)) as Row[];
}

function sourceFiles(directory: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) found.push(...sourceFiles(full));
    else if (name.endsWith('.ts') || name.endsWith('.mts') || name.endsWith('.js') || name.endsWith('.mjs')) found.push(full);
  }
  return found;
}

describe('analysis cost bench', () => {
  it('builds one row per binding and project with the seam fields', async () => {
    const surface = await lib();
    const compilers = await loaded(surface);
    const large = surface.REGISTRATIONS_LARGE;
    const rows = await surface.measureAnalysisCost(compilers, { registrations: [large], repetitions: 1, warmups: 0, golden: true });
    expect(rows.map((row) => `${row.binding}|${row.project}`).sort()).toEqual([
      'typescript-classic|generated-' + large,
      'typescript-classic|golden',
      'typescript-native|generated-' + large,
      'typescript-native|golden',
    ]);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['analysisMs', 'binding', 'compilerCalls', 'files', 'project', 'sessionOpenMs']);
      expect(Number.isInteger(row.files) && row.files > 0, `${row.binding} ${row.project} files`).toBe(true);
      expect(Number.isInteger(row.compilerCalls) && row.compilerCalls > 0, `${row.binding} ${row.project} compilerCalls`).toBe(true);
      expect(Number.isFinite(row.analysisMs) && row.analysisMs > 0, `${row.binding} ${row.project} analysisMs`).toBe(true);
      expect(Number.isFinite(row.sessionOpenMs) && row.sessionOpenMs > 0, `${row.binding} ${row.project} sessionOpenMs`).toBe(true);
    }
    // The golden row sums the corpus: it holds more files than the generated project (a container file and a service file).
    const filesOf = (binding: string, project: string): number => rows.find((row) => row.binding === binding && row.project === project)?.files ?? 0;
    for (const binding of BINDINGS) expect(filesOf(binding, 'golden')).toBeGreaterThan(filesOf(binding, `generated-${large}`));
    expect(filesOf('typescript-classic', 'golden')).toBe(filesOf('typescript-native', 'golden'));
  }, TIMEOUT);

  it('the large project holds REGISTRATIONS_LARGE registrations, at least 500', async () => {
    const surface = await lib();
    const compilers = await loaded(surface);
    expect(surface.REGISTRATIONS_LARGE).toBeGreaterThanOrEqual(500);
    for (const binding of BINDINGS) {
      expect(await surface.countRegistrations(compilers, binding, surface.REGISTRATIONS_LARGE), binding).toBe(surface.REGISTRATIONS_LARGE);
    }
  }, TIMEOUT);

  it('both bindings count the same exact calls on a fixed project', async () => {
    expect(existsSync(wrapperFile), 'tests/bench/lib/counting-view.mjs exists').toBe(true);
    // The wrapper counts every method call on syntax and semantics: three calls on a stub give three.
    const counting = (await import(pathToFileURL(wrapperFile).href)) as Counting;
    const stub = { syntax: { a: () => 1, b: () => 2 }, semantics: { c: () => 3 }, revision: 'r', close: () => undefined };
    const wrapped = counting.countingView(stub);
    wrapped.view.syntax.a();
    wrapped.view.syntax.a();
    wrapped.view.syntax.b();
    expect(wrapped.calls()).toBe(3);

    const surface = await lib();
    const compilers = await loaded(surface);
    // The fixed project reads no default library: the two compilers ship different library files, and the analyzer reads their declarations.
    const fixed = { noLib: true };
    const classic = await surface.countCalls(compilers, 'typescript-classic', 5, fixed);
    const native = await surface.countCalls(compilers, 'typescript-native', 5, fixed);
    expect(classic).toBeGreaterThan(0);
    expect(native).toBe(classic);
    // A second project of another size counts another number: the count follows the work.
    expect(await surface.countCalls(compilers, 'typescript-classic', 10, fixed)).toBeGreaterThan(classic);
  }, TIMEOUT);

  it('the bench script measures only the generated project with --no-golden and the four rows without it', async () => {
    const short = await runNode(benchScript, ['--json', '--no-golden']);
    expect(short.status, short.output).toBe(0);
    expect(namesOf(JSON.parse(short.stdout) as Row[])).toEqual(GENERATED_ONLY);
    const refused = await runNode(benchScript, ['--golden']);
    expect(refused.status, refused.output).toBe(2);
    expect(refused.output).toContain('[--no-golden]');

    // Without the option: a copy of the script beside the real library, with one timed run only. The golden corpus is not measured here (the first
    // test of this file measures real golden rows): the copy gets stand-in golden rows, only when the options of the script ask for them.
    const dir = mkdtempSync(path.join(tmpdir(), 'analysis-bench-script-'));
    try {
      mkdirSync(path.join(dir, 'lib'));
      const script = path.join(dir, 'analysis-cost.mjs');
      cpSync(benchScript, script);
      const real = JSON.stringify(pathToFileURL(libFile).href);
      writeFileSync(
        path.join(dir, 'lib/analysis-cost.mjs'),
        [
          `import { BINDINGS, GOLDEN_PROJECT, measureAnalysisCost as measure } from ${real};`,
          `export * from ${real};`,
          'const standIn = (binding) => ({ binding, project: GOLDEN_PROJECT, files: 1, analysisMs: 1, compilerCalls: 1, sessionOpenMs: 1 });',
          'export const measureAnalysisCost = async (loaded, options) => {',
          '  const rows = await measure(loaded, { ...options, golden: false, repetitions: 1, warmups: 0 });',
          '  return options.golden === false ? rows : [...BINDINGS.map(standIn), ...rows];',
          '};',
          '',
        ].join('\n'),
      );
      const full = await runNode(script, ['--json']);
      expect(full.status, full.output).toBe(0);
      expect(namesOf(JSON.parse(full.stdout) as Row[])).toEqual([
        'typescript-classic|generated-500',
        'typescript-classic|golden',
        'typescript-native|generated-500',
        'typescript-native|golden',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, REAL_TIMEOUT);

  it('a real measure writes five reports with no golden row', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'analysis-measure-'));
    try {
      const out = path.join(dir, 'report-1.json');
      const result = await runNode(budgetScript, ['--measure', '1', '--out', out]);
      expect(result.status, result.output).toBe(0);
      const report = JSON.parse(readFileSync(out, 'utf8')) as { measures: Row[][] };
      expect(report.measures.map(namesOf)).toEqual(Array.from({ length: 5 }, () => GENERATED_ONLY));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, REAL_TIMEOUT);

  it('a real run by hand measures no golden row', async () => {
    for (const args of [[], ['--report-only']]) {
      const result = await runNode(budgetScript, args);
      expect(result.status, result.output).toBe(0);
      expect(namesOf(printedRows(result.stdout)), `options: ${args.join(' ')}`).toEqual(GENERATED_ONLY);
    }
  }, REAL_TIMEOUT);

  it('no package source imports the counting wrapper', () => {
    expect(existsSync(wrapperFile), 'tests/bench/lib/counting-view.mjs exists').toBe(true);
    const packages = path.join(root, 'packages');
    const offenders: string[] = [];
    for (const name of readdirSync(packages)) {
      const src = path.join(packages, name, 'src');
      if (!existsSync(src)) continue;
      for (const file of sourceFiles(src)) {
        const text = readFileSync(file, 'utf8');
        if (/counting-view|analysis-cost/.test(text)) offenders.push(path.relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });
});
