import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Acceptance line -> test:
// A5 applyMappedEdits keeps today's text and mappings
// A6 assertNoOverlappingContainerEdits keeps today's message
// The expected values were taken from `applyMappedEdits` of `src/session.ts` on 2c1e1100f.

// The module is loaded by path and typed by the exports `session.ts` keeps: the test compiles before and after the move.
type Session = typeof import('../../src/session');
const module = fileURLToPath(new URL('../../src/text/edits.ts', import.meta.url));
const CODE = 'const a = 1;\nconst b = 2;\n';

describe('text/edits', () => {
  it("applyMappedEdits keeps today's text and mappings", async () => {
    expect(existsSync(module), 'src/text/edits.ts exists').toBe(true);
    const { applyMappedEdits } = (await import(module)) as Pick<Session, 'applyMappedEdits'>;
    const run = (edits: Parameters<typeof applyMappedEdits>[1]) => {
      const out = applyMappedEdits(CODE, edits, 'a.ts');
      return { code: out.code, mappings: out.map.mappings, sources: out.map.sources };
    };

    expect(run([])).toEqual({ code: CODE, mappings: 'AAAA,MAAM,IAAI;AACV,MAAM,IAAI', sources: ['a.ts'] });
    expect(run([{ start: 10, end: 11, text: '42', copies: [{ gen: 0, orig: 10, length: 1 }] }])).toEqual({
      code: 'const a = 42;\nconst b = 2;\n',
      mappings: 'AAAA,MAAM,IAAI,EAAC;AACX,MAAM,IAAI',
      sources: ['a.ts'],
    });
    expect(run([{ start: 0, end: 5, text: 'let' }, { start: 5, end: 7, text: ' x' }])).toEqual({
      code: 'let x = 1;\nconst b = 2;\n',
      mappings: 'KAAO,GAAG;AACV,MAAM,IAAI',
      sources: ['a.ts'],
    });
    expect(run([{ start: 0, end: 0, text: 'import x;\n' }])).toEqual({
      code: 'import x;\nconst a = 1;\nconst b = 2;\n',
      mappings: ';AAAA,MAAM,IAAI;AACV,MAAM,IAAI',
      sources: ['a.ts'],
    });
    expect(run([{ start: CODE.length - 14, end: CODE.length, text: 'const c = 3;\n' }])).toEqual({
      code: 'const a = 1;const c = 3;\n',
      mappings: 'AAAA,MAAM,IAAI',
      sources: ['a.ts'],
    });
  });

  it("assertNoOverlappingContainerEdits keeps today's message", async () => {
    expect(existsSync(module), 'src/text/edits.ts exists').toBe(true);
    const { assertNoOverlappingContainerEdits } = (await import(module)) as Pick<Session, 'assertNoOverlappingContainerEdits'>;
    const message = '[NeoSyringe] two container edits overlap in /p/a.ts; a container would be left untransformed.';

    expect(() => assertNoOverlappingContainerEdits([
      { start: 0, end: 5, text: '' },
      { start: 4, end: 8, text: '' },
    ], '/p/a.ts')).toThrow(message);
    expect(() => assertNoOverlappingContainerEdits([
      { start: 0, end: 9, text: '' },
      { start: 2, end: 4, text: '' },
    ], '/p/a.ts')).toThrow(message);
    expect(() => assertNoOverlappingContainerEdits([
      { start: 0, end: 5, text: '' },
      { start: 5, end: 8, text: '' },
    ], '/p/a.ts')).not.toThrow();
    expect(() => assertNoOverlappingContainerEdits([], '/p/a.ts')).not.toThrow();
  });
});
