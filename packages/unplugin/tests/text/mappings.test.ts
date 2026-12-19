import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Acceptance line -> test:
// A8 copiesToSegments and siblingSourceName keep today's values
// The expected values were taken from `src/session.ts` on 2c1e1100f.

type Session = typeof import('../../src/session');
const module = fileURLToPath(new URL('../../src/text/mappings.ts', import.meta.url));

describe('text/mappings', () => {
  it("copiesToSegments and siblingSourceName keep today's values", async () => {
    expect(existsSync(module), 'src/text/mappings.ts exists').toBe(true);
    const { copiesToSegments, siblingSourceName } = (await import(module)) as Pick<Session, 'copiesToSegments' | 'siblingSourceName'>;
    const files = ['a.ts'];

    expect(copiesToSegments([], files)).toEqual([]);
    expect(copiesToSegments([{ sourceFile: 'a.ts', generatedStart: 1, sourceStart: 2, length: 3 }], files))
      .toEqual([{ gen: 1, orig: 2, length: 3, source: 0 }]);
    expect(files).toEqual(['a.ts']);
    expect(copiesToSegments([{ sourceFile: 'b.ts', generatedStart: 0, sourceStart: 4, length: 1 }], files))
      .toEqual([{ gen: 0, orig: 4, length: 1, source: 1 }]);
    expect(files).toEqual(['a.ts', 'b.ts']);

    expect(siblingSourceName('/p/a.ts', '/p/a.ts', '/p/lib/b.ts')).toBe('/p/lib/b.ts');
    expect(siblingSourceName('src/a.ts', '/p/src/a.ts', '/p/src/b.ts')).toBe('src/b.ts');
    expect(siblingSourceName('src\\a.ts', '/p/src/a.ts', '/p/src/sub/b.ts')).toBe('src\\sub\\b.ts');
  });
});
