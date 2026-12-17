import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * The minimal profile writes no more bytes than the full one. The size-only bench builds each case once with the real
 * plugin (a fresh `pnpm build` of packages/core and packages/unplugin is its input), and reports `module.min` and
 * `module.gzip`. The cells: shape flat, mode open and closed, sizes 10, 100 and 1000.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bench = path.join(root, 'tests/bench/runtime-cost.mjs');
const SIZES = [10, 100, 1000] as const;
const MODES = ['open', 'closed'] as const;
const REAL_TIMEOUT = 600_000;

interface Cell {
  shape: string;
  profile: string;
  mode: string;
  size: number;
  observation?: unknown;
  error?: string;
  module?: { min?: number; gzip?: number };
}

const scratch: string[] = [];
let cells: Cell[] | undefined;

afterAll(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function measured(): Cell[] {
  if (cells !== undefined) return cells;
  const dir = mkdtempSync(path.join(tmpdir(), 'minimal-size-'));
  scratch.push(dir);
  const reportPath = path.join(dir, 'report.json');
  const env: Record<string, string | undefined> = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('NEOSYRINGE_BENCH_')) delete env[name];
  const run = spawnSync(process.execPath, [bench], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...env,
      NEOSYRINGE_BENCH_SIZES: SIZES.join(','),
      NEOSYRINGE_BENCH_SHAPES: 'flat',
      NEOSYRINGE_BENCH_MODES: MODES.join(','),
      NEOSYRINGE_BENCH_PROFILES: 'full,minimal',
      NEOSYRINGE_BENCH_RESOLVE_COUNT: '1000',
      NEOSYRINGE_BENCH_SIZE_ONLY: '1',
      NEOSYRINGE_BENCH_REPORT: reportPath,
    },
  });
  try {
    const report = JSON.parse(readFileSync(reportPath, 'utf8')) as { cases: Cell[] };
    cells = report.cases;
  } catch {
    throw new Error(`the size bench wrote no report (exit ${run.status}): ${(run.stderr || run.stdout || '').trim()}`);
  }
  return cells;
}

function bytes(profile: 'full' | 'minimal', mode: string, size: number, field: 'min' | 'gzip'): number {
  const found = measured().find((cell) => cell.shape === 'flat' && cell.profile === profile && cell.mode === mode
    && cell.size === size && cell.observation === undefined);
  const value = found?.error === undefined ? found?.module?.[field] : undefined;
  if (typeof value !== 'number') throw new Error(`no ${field} for flat|${profile}|${mode}|${size}${found?.error ? `: ${found.error}` : ''}`);
  return value;
}

function check(field: 'min' | 'gzip'): void {
  for (const mode of MODES) {
    for (const size of SIZES) {
      const minimal = bytes('minimal', mode, size, field);
      const full = bytes('full', mode, size, field);
      expect(minimal, `${mode} ${size}: minimal ${field}=${minimal} full ${field}=${full}`).toBeLessThanOrEqual(full);
    }
  }
}

describe('minimal is not larger than full', () => {
  it('min bytes: minimal <= full, open and closed, 10 100 1000', () => check('min'), REAL_TIMEOUT);
  it('gzip bytes: minimal <= full, open and closed, 10 100 1000', () => check('gzip'), REAL_TIMEOUT);
});
