import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isRecord, listField, parseJson, recordOf, stringField } from './helpers/json';

/**
 * G15-M3 smoke: `scripts/measure-first-build.mjs` runs on this build, once, and prints a row per scenario with a
 * positive time and a positive RSS. No threshold and no comparison: the numbers of a run are not asserted, and none of
 * them is recorded anywhere by this test. The measure itself (15 runs, alone on a quiet machine) is the orchestrator's.
 * Needs `pnpm build`.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function positive(row: Record<string, unknown>, field: string): number {
  const cell = row[field];
  if (!isRecord(cell) || typeof cell.median !== 'number') throw new Error(`${field} has no median`);
  return cell.median;
}

describe('G15 first build measure', () => {
  it('G15-M3 the first-build script prints a row per scenario with positive time and RSS', () => {
    const ran = spawnSync(process.execPath, [path.join(root, 'scripts/measure-first-build.mjs'), '--runs', '1', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    expect(ran.status, ran.stderr).toBe(0);
    const report = recordOf(ran.stdout, 'the report');
    const rows = listField(report, 'rows', (row) => (isRecord(row) ? { name: stringField(row, 'scenario'), row } : undefined));
    expect(rows.map((item) => item.name)).toEqual(['first-build', 'first-devtools']);
    const build = rows[0]?.row ?? {};
    expect(positive(build, 'importMs')).toBeGreaterThan(0);
    expect(positive(build, 'firstBuildMs')).toBeGreaterThan(0);
    expect(positive(build, 'rssMb')).toBeGreaterThan(0);
    const devtools = rows[1]?.row ?? {};
    for (const field of ['configureMs', 'firstGetMs', 'secondGetMs', 'rssMb']) expect(positive(devtools, field), field).toBeGreaterThan(0);
    // the page the first GET served is a real page
    expect(positive(devtools, 'pageBytes')).toBeGreaterThan(1000);
    expect(isRecord(report.env)).toBe(true);
    expect(typeof parseJson(ran.stdout)).toBe('object');
  }, 120_000);
});
