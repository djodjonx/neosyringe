import { TraceMap, decodedMappings, encodedMappings, originalPositionFor, type SourceMapSegment } from '@jridgewell/trace-mapping';
import type { TextLayout } from './text/edits';
import { siblingSourceName, type SessionSourceMap } from './text/mappings';

/** Session map for one transformed file, plus the user's original text. */
export interface SessionFileMap {
  map: SessionSourceMap;
  originalText: string;
  /** The transformed text, and where each part of it comes from: what a position of an error is read with. */
  code?: string;
  layout?: TextLayout;
  /** The other files a copy comes from: the sources 1, 2, ... of the layout. */
  copied?: readonly { file: string; text: string }[];
}

export interface EmittedSourceMap {
  version: 3;
  file?: string;
  sourceRoot?: string;
  sources?: (string | null)[];
  sourcesContent?: (string | null)[];
  names?: string[];
  mappings?: string;
}

/**
 * Composes an emitted `.js` or `.js.map` with the session map
 * (generated JS → transformed TS → original TS).
 * `.d.ts` and `.d.ts.map` are left untouched, so `declarationMap` still points
 * at the transformed text. `.tsbuildinfo` is not rewritten either: an
 * incremental host keeps the transformed text.
 */
export function rewriteEmittedOutput(
  fileName: string,
  text: string,
  sourceFiles: readonly { fileName: string }[] | undefined,
  sessions: ReadonlyMap<string, SessionFileMap>,
): string {
  if (fileName.endsWith('.d.ts') || fileName.endsWith('.d.ts.map')) return text;
  if (fileName.endsWith('.js.map')) return composeMapText(text, sourceFiles, sessions);
  if (fileName.endsWith('.js')) return composeInlineMap(text, sourceFiles, sessions);
  return text;
}

function composeInlineMap(
  text: string,
  sourceFiles: readonly { fileName: string }[] | undefined,
  sessions: ReadonlyMap<string, SessionFileMap>,
): string {
  const match = text.match(/((?:\/\/[#@]|\/\*#)[ \t]*sourceMappingURL=data:application\/json(?:;charset=utf-8)?;base64,)([A-Za-z0-9+/=]+)/);
  if (!match || match.index === undefined) return text;
  let json: string;
  try {
    json = Buffer.from(match[2], 'base64').toString('utf8');
  } catch {
    return text;
  }
  const composed = composeMapText(json, sourceFiles, sessions);
  if (composed === json) return text;
  const encoded = Buffer.from(composed, 'utf8').toString('base64');
  return text.slice(0, match.index) + match[1] + encoded + text.slice(match.index + match[0].length);
}

function composeMapText(
  text: string,
  sourceFiles: readonly { fileName: string }[] | undefined,
  sessions: ReadonlyMap<string, SessionFileMap>,
): string {
  let emitted: EmittedSourceMap;
  try {
    emitted = JSON.parse(text) as EmittedSourceMap;
  } catch {
    return text;
  }
  if (emitted.version !== 3 || typeof emitted.mappings !== 'string') return text;
  const sources = emitted.sources ?? [];
  const bound = bindSessions(sources, sourceFiles, sessions);
  if (!bound.some((record) => record)) return text;

  const tracers = new Map<SessionFileMap, TraceMap>();
  const tracerFor = (record: SessionFileMap): TraceMap => {
    const cached = tracers.get(record);
    if (cached) return cached;
    const created = new TraceMap(record.map);
    tracers.set(record, created);
    return created;
  };

  const nextContent = originalContents(emitted.sourcesContent, bound);

  // A copy from another file adds a source to the emitted map, once per file, named like the
  // transformed file is (same directory style as its entry in `sources`).
  const outSources: (string | null)[] = [...sources];
  const extraSources = new Map<SessionFileMap, Map<number, number>>();
  const extraIndexOf = (record: SessionFileMap, sessionIndex: number, primaryIndex: number): number => {
    const known = extraSources.get(record) ?? new Map<number, number>();
    extraSources.set(record, known);
    const existing = known.get(sessionIndex);
    if (existing !== undefined) return existing;
    const primaryName = sources[primaryIndex];
    const file = record.map.sources[sessionIndex];
    const created = outSources.length;
    outSources.push(primaryName == null
      ? file
      : siblingSourceName(primaryName, record.map.sources[0], file));
    if (nextContent) nextContent.push(record.map.sourcesContent?.[sessionIndex] ?? null);
    known.set(sessionIndex, created);
    return created;
  };

  const decoded = decodedMappings(new TraceMap({
    version: 3,
    file: emitted.file,
    names: emitted.names ?? [],
    sources,
    sourcesContent: emitted.sourcesContent,
    mappings: emitted.mappings,
  }));
  const mappings = composeRows(decoded, bound, tracerFor, extraIndexOf);

  const encoded = encodedMappings(new TraceMap({
    version: 3,
    file: emitted.file,
    names: emitted.names ?? [],
    sources: outSources,
    sourcesContent: nextContent,
    mappings,
  }));
  const output: EmittedSourceMap = {
    version: 3,
    file: emitted.file,
    sources: outSources,
    names: emitted.names ?? [],
    mappings: encoded,
  };
  if (emitted.sourceRoot !== undefined) output.sourceRoot = emitted.sourceRoot;
  if (nextContent) output.sourcesContent = nextContent;
  return JSON.stringify(output);
}

/** The sources content of the emitted map, with the original text of each file a session map belongs to. */
function originalContents(
  contents: readonly (string | null)[] | undefined,
  bound: readonly (SessionFileMap | undefined)[],
): (string | null)[] | undefined {
  const next = contents ? contents.slice() : undefined;
  if (next) {
    for (let index = 0; index < next.length; index += 1) {
      const record = bound[index];
      if (record && next[index] != null) next[index] = record.originalText;
    }
  }
  return next;
}

/**
 * The rows of the emitted map, each segment of a file with a session map traced back through that map.
 * A segment the session map does not know is dropped. A copy from another file takes the source `extraIndexOf` gives it.
 */
function composeRows(
  decoded: readonly (readonly SourceMapSegment[])[],
  bound: readonly (SessionFileMap | undefined)[],
  tracerFor: (record: SessionFileMap) => TraceMap,
  extraIndexOf: (record: SessionFileMap, sessionIndex: number, primaryIndex: number) => number,
): SourceMapSegment[][] {
  return decoded.map((row) => {
    const next: SourceMapSegment[] = [];
    for (const segment of row) {
      const generatedColumn = segment[0];
      const sourceIndex = segment[1];
      const sourceLine = segment[2];
      const sourceColumn = segment[3];
      const nameIndex = segment[4];
      if (sourceIndex === undefined || sourceLine === undefined || sourceColumn === undefined) {
        next.push([generatedColumn]);
        continue;
      }
      const record = bound[sourceIndex];
      if (!record) {
        next.push(nameIndex === undefined
          ? [generatedColumn, sourceIndex, sourceLine, sourceColumn]
          : [generatedColumn, sourceIndex, sourceLine, sourceColumn, nameIndex]);
        continue;
      }
      // Copied columns outside the container are word-start granular.
      // The session map records word starts, and trace-mapping does not fill the gap.
      const tracer = tracerFor(record);
      const pos = originalPositionFor(tracer, { line: sourceLine + 1, column: sourceColumn });
      if (pos.line == null || pos.column == null) continue;
      const composedLine = pos.line - 1;
      const composedColumn = pos.column;
      const sessionIndex = pos.source == null ? 0 : Math.max(0, tracer.resolvedSources.indexOf(pos.source));
      const composedSource = sessionIndex === 0 ? sourceIndex : extraIndexOf(record, sessionIndex, sourceIndex);
      next.push(nameIndex === undefined
        ? [generatedColumn, composedSource, composedLine, composedColumn]
        : [generatedColumn, composedSource, composedLine, composedColumn, nameIndex]);
    }
    return next;
  });
}

function bindSessions(
  sources: readonly (string | null)[],
  sourceFiles: readonly { fileName: string }[] | undefined,
  sessions: ReadonlyMap<string, SessionFileMap>,
): (SessionFileMap | undefined)[] {
  if (sourceFiles && sourceFiles.length === sources.length) {
    return sourceFiles.map((file) => sessions.get(file.fileName));
  }
  return sources.map((): SessionFileMap | undefined => undefined);
}
