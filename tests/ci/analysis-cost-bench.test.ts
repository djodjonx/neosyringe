import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const libFile = path.join(root, 'tests/bench/lib/analysis-cost.mjs');
const wrapperFile = path.join(root, 'tests/bench/lib/counting-view.mjs');
const TIMEOUT = 300_000;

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
