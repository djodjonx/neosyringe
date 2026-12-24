import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bench = path.join(root, 'tests/bench/build-cost.mjs');
const scratch: string[] = [];

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'neosyringe-build-bench-test-'));
  scratch.push(dir);
  return dir;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(value: unknown, what: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${what} is not an object`);
  return value;
}

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${what} is not a list`);
  return value;
}

function json(file: string): Record<string, unknown> {
  return record(JSON.parse(readFileSync(file, 'utf8')), file);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** A folder whose `node_modules` holds the two packages of this repository, the way an installed baseline does. */
function baselineOfRepo(dir: string): string {
  const folder = path.join(dir, 'baseline');
  const scope = path.join(folder, 'node_modules', '@djodjonx');
  mkdirSync(scope, { recursive: true });
  symlinkSync(path.join(root, 'packages/unplugin'), path.join(scope, 'neosyringe-plugin'), 'junction');
  symlinkSync(path.join(root, 'packages/neosyringe'), path.join(scope, 'neosyringe'), 'junction');
  return folder;
}

/** Runs the bench with tiny settings; `tmp` is the only temporary folder it sees. */
function runBench(baseline: string, report: string, tmp: string) {
  return spawnSync(process.execPath, [bench], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      TMPDIR: tmp,
      TMP: tmp,
      TEMP: tmp,
      NODE_DISABLE_COMPILE_CACHE: '1',
      NEOSYRINGE_BUILD_BENCH_SIZES: '5,20',
      NEOSYRINGE_BUILD_BENCH_RUNS: '2',
      NEOSYRINGE_BUILD_BENCH_BASELINE: baseline,
      NEOSYRINGE_BUILD_BENCH_REPORT: report,
    },
  });
}

/** The rows of the measure table of the document, by its header. */
function measureRows(text: string): Record<string, string>[] {
  const header = ['services', 'build', 'ratio', 'reads', 'baseline reads'];
  const cells = (line: string): string[] => line.split('|').slice(1, -1).map((cell) => cell.trim());
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith('|') && cells(line).join() === header.join());
  if (start < 0) return [];
  const rows: Record<string, string>[] = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith('|')) break;
    const values = cells(line);
    rows.push(Object.fromEntries(header.map((name, index) => [name, values[index] ?? ''])));
  }
  return rows;
}

describe('build bench', () => {
  it('one cell per size', { timeout: 300_000 }, () => {
    expect(record(json(path.join(root, 'package.json')).scripts, 'scripts')['bench:build']).toBe('node tests/bench/build-cost.mjs');
    const dir = tempDir();
    const tmp = path.join(dir, 'tmp');
    mkdirSync(tmp);
    const report = path.join(dir, 'report.json');
    const run = runBench(baselineOfRepo(dir), report, tmp);
    expect(run.status, run.stderr).toBe(0);
    const version = json(path.join(root, 'packages/unplugin/package.json')).version;
    const cells = list(json(report).cells, 'cells').map((cell) => record(cell, 'cell'));
    expect(cells.map((cell) => cell.services)).toEqual([5, 20]);
    const readsBySize: number[] = [];
    for (const cell of cells) {
      expect(cell.route).toBe('esbuild plugin, classic binding');
      expect(cell.baseline).toBe(version);
      const wall = record(cell.wallMs, 'wallMs');
      const [baseline, candidate] = [wall.baseline, wall.candidate].map((side) => list(side, 'wall').map(Number));
      for (const side of [baseline!, candidate!]) {
        expect(side).toHaveLength(2);
        expect(side.every((ms) => ms > 0)).toBe(true);
      }
      expect(cell.ratio).toBeCloseTo(median(candidate!) / median(baseline!), 3);
      const reads = record(cell.reads, 'reads');
      // The two sides are the same packages: the same build reads the same files.
      expect(Number(reads.candidate)).toBeGreaterThan(0);
      expect(reads.candidate).toBe(reads.baseline);
      readsBySize.push(Number(reads.candidate));
    }
    expect(readsBySize[1]).toBeGreaterThan(readsBySize[0]!);
    expect(readdirSync(tmp), 'the bench removes what it creates').toEqual([]);

    const empty = path.join(dir, 'empty');
    mkdirSync(empty);
    const missing = path.join(dir, 'missing.json');
    const refused = runBench(empty, missing, tmp);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain(empty);
    expect(existsSync(missing)).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('the document holds the bound', () => {
    const file = path.join(root, 'contributing/benchmarks/build-time.md');
    expect(existsSync(file), 'contributing/benchmarks/build-time.md exists').toBe(true);
    const text = readFileSync(file, 'utf8');
    for (const name of ['pnpm bench:build', 'NEOSYRINGE_BUILD_BENCH_SIZES', 'NEOSYRINGE_BUILD_BENCH_RUNS', 'NEOSYRINGE_BUILD_BENCH_BASELINE', 'NEOSYRINGE_BUILD_BENCH_REPORT']) {
      expect(text).toContain(name);
    }
    const rows = measureRows(text);
    expect(rows.map((row) => `${row.services} ${row.build}`)).toEqual(['1000 main', '1000 candidate', '3000 main', '3000 candidate']);
    for (const row of rows) {
      expect(Number(row.ratio)).toBeGreaterThan(0);
      expect(Number(row.reads)).toBeGreaterThan(0);
      expect(Number(row['baseline reads'])).toBeGreaterThan(0);
    }
    for (const row of rows.filter((candidate) => candidate.build === 'candidate')) {
      expect(Number(row.ratio), `${row.services} services`).toBeLessThanOrEqual(1.03);
      expect(Number(row.reads), `${row.services} services`).toBeLessThanOrEqual(Number(row['baseline reads']));
    }
  });

  it('the document says the job runs at night', () => {
    const doc = readFileSync(path.join(root, 'contributing/benchmarks/build-time.md'), 'utf8');
    const from = doc.indexOf('\n## CI\n');
    expect(from, 'the document has the section "CI"').toBeGreaterThanOrEqual(0);
    const section = doc.slice(from).replace(/\s+/g, ' ');
    expect(section).toContain('every night');
    expect(section).toContain('`workflow_dispatch`');
  });

  it('the job runs and uploads the bench', () => {
    const workflow = record(parse(readFileSync(path.join(root, '.github/workflows/benchmark.yml'), 'utf8')), 'benchmark.yml');
    const job = Object.values(record(workflow.jobs, 'jobs')).map((value) => record(value, 'job')).find((value) => value.name === 'Build benchmark');
    expect(job, 'benchmark.yml has a job named Build benchmark').toBeDefined();
    const steps = list(job?.steps, 'steps').map((step) => record(step, 'step'));
    const build = steps.findIndex((step) => step.run === 'pnpm build');
    const measure = steps.findIndex((step) => step.run === 'pnpm bench:build');
    expect(build).toBeGreaterThanOrEqual(0);
    expect(measure).toBeGreaterThan(build);
    const env = record(steps[measure]?.env, 'env');
    // The job measures against the published baseline, which the bench installs.
    expect(env.NEOSYRINGE_BUILD_BENCH_BASELINE).toBeUndefined();
    const report = env.NEOSYRINGE_BUILD_BENCH_REPORT;
    expect(report).toEqual(expect.any(String));
    const upload = steps.find((step) => String(step.uses).startsWith('actions/upload-artifact@'));
    expect(upload?.if).toBe('always()');
    expect(record(upload?.with, 'with').path).toBe(report);
  });
});
