import { foldExtraSources, type FoldedLayout } from '../foldedMap';
import {
  copiedOrigin,
  encodeMappings,
  isLineEnd,
  isWordChar,
  mappedSegment,
  type MappedCopy,
  type SessionSourceMap,
} from './mappings';

export interface MappedEdit {
  start: number;
  end: number;
  text: string;
  copies?: MappedCopy[];
  /** Set on the text generated for a container: its name and the offset of its `defineBuilderConfig` call. */
  container?: ContainerMark;
  /** The source ranges inside its copies that the build writes itself. */
  replaced?: ReplacedRange[];
}

export interface ContainerMark {
  name: string;
  at: number;
}

/** A source range written by the build inside the copy of a user expression. `length` is that of the text written, when known. */
export interface ReplacedRange {
  source: number;
  start: number;
  end: number;
  length?: number;
}

/** A range of the edited text copied from a source: `gen` in the edited text, `orig` in the source. */
export interface PlacedCopy {
  gen: number;
  length: number;
  source: number;
  orig: number;
}

/** Where the text of an edit sits in the edited text (`gen`, `length`), and what it replaces (`start`, `end`). */
export interface PlacedEdit {
  gen: number;
  length: number;
  start: number;
  end: number;
  container?: ContainerMark;
  replaced?: ReplacedRange[];
}

/** Where every part of an edited text comes from. What no copy covers is generated text. */
export interface TextLayout {
  copies: PlacedCopy[];
  edits: PlacedEdit[];
}

/** A source of a map other than the transformed file. */
export interface MapSource {
  name: string;
  text: string;
}

/** An insertion (`start === end`) comes before a replacement that starts at the same place, so neither hides the other. */
function zeroLengthFirst(a: MappedEdit, b: MappedEdit): number {
  return Number(b.end === b.start) - Number(a.end === a.start);
}

/** The edits that apply, in text order: out-of-range ones dropped, an edit inside the one before it dropped. */
function chooseEdits(code: string, edits: readonly MappedEdit[]): MappedEdit[] {
  const sorted = edits
    .filter((edit) => edit.start >= 0 && edit.end >= edit.start && edit.start <= code.length)
    .map((edit) => ({ ...edit, end: Math.min(edit.end, code.length) }))
    .sort((a, b) => a.start - b.start || zeroLengthFirst(a, b) || b.end - a.end);
  const chosen: MappedEdit[] = [];
  let cursor = 0;
  for (const edit of sorted) {
    if (edit.start < cursor) continue;
    chosen.push(edit);
    cursor = edit.end;
  }
  return chosen;
}

interface MapSegment {
  genLine: number;
  genCol: number;
  orig: number;
  source: number;
}

/** The map of the edited text: one source per extra, or, when `fold` is set and there are extras, one folded source. */
function mapOfEdit(
  code: string,
  segments: readonly MapSegment[],
  sourceName: string,
  extras: readonly MapSource[],
  fold: boolean,
): { map: SessionSourceMap; folded?: FoldedLayout } {
  if (fold && extras.length > 0) {
    const virtual = foldExtraSources(code, extras);
    const moved = segments.map((segment) => (segment.source === 0
      ? segment
      : { ...segment, source: 0, orig: (virtual.bases[segment.source - 1] ?? 0) + segment.orig }));
    return {
      map: { version: 3, sources: [sourceName], names: [], mappings: encodeMappings(moved, [virtual.text]), sourcesContent: [code] },
      folded: virtual.layout,
    };
  }
  return {
    map: {
      version: 3,
      sources: [sourceName, ...extras.map((extra) => extra.name)],
      names: [],
      mappings: encodeMappings(segments, [code, ...extras.map((extra) => extra.text)]),
      sourcesContent: [code, ...extras.map((extra) => extra.text)],
    },
  };
}

/**
 * Applies edits on the original text and emits one v3 map.
 * Segments sit on line starts, copy boundaries and word starts.
 * trace-mapping does not interpolate columns, so a word start keeps its column.
 * A copy may come from another file: `extras` are the sources 1, 2, ... of the map. A copy that
 * names a source the map does not have is not mapped.
 */
export function applyMappedEdits(
  code: string,
  edits: readonly MappedEdit[],
  sourceName: string,
  extras: readonly MapSource[] = [],
  options: { fold?: boolean } = {},
): { code: string; map: SessionSourceMap; folded?: FoldedLayout; layout: TextLayout } {
  const chosen = chooseEdits(code, edits);
  const parts: string[] = [];
  const segments: MapSegment[] = [];
  const layout: TextLayout = { copies: [], edits: [] };
  let offset = 0;
  let genLine = 0;
  let genCol = 0;
  let mappedBefore = false;
  let prevWord = false;
  // A CR already ended its line: the LF right after it, even in the next piece, ends nothing more.
  let afterCr = false;
  const emit = (text: string, from: { source: number; at: (index: number) => number } | null): void => {
    // Reset before the empty check: an empty generated text between two copies still ends the first one.
    if (from === null) mappedBefore = false;
    if (text.length === 0) return;
    if (from !== null) layout.copies.push({ gen: offset, length: text.length, source: from.source, orig: from.at(0) });
    offset += text.length;
    for (let index = 0; index < text.length; index += 1) {
      const codePoint = text.charCodeAt(index);
      if (isLineEnd(codePoint)) {
        if (codePoint === 10 && afterCr) {
          afterCr = false;
          continue;
        }
        afterCr = codePoint === 13;
        genLine += 1;
        genCol = 0;
        mappedBefore = false;
        prevWord = false;
        continue;
      }
      afterCr = false;
      const origin = from === null ? -1 : from.at(index);
      const mapped = origin >= 0;
      // The first character of a copy starts a segment, whatever the copy before it was (same place, other
      // place, other source): every copy is preceded by an `emit(..., null)` that cleared `mappedBefore`.
      if (from !== null && mapped && mappedSegment(genCol === 0, !mappedBefore, isWordChar(codePoint), prevWord)) {
        segments.push({ genLine, genCol, orig: origin, source: from.source });
      }
      mappedBefore = mapped;
      prevWord = isWordChar(codePoint);
      genCol += 1;
    }
    parts.push(text);
  };
  const emitReplacement = (edit: MappedEdit): void => {
    const copies = [...(edit.copies ?? [])].sort((a, b) => a.gen - b.gen);
    let at = 0;
    for (const copy of copies) {
      const source = copy.source ?? 0;
      if (copy.gen < at || copy.length <= 0 || source < 0 || source > extras.length) continue;
      emit(edit.text.slice(at, copy.gen), null);
      const length = Math.min(copy.length, edit.text.length - copy.gen);
      emit(edit.text.slice(copy.gen, copy.gen + length), { source, at: (index) => copiedOrigin(copy.orig, index) });
      at = copy.gen + length;
    }
    emit(edit.text.slice(at), null);
  };

  let from = 0;
  for (const edit of chosen) {
    const kept = from;
    emit(code.slice(kept, edit.start), { source: 0, at: (index) => copiedOrigin(kept, index) });
    const gen = offset;
    emitReplacement(edit);
    const { start, end, container, replaced } = edit;
    layout.edits.push({ gen, length: offset - gen, start, end, container, replaced });
    from = edit.end;
  }
  const tail = from;
  emit(code.slice(tail), { source: 0, at: (index) => copiedOrigin(tail, index) });
  const edited = parts.join('');
  return { code: edited, ...mapOfEdit(code, segments, sourceName, extras, options.fold === true), layout };
}

export { assertNoOverlappingContainerEdits } from '@djodjonx/neosyringe-core/app';
