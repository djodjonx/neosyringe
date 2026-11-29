import path from 'node:path';
import { decodedMappings, TraceMap } from '@jridgewell/trace-mapping';

/**
 * A Rollup or Vite build keeps ONE source of a transform map: it links the map to the module being transformed
 * (rollup@4.55.2 node-entry.js:20304, `new Link(map, [source])`) and skips a segment whose source index is not 0
 * (node-entry.js:20228-20230). A factory copied from another file is a segment of source 1, 2, ..., so a frame in it
 * lands on the neighbouring segment of the container file.
 *
 * The plugin therefore FOLDS the extra sources into source 0 for a build: the map names one source whose virtual text is
 * the file, a separator, then the text of each extra. An extra's lines start after the lines of the file. Once the chunk
 * map exists (`generateBundle`), the segments that sit on those lines are moved to a source of their own.
 */

/** A line end of the generated text and of the virtual text: never merged with a CR or LF before it (a CR LF would be one). */
const SEPARATOR = ' ';

export interface FoldedExtra {
  /** The name of the source in the map of the transformed file. */
  name: string;
  text: string;
  /** The 0-based line of the virtual text where this extra starts. */
  firstLine: number;
  /** How many lines the text of this extra has. */
  lines: number;
}

export interface FoldedLayout {
  /** The text of the transformed file as the bundler read it: a source of a chunk map is matched on it. */
  code: string;
  /** The extras, in the order of their sources: their virtual lines follow the lines of `code`. */
  extras: readonly FoldedExtra[];
}

export interface FoldedText {
  /** The virtual text: `code`, then each extra, each after a separator. */
  text: string;
  /** Where each extra starts in `text`, in UTF-16 units. */
  bases: readonly number[];
  layout: FoldedLayout;
}

function isLineEnd(code: number): boolean {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}

/**
 * Where each line of `text` starts, with the rule of the map encoder (session.ts `lineStartsOf`): LF, CR, U+2028 and
 * U+2029 end a line, and CR LF is one line end.
 */
export function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charCodeAt(index);
    if (!isLineEnd(char)) continue;
    if (char === 13 && text.charCodeAt(index + 1) === 10) continue;
    starts.push(index + 1);
  }
  return starts;
}

/** The virtual text of a file and its extras, and where each extra sits in it. */
export function foldExtraSources(code: string, extras: readonly { name: string; text: string }[]): FoldedText {
  let text = code;
  const bases: number[] = [];
  const folded: FoldedExtra[] = [];
  for (const extra of extras) {
    text += SEPARATOR;
    const base = text.length;
    bases.push(base);
    text += extra.text;
    folded.push({ name: extra.name, text: extra.text, firstLine: -1, lines: lineStartsOf(extra.text).length });
  }
  // The line of an extra is read from the virtual text itself: one rule for the encoder and for the restore.
  const starts = lineStartsOf(text);
  const located = folded.map((extra, index) => ({ ...extra, firstLine: starts.indexOf(bases[index] ?? 0) }));
  return { text, bases, layout: { code, extras: located } };
}

/** The fields of a source map that a restore reads and rewrites. */
export interface MapFields {
  sources: readonly (string | null)[];
  sourcesContent?: readonly (string | null)[];
  names?: readonly string[];
  mappings: string;
}

export interface RestoredFields {
  sources: (string | null)[];
  sourcesContent?: (string | null)[];
  mappings: string;
}

const VLQ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function vlq(value: number): string {
  let rest = value < 0 ? ((-value) << 1) + 1 : value << 1;
  let encoded = '';
  for (;;) {
    let digit = rest & 31;
    rest >>>= 5;
    if (rest > 0) digit |= 32;
    encoded += VLQ_CHARS[digit];
    if (rest === 0) return encoded;
  }
}

/**
 * Moves the segments of source `primary` that sit on the lines of an extra to a source of their own, appended after the
 * sources of the map (`names[k]` is the name of extra `k`). The other segments, and the names, are kept as they are.
 * Nothing is moved when `layout` has no extra.
 */
export function restoreFoldedSources(
  map: MapFields,
  primary: number,
  layout: FoldedLayout,
  names: readonly string[],
  known: readonly number[] = [],
): RestoredFields {
  // An extra the map already has as a source of its own (the module is part of the bundle too) keeps that source.
  let appended = map.sources.length;
  const targets = layout.extras.map((_, index) => {
    const existing = known[index] ?? -1;
    if (existing >= 0) return existing;
    appended += 1;
    return appended - 1;
  });
  const decoded = decodedMappings(new TraceMap({ version: 3, sources: [...map.sources], names: [...(map.names ?? [])], mappings: map.mappings }));
  let previousSource = 0;
  let previousLine = 0;
  let previousColumn = 0;
  let previousName = 0;
  const lines = decoded.map((line) => {
    let previousGenerated = 0;
    return line.map((segment) => {
      const generated = segment[0];
      const encodedGenerated = vlq(generated - previousGenerated);
      previousGenerated = generated;
      if (segment.length === 1) return encodedGenerated;
      let source = segment[1];
      let sourceLine = segment[2];
      const column = segment[3];
      if (source === primary) {
        const at = layout.extras.findIndex((extra) => sourceLine >= extra.firstLine && sourceLine < extra.firstLine + extra.lines);
        const extra = layout.extras[at];
        if (extra !== undefined) {
          source = targets[at] ?? source;
          sourceLine -= extra.firstLine;
        }
      }
      let text = encodedGenerated + vlq(source - previousSource) + vlq(sourceLine - previousLine) + vlq(column - previousColumn);
      previousSource = source;
      previousLine = sourceLine;
      previousColumn = column;
      if (segment.length === 5) {
        text += vlq(segment[4] - previousName);
        previousName = segment[4];
      }
      return text;
    }).join(',');
  });
  const added = layout.extras.flatMap((extra, index) => ((known[index] ?? -1) >= 0 ? [] : [{ name: names[index] ?? extra.name, text: extra.text }]));
  return {
    sources: [...map.sources, ...added.map((extra) => extra.name)],
    sourcesContent: map.sourcesContent === undefined ? undefined : [...map.sourcesContent, ...added.map((extra) => extra.text)],
    mappings: lines.join(';'),
  };
}

/** The index of the source of `map` that is the file `id` (its path, then its text), or -1. A text that matches twice is not trusted. */
export function findFoldedSource(map: MapFields, id: string, code: string, baseDir: string): number {
  const wanted = path.resolve(id);
  const byPath = map.sources.findIndex((source) => source !== null && path.resolve(baseDir, source) === wanted);
  if (byPath >= 0) return byPath;
  const byText = map.sources.flatMap((_, index) => (map.sourcesContent?.[index] === code ? [index] : []));
  return byText.length === 1 ? (byText[0] ?? -1) : -1;
}

/**
 * The map of a chunk as Rollup gives it (`SourceMap`, rollup@4.55.2 rollup.d.ts): its fields, and the two methods that a later
 * plugin or a caller of the JS API reads it with. A restore returns a map with the same shape.
 */
export interface ChunkMap extends MapFields {
  version: number;
  file?: string;
  sources: (string | null)[];
  sourcesContent?: (string | null)[];
  names?: string[];
  mappings: string;
  /** The JSON of the map. */
  toString(): string;
  /** The map as a `data:` URL. */
  toUrl(): string;
}

/** A restored chunk map: it carries the fields of the map it replaces and, on its prototype, `toString()` and `toUrl()` (as Rollup's `SourceMap` does). */
class RestoredMap implements ChunkMap {
  declare version: number;
  declare file?: string;
  declare sources: (string | null)[];
  declare sourcesContent?: (string | null)[];
  declare names?: string[];
  declare mappings: string;

  constructor(from: MapFields, restored: RestoredFields) {
    // Every own data field of the replaced map (`debugId`, `x_google_ignoreList`, ...) stays; the three that a restore rewrites follow.
    // A method of the replaced map is not copied: Vite 8's map holds `toString`/`toUrl` closures over its own data, which would keep
    // the text of the map before the restore.
    const data = Object.fromEntries(Object.entries(from).filter(([, value]) => typeof value !== 'function'));
    Object.assign(this, data, { sources: restored.sources, sourcesContent: restored.sourcesContent ?? from.sourcesContent, mappings: restored.mappings });
  }

  toString(): string {
    return JSON.stringify(this);
  }

  toUrl(): string {
    return `data:application/json;charset=utf-8;base64,${Buffer.from(this.toString()).toString('base64')}`;
  }
}

/** The part of a Rollup chunk that a restore reads and rewrites. */
interface FoldedChunk {
  type: 'chunk';
  fileName: string;
  /** The name of the `.map` asset of the chunk: `output.sourcemapFileNames` changes it, and it is null for an inline or no map. */
  sourcemapFileName?: string | null;
  code: string;
  map: ChunkMap | null;
}

/** The part of a Rollup asset: the `.map` file written beside a chunk. */
interface FoldedAsset {
  type: 'asset';
  fileName: string;
  source: string | Uint8Array;
}

type BundleItem = { type: string; fileName: string };

/** A module whose sources were folded: its id, and where its extras sit. */
export interface FoldedModule {
  id: string;
  layout: FoldedLayout;
}

const INLINE_MAP = /\/\/# sourceMappingURL=data:application\/json;charset=utf-8;base64,[A-Za-z0-9+/=]+/;

function isChunk(item: BundleItem): item is FoldedChunk {
  return item.type === 'chunk' && 'code' in item && typeof item.code === 'string' && 'map' in item;
}

function isAsset(item: BundleItem): item is FoldedAsset {
  return item.type === 'asset' && 'source' in item;
}

/**
 * The name of an extra in a chunk map, in the style of the name the map gives its primary source: the path from the
 * directory of the primary module to the extra, joined to the directory of that name.
 */
function extraName(primaryName: string, primaryId: string, extra: string): string {
  const posix = path.posix;
  const from = posix.dirname(primaryId.replace(/\\/g, '/'));
  const relative = posix.relative(from, extra.replace(/\\/g, '/'));
  return posix.join(posix.dirname(primaryName.replace(/\\/g, '/')), relative);
}

/**
 * `generateBundle`: gives every folded extra of every chunk map a source of its own again, and writes the same map to the
 * `.map` file of the chunk and to its inline comment when it has one. A chunk that does not name a folded module is left as
 * it is. Rollup writes the `.map` asset before this hook (rollup@4.55.2 rollup.js:22074-22081), so the asset is patched here.
 */
export function restoreBundle(
  modules: ReadonlyMap<string, FoldedModule>,
  options: { dir?: string; file?: string },
  bundle: Record<string, BundleItem>,
): void {
  if (modules.size === 0) return;
  const outputDir = options.dir ?? (options.file === undefined ? process.cwd() : path.dirname(path.resolve(options.file)));
  for (const item of Object.values(bundle)) {
    if (!isChunk(item) || item.map === null) continue;
    let map = item.map;
    const baseDir = path.resolve(outputDir, path.dirname(item.fileName));
    let changed = false;
    for (const folded of modules.values()) {
      const primary = findFoldedSource(map, folded.id, folded.layout.code, baseDir);
      if (primary < 0) continue;
      const primaryName = map.sources[primary];
      if (primaryName === null || primaryName === undefined) continue;
      const names = folded.layout.extras.map((extra) => extraName(primaryName, folded.id, extra.name));
      const known = folded.layout.extras.map((extra) => findFoldedSource(map, extra.name, extra.text, baseDir));
      const restored = restoreFoldedSources(map, primary, folded.layout, names, known);
      // A new object, not an in-place change: Vite 8 ignores the change of a field of the map it handed to the hook.
      map = new RestoredMap(map, restored);
      item.map = map;
      changed = true;
    }
    if (!changed) continue;
    const text = map.toString();
    // The asset sits under the name the chunk gives it (`output.sourcemapFileNames`), `<chunk>.map` by default.
    const file = bundle[item.sourcemapFileName ?? `${item.fileName}.map`];
    if (file !== undefined && isAsset(file)) file.source = text;
    if (INLINE_MAP.test(item.code)) {
      item.code = item.code.replace(INLINE_MAP, `//# sourceMappingURL=data:application/json;charset=utf-8;base64,${Buffer.from(text).toString('base64')}`);
    }
  }
}
