import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyMappedEdits } from '../src/session';

// Acceptance line -> test:
// A8 rewriteEmittedOutput keeps today's values
// The expected values were taken from `src/session.ts` on 2c1e1100f.

type Session = typeof import('../src/session');
const module = fileURLToPath(new URL('../src/emittedMap.ts', import.meta.url));
const CODE = 'const a = 1;\nconst b = 2;\n';

describe('emittedMap', () => {
  it("rewriteEmittedOutput keeps today's values", async () => {
    expect(existsSync(module), 'src/emittedMap.ts exists').toBe(true);
    const { rewriteEmittedOutput } = (await import(module)) as Pick<Session, 'rewriteEmittedOutput'>;
    const sessions = new Map([['a.ts', {
      map: applyMappedEdits(CODE, [{ start: 0, end: 5, text: 'let' }], 'a.ts').map,
      originalText: CODE,
    }]]);
    const emitted = JSON.stringify({ version: 3, file: 'a.js', sources: ['a.ts'], names: [], mappings: 'AAAA,IAAI', sourcesContent: ['x'] });
    const sourceFiles = [{ fileName: 'a.ts' }];

    // An untouched .d.ts, an empty .js, an unknown extension.
    expect(rewriteEmittedOutput('a.d.ts', 'dts', sourceFiles, sessions)).toBe('dts');
    expect(rewriteEmittedOutput('a.js', '', [], new Map())).toBe('');
    expect(rewriteEmittedOutput('a.txt', 'x', undefined, sessions)).toBe('x');
    // One session: the emitted map is composed with it.
    expect(rewriteEmittedOutput('a.js.map', emitted, sourceFiles, sessions)).toBe(
      '{"version":3,"file":"a.js","sources":["a.ts"],"names":[],"mappings":"IAAM","sourcesContent":["const a = 1;\\nconst b = 2;\\n"]}',
    );
    // No session for the file: the text comes back as it came.
    expect(rewriteEmittedOutput('a.js.map', emitted, sourceFiles, new Map())).toBe(emitted);
  });
});
