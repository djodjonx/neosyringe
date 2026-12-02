import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { LOG_RULES } from '../../scripts/ci/lib/qualification.mjs';
import { isRecord, parseJson } from './helpers/json';

// B6 (topic 08, REVUE-FINALE watch-soak): the change kinds of tests/bench/g04-soak.mjs cover the dependencies, the
// renames, delete and create, the missing import that becomes present, the configuration and the package exports, and
// each step is compared with a clean plugin on the same tree. The short form runs here (two cycles of the seven kinds);
// the long form (1000 edits and the memory curve) is the script itself, run alone by the orchestrator.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'tests/bench/g04-soak.mjs');
const KINDS = ['leaf-edit', 'dependency-type', 'create-delete', 'tsconfig-paths', 'package-exports', 'rename', 'missing-then-present'];

interface SoakRow {
  kind: string;
  edits: number;
  mismatches: number;
  kinds?: Record<string, { steps: number; mismatches: number }>;
  heapMb: number[];
  missingThenPresent?: { missingBefore: boolean; presentSteps: number; missingSteps: number };
}

interface CloseRow {
  kind: string;
  beforeClose: { program: boolean; sources: boolean[]; session: boolean };
  afterClose: { program: boolean; sources: boolean[]; session: boolean };
}

interface RebuildBuild {
  build: number;
  filesParsed: number;
}

interface RebuildRow {
  kind: string;
  builds: RebuildBuild[];
}

function isCloseRow(value: unknown): value is CloseRow {
  return isRecord(value) && value.kind === 'close' && isRecord(value.beforeClose) && isRecord(value.afterClose);
}

function isRebuildRow(value: unknown): value is RebuildRow {
  return isRecord(value) && value.kind === 'rebuild' && Array.isArray(value.builds);
}

function isSoakRow(value: unknown): value is SoakRow {
  return isRecord(value) && value.kind === 'soak' && typeof value.edits === 'number' && typeof value.mismatches === 'number' && Array.isArray(value.heapMb);
}

function rowsOf(stdout: string): unknown[] {
  return stdout.split('\n').filter((line) => line.startsWith('{')).map((line) => parseJson(line));
}

function shortSoak(): { status: number | null; output: string; row: SoakRow | undefined } {
  const ran = spawnSync(process.execPath, ['--expose-gc', script], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, NEOSYRINGE_G04_MODE: 'soak', NEOSYRINGE_G04_EDITS: '14', NEOSYRINGE_G04_FILES: '4' },
  });
  return { status: ran.status, output: `${ran.stdout}\n${ran.stderr}`, row: rowsOf(ran.stdout).find(isSoakRow) };
}

describe('B6 watch soak', () => {
  it('B6 the short soak covers all 7 kinds with 0 mismatch against clean builds', () => {
    const { status, output, row } = shortSoak();
    expect(status, output).toBe(0);
    if (row === undefined) throw new Error(`no soak row\n${output}`);
    expect(row.edits).toBe(14);
    expect(row.mismatches).toBe(0);
    expect(Object.keys(row.kinds ?? {})).toEqual(KINDS);
    for (const kind of KINDS) expect(row.kinds?.[kind], kind).toEqual({ steps: 2, mismatches: 0 });
    expect(Array.isArray(row.heapMb)).toBe(true);
  }, 180_000);

  it('B6 the importer of a missing file holds the missing-import error before the first present state, then goes both ways in one session', () => {
    const { row, output } = shortSoak();
    if (row === undefined) throw new Error(`no soak row\n${output}`);
    // `missingBefore` is the transform of the importer made before the loop, while late.ts is absent; the two steps of the
    // kind are the create (present) and the delete (missing again), each equal to a clean build (mismatches 0 above).
    expect(row.missingThenPresent).toEqual({ missingBefore: true, presentSteps: 1, missingSteps: 1 });
  }, 180_000);

  it('B6 the close mode holds a Program, three SourceFiles and the session before the close and none of them after it', () => {
    const ran = spawnSync(process.execPath, ['--expose-gc', script], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, NEOSYRINGE_G04_MODE: 'close', NEOSYRINGE_G04_FILES: '4' },
    });
    expect(ran.status, `${ran.stdout}\n${ran.stderr}`).toBe(0);
    const close = rowsOf(ran.stdout).find(isCloseRow);
    if (close === undefined) throw new Error(`no close row\n${ran.stdout}`);
    expect(close.beforeClose).toEqual({ program: true, sources: [true, true, true], session: true });
    expect(close.afterClose).toEqual({ program: false, sources: [false, false, false], session: false });
  }, 180_000);

  it('B6 the row of the script satisfies the watch-soak rule of the qualification once it has 1000 edits and a curve', () => {
    const { row } = shortSoak();
    if (row === undefined) throw new Error('no soak row');
    const closed = { kind: 'close', beforeClose: { program: true, sources: [true, true, true], session: true }, afterClose: { program: false, sources: [false, false, false], session: false } };
    const text = (value: object) => `${JSON.stringify(value)}\n${JSON.stringify(closed)}`;
    expect(LOG_RULES['watch-soak']?.(text(row))).toBe('fewer than 1000 edits');
    expect(LOG_RULES['watch-soak']?.(text({ ...row, edits: 1000, heapMb: [1, 2] }))).toBeUndefined();
    const broken = { ...row, edits: 1000, kinds: { ...row.kinds, rename: { steps: 0, mismatches: 0 } } };
    expect(LOG_RULES['watch-soak']?.(text(broken))).toBe('no step of kind rename');
  }, 180_000);

  it('B6 the long form is the default of the script and the short form is two cycles', () => {
    const source = readFileSync(script, 'utf8');
    expect(source).toContain("intEnv('NEOSYRINGE_G04_EDITS', 1000)");
    expect(source).toContain('NEOSYRINGE_G04_EDITS=14');
    expect(14 / KINDS.length).toBe(2);
  });

  it('B6 an esbuild rebuild parses only the edited file after the cold build', () => {
    const ran = spawnSync(process.execPath, ['--expose-gc', script], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, NEOSYRINGE_G04_MODE: 'rebuild', NEOSYRINGE_G04_COLD_SIZES: '4' },
    });
    expect(ran.status, `${ran.stdout}\n${ran.stderr}`).toBe(0);
    const row = rowsOf(ran.stdout).find(isRebuildRow);
    if (row === undefined) throw new Error(`no rebuild row\n${ran.stdout}`);
    expect(row.builds[0]?.filesParsed).toBeGreaterThan(1);
    for (const build of row.builds.slice(1)) expect(build.filesParsed).toBe(1);
  }, 180_000);

  it('B6 the usesites and plain modes count one analysis and one filter parse', () => {
    const run = (mode: string) => spawnSync(process.execPath, ['--expose-gc', script], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, NEOSYRINGE_G04_MODE: mode, NEOSYRINGE_G04_COLD_SIZES: '0,10' },
    });
    const uses = run('usesites');
    expect(uses.status, `${uses.stdout}\n${uses.stderr}`).toBe(0);
    const useRows = rowsOf(uses.stdout).filter((row): row is { analysesBuilt: number } => isRecord(row) && row.kind === 'usesites' && typeof row.analysesBuilt === 'number');
    expect(useRows.map((row) => row.analysesBuilt)).toEqual([1, 1]);
    const plain = run('plain');
    expect(plain.status, `${plain.stdout}\n${plain.stderr}`).toBe(0);
    const plainRows = rowsOf(plain.stdout).filter((row): row is { filterParses: number | null } => isRecord(row) && row.kind === 'plain' && (row.filterParses === null || typeof row.filterParses === 'number'));
    expect(plainRows.map((row) => row.filterParses)).toEqual([0, 1]);
  }, 180_000);
});
