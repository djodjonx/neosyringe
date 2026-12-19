import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { TraceMap, decodedMappings, encodedMappings, type SourceMapSegment } from '@jridgewell/trace-mapping';
import { Analyzer, type DependencyGraph, type DependencyNode } from '@djodjonx/neosyringe-core/analyzer';
import { snapshotOfFiles, type CopyMapping } from '@djodjonx/neosyringe-core/generator';
import { TSContext } from '@djodjonx/neosyringe-core/context';
import {
  applyMappedEdits,
  rewriteEmittedOutput,
  siblingSourceName,
  type SessionFileMap,
} from '../src/session';

const dirs: string[] = [];
let cwdToRestore: string | undefined;

afterEach(() => {
  if (cwdToRestore !== undefined) {
    process.chdir(cwdToRestore);
    cwdToRestore = undefined;
  }
  TSContext.reset();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function copy(generatedStart: number, sourceFile: string, sourceStart: number, length: number): CopyMapping {
  return { generatedStart, sourceFile, sourceStart, length };
}

describe('T23-P10 siblingSourceName writes another file in the path style of the transformed one', () => {
  it.each([
    ['an absolute name stays absolute', '/a/b/app.ts', '/a/b/app.ts', '/a/b/part.ts', '/a/b/part.ts'],
    ['another directory', '/a/b/app.ts', '/a/b/app.ts', '/a/c/part.ts', '/a/c/part.ts'],
    ['a name relative to a map stays relative', '../src/app.ts', '/proj/src/app.ts', '/proj/lib/part.ts', '../lib/part.ts'],
    ['a bare file name', 'app.ts', '/proj/app.ts', '/proj/sub/part.ts', 'sub/part.ts'],
    ['a file above the directory', 'app.ts', '/proj/app.ts', '/other/part.ts', '../other/part.ts'],
    ['a query on the id is not a directory', '/a/b/app.ts?v=1', '/a/b/app.ts', '/a/b/part.ts', '/a/b/part.ts'],
    ['an id written with backslashes', 'C:\\a\\b\\app.ts', 'C:/a/b/app.ts', 'C:/a/c/part.ts', 'C:\\a\\c\\part.ts'],
  ])('T23-P10 %s', (_label, primaryName, primaryFile, file, expected) => {
    expect(siblingSourceName(primaryName, primaryFile, file)).toBe(expected);
  });
});

/** The map of one edit as rows of [genCol, source, line, column]. */
function rowsOf(map: { sources: string[]; mappings: string }): SourceMapSegment[][] {
  return decodedMappings(new TraceMap({ version: 3, names: [], ...map })).map((row) => [...row]);
}

describe('T23-P10 applyMappedEdits writes a copy from another file as a segment of that source', () => {
  const code = 'AAAA\nBBBB\n';
  const other = { name: '/p/part.ts', text: 'xx\r\nüñ😀 target value\r\nlast' };
  const copied = 'target value';
  const copiedAt = other.text.indexOf(copied);

  it('T23-P10 the other file is source 1: its line and column are UTF-16, its text is kept', () => {
    const applied = applyMappedEdits(
      code,
      [{ start: 5, end: 9, text: `const f = ${copied};`, copies: [{ gen: 10, orig: copiedAt, length: copied.length, source: 1 }] }],
      '/p/app.ts',
      [other],
    );
    expect(applied.code).toBe(`AAAA\nconst f = ${copied};\n`);
    expect(applied.map.sources).toEqual(['/p/app.ts', '/p/part.ts']);
    expect(applied.map.sourcesContent).toEqual([code, other.text]);
    const rows = rowsOf(applied.map);
    expect(rows[0]).toEqual([[0, 0, 0, 0]]);
    expect(rows[1]).toEqual([[10, 1, 1, 5], [17, 1, 1, 12]]);
  });

  it('T23-P10 several copies of one other file are several segments of that source', () => {
    const applied = applyMappedEdits(
      code,
      [{
        start: 5,
        end: 9,
        text: 'first(target) then(value)',
        copies: [
          { gen: 6, orig: other.text.indexOf('target'), length: 6, source: 1 },
          { gen: 19, orig: other.text.indexOf('value'), length: 5, source: 1 },
        ],
      }],
      '/p/app.ts',
      [other],
    );
    expect(rowsOf(applied.map)[1]).toEqual([[6, 1, 1, 5], [19, 1, 1, 12]]);
  });

  it('T23-P10 a copy that names a source the map does not have is not mapped', () => {
    const applied = applyMappedEdits(
      code,
      [{ start: 5, end: 9, text: 'abc', copies: [{ gen: 0, orig: 0, length: 3, source: 2 }] }],
      '/p/app.ts',
      [other],
    );
    expect(applied.code).toBe('AAAA\nabc\n');
    expect(rowsOf(applied.map)[1] ?? []).toEqual([]);
  });

  it('T23-P10 a copy that does not continue the one before it starts a segment, even inside a word', () => {
    const applied = applyMappedEdits(
      'ab----ef',
      [{
        start: 0,
        end: 8,
        text: 'abef',
        copies: [{ gen: 0, orig: 0, length: 2 }, { gen: 2, orig: 6, length: 2 }],
      }],
      '/p/app.ts',
    );
    expect(rowsOf(applied.map)[0]).toEqual([[0, 0, 0, 0], [2, 0, 0, 6]]);
  });

  it('T23-P10 copies of two sources side by side start a segment at the second', () => {
    const applied = applyMappedEdits(
      'ab',
      [{
        start: 0,
        end: 2,
        text: 'ab',
        copies: [{ gen: 0, orig: 0, length: 1 }, { gen: 1, orig: 0, length: 1, source: 1 }],
      }],
      '/p/app.ts',
      [{ name: '/p/part.ts', text: 'z' }],
    );
    expect(rowsOf(applied.map)[0]).toEqual([[0, 0, 0, 0], [1, 1, 0, 0]]);
  });

  it('T23-P10 every copy starts a segment, whether it continues the one before it, jumps in the same file, or comes from another file', () => {
    // No copy begins a word here (each follows a word character), so only the copy boundary can start a segment.
    const applied = applyMappedEdits(
      'abcdXXXXXXij',
      [{
        start: 0,
        end: 12,
        text: 'abcdzzij',
        copies: [
          { gen: 0, orig: 0, length: 2 },
          { gen: 2, orig: 2, length: 2 },
          { gen: 4, orig: 0, length: 2, source: 1 },
          { gen: 6, orig: 10, length: 2 },
        ],
      }],
      '/p/app.ts',
      [{ name: '/p/part.ts', text: 'zz' }],
    );
    expect(applied.code).toBe('abcdzzij');
    expect(rowsOf(applied.map)[0]).toEqual([[0, 0, 0, 0], [2, 0, 0, 2], [4, 1, 0, 0], [6, 0, 0, 10]]);
  });

  it('T23-P10 a map without another source has one source and its text', () => {
    const applied = applyMappedEdits(code, [], '/p/app.ts');
    expect(applied.map.sources).toEqual(['/p/app.ts']);
    expect(applied.map.sourcesContent).toEqual([code]);
  });
});

describe('T23-P10 a lone CR, U+2028 and U+2029 end a line, as CRLF does once (both sides of the map)', () => {
  it('T23-P10 a factory string with U+2028 and a lone CR: the code after each is at its exact original line and column', () => {
    const statement = "const f = () => 'x y\rz' + tail;";
    const code = `// head\n${statement}\n`;
    const applied = applyMappedEdits(
      code,
      [{
        start: 8,
        end: 8 + statement.length,
        text: statement.replace('const f', 'const g'),
        // `() => 'x<2028>y<CR>z' + tail`, without `const g = ` (10 characters) and the closing `;`.
        copies: [{ gen: 10, orig: 18, length: statement.length - 11 }],
      }],
      '/p/app.ts',
    );
    expect(applied.code).toBe(`// head\nconst g = () => 'x y\rz' + tail;\n`);
    // Original and generated lines: 0 `// head`, 1 `const f = () => 'x`, 2 `y`, 3 `z' + tail;`.
    expect(rowsOf(applied.map)).toEqual([
      [[0, 0, 0, 0], [3, 0, 0, 3]],
      [[10, 0, 1, 10], [17, 0, 1, 17]],
      [[0, 0, 2, 0]],
      [[0, 0, 3, 0], [5, 0, 3, 5]],
    ]);
  });

  it('T23-P10 U+2029 is a line end too', () => {
    const applied = applyMappedEdits(
      'k target',
      [{ start: 2, end: 8, text: 'target', copies: [{ gen: 0, orig: 2, length: 6 }] }],
      '/p/app.ts',
    );
    expect(rowsOf(applied.map)).toEqual([[[0, 0, 0, 0]], [[0, 0, 1, 0]]]);
  });

  it('T23-P10 generated text with U+2028, a lone CR and CRLF puts the next copy on its own line', () => {
    const applied = applyMappedEdits(
      'target',
      [{ start: 0, end: 6, text: 'q r\rs\r\nt target', copies: [{ gen: 9, orig: 0, length: 6 }] }],
      '/p/app.ts',
    );
    // Generated lines: `q` | `r` | `s` | `t target`. CRLF is one line end, not two.
    expect(rowsOf(applied.map)).toEqual([[], [], [], [[2, 0, 0, 0]]]);
  });

  it('T23-P10 a source text with U+2028, a lone CR and CRLF gives the copy its exact original line', () => {
    const other = { name: '/p/part.ts', text: 'a b\rc\r\nd target' };
    const applied = applyMappedEdits(
      'AAAA',
      [{ start: 0, end: 4, text: 'target', copies: [{ gen: 0, orig: other.text.indexOf('target'), length: 6, source: 1 }] }],
      '/p/app.ts',
      [other],
    );
    // Original lines: `a` | `b` | `c` | `d target`.
    expect(rowsOf(applied.map)).toEqual([[[0, 1, 3, 2]]]);
  });

  it('T23-P10 a CR that ends one piece and an LF that starts the next are one line end', () => {
    const applied = applyMappedEdits(
      '\nfoo',
      [{ start: 0, end: 4, text: 'a\r\nfoo', copies: [{ gen: 2, orig: 0, length: 4 }] }],
      '/p/app.ts',
    );
    expect(applied.code).toBe('a\r\nfoo');
    expect(rowsOf(applied.map)).toEqual([[], [[0, 0, 1, 0]]]);
  });
});

describe('T23-P10 the emitted map of a transformed file names the other files a copy comes from', () => {
  const primary = '/proj/a/app.ts';
  const partText = 'export const p = () => 42;\n';
  const original = 'ORIGINAL\n';
  const copied = '() => 42';
  const applied = applyMappedEdits(
    original,
    [{
      start: 0,
      end: 8,
      text: `const f = ${copied};`,
      copies: [{ gen: 10, orig: partText.indexOf(copied), length: copied.length, source: 1 }],
    }],
    primary,
    [{ name: '/proj/b/part.ts', text: partText }],
  );
  const sessions = new Map<string, SessionFileMap>([[primary, { map: applied.map, originalText: original }]]);

  /** A JS file that is the transformed text as it is: every position maps to itself. */
  function emittedMap(extra: Record<string, unknown>): string {
    const identity: SourceMapSegment[][] = [[[0, 0, 0, 0], [10, 0, 0, 10], [16, 0, 0, 16]]];
    const mappings = encodedMappings(new TraceMap({ version: 3, sources: ['x'], names: [], mappings: identity }));
    return JSON.stringify({ version: 3, file: 'app.js', names: [], mappings, ...extra });
  }

  function composed(emitted: string): { sources: string[]; sourcesContent?: (string | null)[]; sourceRoot?: string; rows: SourceMapSegment[][] } {
    const text = rewriteEmittedOutput('app.js.map', emitted, [{ fileName: primary }], sessions);
    const parsed = JSON.parse(text) as { sources: string[]; mappings: string; sourcesContent?: (string | null)[]; sourceRoot?: string };
    return { ...parsed, rows: rowsOf(parsed) };
  }

  it('T23-P10 the other file is added next to the emitted source, in the same style, with its text', () => {
    const result = composed(emittedMap({ sources: ['app.ts'], sourcesContent: [applied.code] }));
    expect(result.sources).toEqual(['app.ts', '../b/part.ts']);
    expect(result.sourcesContent).toEqual([original, partText]);
    expect(result.rows[0]).toEqual([[10, 1, 0, 17], [16, 1, 0, 23]]);
  });

  it('T23-P10 an emitted source written with an outDir keeps the path style', () => {
    const result = composed(emittedMap({ sources: ['../a/app.ts'], sourceRoot: '/src-root/' }));
    expect(result.sources).toEqual(['../a/app.ts', '../b/part.ts']);
    expect(result.sourceRoot).toBe('/src-root/');
    expect(result.sourcesContent).toBeUndefined();
  });

  it('T23-P10 a map whose copies all come from the transformed file keeps its sources', () => {
    const own = applyMappedEdits(
      original,
      [{ start: 0, end: 8, text: 'const f = ORIGINAL;', copies: [{ gen: 10, orig: 0, length: 8 }] }],
      primary,
    );
    const text = rewriteEmittedOutput(
      'app.js.map',
      emittedMap({ sources: ['app.ts'], sourcesContent: [own.code] }),
      [{ fileName: primary }],
      new Map<string, SessionFileMap>([[primary, { map: own.map, originalText: original }]]),
    );
    expect((JSON.parse(text) as { sources: string[] }).sources).toEqual(['app.ts']);
  });
});

describe('T23-P10 an emitted source the map does not name keeps the other file by its own name', () => {
  it('T23-P10 a null entry in `sources` is not a directory to write next to', () => {
    const applied = applyMappedEdits(
      'ORIGINAL\n',
      [{ start: 0, end: 8, text: 'const f = () => 1;', copies: [{ gen: 10, orig: 0, length: 6, source: 1 }] }],
      '/proj/a/app.ts',
      [{ name: '/proj/b/part.ts', text: '() => 1;\n' }],
    );
    const sessions = new Map<string, SessionFileMap>([['/proj/a/app.ts', { map: applied.map, originalText: 'ORIGINAL\n' }]]);
    const mappings = encodedMappings(new TraceMap({ version: 3, sources: ['x'], names: [], mappings: [[[10, 0, 0, 10]]] }));
    const text = rewriteEmittedOutput(
      'app.js.map',
      JSON.stringify({ version: 3, names: [], sources: [null], mappings }),
      [{ fileName: '/proj/a/app.ts' }],
      sessions,
    );
    expect((JSON.parse(text) as { sources: (string | null)[] }).sources).toEqual([null, '/proj/b/part.ts']);
  });
});
