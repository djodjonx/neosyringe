import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { executeFixture } from './helpers/execute-fixture';

// #584: the Testing page shows a parent mock reaching its child, from an example this test builds and runs.
// Needs a fresh `pnpm build` (executeFixture checks it).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(relative: string): string {
  const full = path.join(repoRoot, relative);
  return existsSync(full) ? readFileSync(full, 'utf8') : '';
}

describe('#584 a parent mock in the documentation', () => {
  it('the testing page runs parent and child', async () => {
    const page = read('docs/guide/testing.md');
    expect(page).toContain('<<< @/../examples/new-api/parent-mock.ts#containers');
    expect(page).toContain('<<< @/../examples/new-api/parent-mock.ts#mock');
    expect(read('docs/api/container.md')).toContain('every child of the container is reset too');
    const outcome = await executeFixture(read('examples/new-api/parent-mock.ts'), { validation: 'strict', testOverrides: true });
    expect(outcome, JSON.stringify(outcome)).toMatchObject({
      phase: 'ok',
      value: ['report at real', 'report at noon', 'report at real'],
    });
  }, 120_000);
});
