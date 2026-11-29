import { describe, expect, it } from 'vitest';
import { collectReport, verifyScopeFixture } from '../bench/scope-inputs-cost.mjs';

describe('scope inputs bench', () => {
  it('SI1 createScope returns the value by reference and destroy releases it', async () => {
    const checked = await verifyScopeFixture();
    expect(checked.same).toBe(true);
    expect(checked.released).toBe(true);
  });

  it('SI2 the report has the five cases and bytesPerOp', async () => {
    const rows = await collectReport({ samples: 1 });
    expect(rows.map((row) => row.case)).toEqual(['scope0', 'scope1', 'scope5', 'scope20', 'hand']);
    for (const row of rows) expect(typeof row.bytesPerOp).toBe('number');
  });
});
