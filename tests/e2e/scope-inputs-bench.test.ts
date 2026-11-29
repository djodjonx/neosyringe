import { describe, expect, it } from 'vitest';
import { collectReport, medianOf, verifyScopeFixture } from '../bench/scope-inputs-cost.mjs';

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
});
