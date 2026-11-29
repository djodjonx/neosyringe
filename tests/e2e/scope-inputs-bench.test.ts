import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectReport, medianOf, verifyScopeFixture } from '../bench/scope-inputs-cost.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('scope inputs bench', () => {
  it('SI1 createScope returns the value by reference and destroy releases it', async () => {
    const checked = await verifyScopeFixture();
    expect(checked.same).toBe(true);
    expect(checked.released).toBe(true);
    expect(checked.dropped).toBe(true);
  });

  it('SI2 the report has the five cases and a finite median byte count', async () => {
    expect(medianOf([1, 9, 3, 7])).toBe(5);
    expect(medianOf([Number.NaN, Number.NaN])).toBe(null);
    const rows = await collectReport({ samples: 1 });
    expect(rows.map((row) => row.case)).toEqual(['scope0', 'scope1', 'scope5', 'scope20', 'hand']);
    for (const row of rows) {
      if (row.bytesPerOp === null) expect(row.reason).toEqual(expect.any(String));
      else expect(Number.isFinite(row.bytesPerOp)).toBe(true);
    }
  });

  it('SI3 running the script prints the five-case report', () => {
    const ran = spawnSync(process.execPath, [path.join(root, 'tests/bench/scope-inputs-cost.mjs')], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NEOSYRINGE_BENCH_SAMPLES: '1' },
    });
    expect(ran.status, ran.stderr).toBe(0);
    expect(ran.stdout).toContain('"case":"scope0"');
    const rows = JSON.parse(ran.stdout) as { case: string }[];
    expect(rows.map((row) => row.case)).toEqual(['scope0', 'scope1', 'scope5', 'scope20', 'hand']);
  }, 120_000);
});
