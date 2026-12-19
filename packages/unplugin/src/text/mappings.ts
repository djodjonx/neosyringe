import * as path from 'node:path';
import type { CopyMapping } from '@djodjonx/neosyringe-core/generator';
import { normalizeModuleId } from '../moduleId';

const VLQ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export interface SessionSourceMap {
  version: 3;
  /** The transformed file first, then every other file a copy comes from. */
  sources: string[];
  names: string[];
  mappings: string;
  /** The text of each source, in the order of `sources`. */
  sourcesContent?: string[];
}

/**
 * A range of an edit's text copied from one source. `gen` is where it starts in the edit text,
 * `orig` where it starts in the source, both in UTF-16 units. `source` is an index into the
 * `sources` of the map: 0 is the transformed file, the default.
 */
export interface MappedCopy {
  gen: number;
  orig: number;
  length: number;
  source?: number;
}

/**
 * Turns the copies a Generator rendered into the copies of an edit. `files` is the list of source
 * files of the map, the transformed file first; a file not in it yet is appended, so the order of
 * `files` is the order of first use. Positions stay UTF-16 offsets: the line and the column are
 * computed once the text of each source is known (`applyMappedEdits`).
 */
export function copiesToSegments(copies: readonly CopyMapping[], files: string[]): MappedCopy[] {
  return copies.map((copy) => {
    let source = files.indexOf(copy.sourceFile);
    if (source < 0) source = files.push(copy.sourceFile) - 1;
    return { gen: copy.generatedStart, orig: copy.sourceStart, length: copy.length, source };
  });
}

/**
 * The name of `file` in a map that names the transformed file `primaryName`, in the same path style:
 * the path from the directory of `primaryFile` to `file`, joined to the directory of `primaryName`.
 * An absolute name gives an absolute name, a name relative to a map gives a name relative to it.
 * A name written with backslashes only is answered with backslashes.
 */
export function siblingSourceName(primaryName: string, primaryFile: string, file: string): string {
  const posix = path.posix;
  const from = posix.dirname(normalizeModuleId(primaryFile));
  const name = posix.join(posix.dirname(normalizeModuleId(primaryName)), posix.relative(from, file.replace(/\\/g, '/')));
  return primaryName.includes('\\') && !primaryName.includes('/') ? name.replace(/\//g, '\\') : name;
}

function vlq(value: number): string {
  let n = value < 0 ? ((-value) << 1) + 1 : value << 1;
  let encoded = '';
  for (;;) {
    let digit = n & 31;
    n >>>= 5;
    if (n > 0) digit |= 32;
    encoded += VLQ_CHARS[digit];
    if (n === 0) return encoded;
  }
}

/** LF, CR, U+2028 and U+2029 end a line; CR LF is one line end (the LF ends it). */
export function isLineEnd(code: number): boolean {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}

export function lineStartsOf(code: string): number[] {
  const starts = [0];
  for (let i = 0; i < code.length; i += 1) {
    const char = code.charCodeAt(i);
    if (!isLineEnd(char)) continue;
    if (char === 13 && code.charCodeAt(i + 1) === 10) continue;
    starts.push(i + 1);
  }
  return starts;
}

export function positionAt(starts: number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (starts[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low, column: offset - starts[low] };
}

export function isWordChar(code: number): boolean {
  return (code >= 48 && code <= 57)
    || (code >= 65 && code <= 90)
    || (code >= 97 && code <= 122)
    || code === 36
    || code === 95;
}

/** Line start, copy/generated boundary, or the first character of a word. */
export function mappedSegment(lineStart: boolean, boundary: boolean, wordChar: boolean, prevWord: boolean): boolean {
  if (lineStart || boundary) return true;
  return wordChar && !prevWord;
}

export function copiedOrigin(from: number, index: number): number {
  return from + index;
}

export function encodeMappings(
  segments: readonly { genLine: number; genCol: number; orig: number; source: number }[],
  texts: readonly string[],
): string {
  const starts = texts.map(lineStartsOf);
  let prevGenCol = 0;
  let prevSource = 0;
  let prevSrcLine = 0;
  let prevSrcCol = 0;
  let line = 0;
  const groups: string[][] = [[]];
  for (const segment of segments) {
    while (line < segment.genLine) {
      line += 1;
      groups.push([]);
      prevGenCol = 0;
    }
    const pos = positionAt(starts[segment.source], segment.orig);
    groups[line].push(
      vlq(segment.genCol - prevGenCol) +
      vlq(segment.source - prevSource) +
      vlq(pos.line - prevSrcLine) +
      vlq(pos.column - prevSrcCol),
    );
    prevGenCol = segment.genCol;
    prevSource = segment.source;
    prevSrcLine = pos.line;
    prevSrcCol = pos.column;
  }
  return groups.map((group) => group.join(',')).join(';');
}
