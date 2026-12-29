/**
 * The errors of a rewritten file, given in the source. `sourcePositionOf` is the one function that maps a position of the
 * transformed text back: it reads the layout the edits recorded, so no source map is decoded for an error.
 *
 * No compiler is imported: the program and its diagnostics are read through the shapes below.
 */
import type { SessionFileMap } from './emittedMap';
import type { PlacedEdit, ReplacedRange, TextLayout } from './text/edits';
import { lineStartsOf, positionAt } from './text/mappings';

export interface SourcePosition {
  /** 0: the transformed file. 1, 2, ...: a file a copy comes from. */
  source: number;
  offset: number;
  /** Where the replaced text ends, for a position in text that stands for a source range. */
  end?: number;
  /** Set for a position in generated code: the container, `offset` being its `defineBuilderConfig` call. */
  container?: string;
}

/** A replaced range with a copy on one side only holds the text written for it: of its length, or a member access. */
const isWritten = (between: string, length: number | undefined): boolean =>
  (length === undefined ? /^[\w$.]*$/.test(between) : between.length <= length);

/** The replaced range the generated text at `offset` stands for, told by the copies around it. */
function replacedAt(code: string, layout: TextLayout, edit: PlacedEdit, offset: number): ReplacedRange | undefined {
  if (!edit.replaced?.length) return undefined;
  const inside = layout.copies.filter((copy) => copy.gen >= edit.gen && copy.gen + copy.length <= edit.gen + edit.length);
  const before = inside.filter((copy) => copy.gen + copy.length <= offset).at(-1);
  const after = inside.find((copy) => copy.gen > offset);
  return edit.replaced.find((range) => {
    const follows = before !== undefined && before.source === range.source && before.orig + before.length === range.start;
    const precedes = after !== undefined && after.source === range.source && after.orig === range.end;
    if (follows && precedes) return true;
    if (follows) return isWritten(code.slice(before.gen + before.length, offset + 1), range.length);
    return precedes && isWritten(code.slice(offset, after.gen), range.length);
  });
}

/** The source position of an offset of the transformed text. */
export function sourcePositionOf(record: Pick<SessionFileMap, 'code' | 'layout' | 'originalText'>, offset: number): SourcePosition {
  const { code, layout } = record;
  if (code === undefined || layout === undefined) return { source: 0, offset };
  const copy = layout.copies.find((item) => offset >= item.gen && offset < item.gen + item.length);
  if (copy) return { source: copy.source, offset: copy.orig + offset - copy.gen };
  const edit = layout.edits.find((item) => offset >= item.gen && offset < item.gen + item.length);
  // Past every part: the end of the text.
  if (!edit) return { source: 0, offset: record.originalText.length };
  const range = replacedAt(code, layout, edit, offset);
  if (range) return { source: range.source, offset: range.start, end: range.end };
  if (edit.container) return { source: 0, offset: edit.container.at, container: edit.container.name };
  return { source: 0, offset: edit.start, end: edit.end };
}

const generatedNote = (container: string): string =>
  `This error comes from the code generated for container ${container} and has no line in the source.`;

/** The start and the length of a range of the transformed text, in the source. */
function sourceRangeOf(record: SessionFileMap, start: number, length: number): SourcePosition & { length: number } {
  const from = sourcePositionOf(record, start);
  if (from.container !== undefined) return { ...from, length: 'defineBuilderConfig'.length };
  if (length === 0) return { ...from, length };
  const last = sourcePositionOf(record, start + length - 1);
  const whole = last.source === from.source && last.container === undefined ? last : from;
  return { ...from, length: Math.max(1, (whole.end ?? whole.offset + 1) - from.offset) };
}

/** A line and a column of the transformed file, in the source. `file` is set when the source is another file. All zero-based. */
export function sourceLocationOf(
  record: SessionFileMap,
  line: number,
  character: number,
): { file?: string; line: number; character: number; note?: string } {
  const code = record.code ?? record.originalText;
  const at = sourcePositionOf(record, (lineStartsOf(code)[line] ?? code.length) + character);
  const other = at.source === 0 ? undefined : record.copied?.[at.source - 1];
  const found = positionAt(lineStartsOf(other?.text ?? record.originalText), at.offset);
  return {
    ...(other ? { file: other.file } : {}),
    line: found.line,
    character: found.column,
    ...(at.container !== undefined ? { note: generatedNote(at.container) } : {}),
  };
}

interface FileShape {
  fileName: string;
  path?: string;
  resolvedPath?: string;
  originalFileName?: string;
  impliedNodeFormat?: number;
  isDeclarationFile?: boolean;
  /** Set on a file made here from the source text: its positions are source positions already. */
  neoSource?: boolean;
}

interface Chain {
  messageText: string;
}

interface DiagnosticShape {
  file?: FileShape;
  start?: number;
  length?: number;
  messageText: string | Chain;
  relatedInformation?: DiagnosticShape[];
  /** A diagnostic whose option of this name is set is not reported by a builder program. */
  skippedOn?: string;
  category?: number;
  code?: number;
}

type Read = (file?: FileShape, token?: unknown) => DiagnosticShape[];

/** What is read and replaced of a program. The last three are the ones a builder program reads semantic errors with. */
interface ProgramShape {
  getCompilerOptions(): Record<string, unknown>;
  getSourceFile(name: string): FileShape | undefined;
  getSourceFileByPath(path: string): FileShape | undefined;
  getSyntacticDiagnostics: Read;
  getSemanticDiagnostics: Read;
  getDeclarationDiagnostics: Read;
  getBindAndCheckDiagnostics: Read;
  getProgramDiagnostics: Read;
  emit(...args: unknown[]): { diagnostics: readonly DiagnosticShape[] };
}

/** A `SourceFile` of the compiler for `text`, parsed as `like` is. */
export type CreateSource = (like: unknown, text: string) => unknown;

const SOURCE = '?neosyringe-source';
const HELD = '?neosyringe-held';
const HIDDEN = 'neosyringeHeld';

/** The files whose errors this process has held out of the cache of a builder program. */
const heldFiles = new Set<string>();

/** The files of the source texts of one program, made at the first error that needs one. */
function sourceFiles(program: ProgramShape, records: ReadonlyMap<string, SessionFileMap>, create: CreateSource): (name: string) => FileShape | undefined {
  const made = new Map<string, FileShape>();
  return (name) => {
    const like = program.getSourceFile(name);
    const record = records.get(name);
    if (like === undefined || record === undefined) return like;
    let file = made.get(name);
    if (file === undefined) {
      file = create(like, record.originalText) as FileShape;
      // Sorted and de-duplicated as the file of the program (`path`); kept apart in a buildinfo (`resolvedPath`).
      const { path, originalFileName, impliedNodeFormat } = like;
      Object.assign(file, { path, originalFileName, impliedNodeFormat, resolvedPath: `${like.resolvedPath}${SOURCE}`, neoSource: true });
      made.set(name, file);
    }
    return file;
  };
}

const withNote = (message: string | Chain, note: string): string | Chain =>
  (typeof message === 'string' ? `${message} ${note}` : { ...message, messageText: `${message.messageText} ${note}` });

/** A diagnostic of the rewritten text, and its related information, moved to the source. */
function mapper(records: ReadonlyMap<string, SessionFileMap>, fileOf: (name: string) => FileShape | undefined): (diagnostic: DiagnosticShape) => DiagnosticShape {
  const placeOf = (diagnostic: DiagnosticShape): Partial<DiagnosticShape> | undefined => {
    const { file, start } = diagnostic;
    if (file === undefined || file.neoSource === true || start === undefined) return undefined;
    const record = records.get(file.fileName);
    if (record === undefined) return undefined;
    const at = sourceRangeOf(record, start, diagnostic.length ?? 0);
    const target = fileOf(at.source === 0 ? file.fileName : (record.copied?.[at.source - 1]?.file ?? ''));
    if (target === undefined) return undefined;
    const note = at.container === undefined ? {} : { messageText: withNote(diagnostic.messageText, generatedNote(at.container)) };
    return { file: target, start: at.offset, length: at.length, ...note };
  };
  const moved = (diagnostic: DiagnosticShape): DiagnosticShape => {
    const place = placeOf(diagnostic);
    const related = diagnostic.relatedInformation?.map(moved);
    if (place === undefined && !related?.some((item, index) => item !== diagnostic.relatedInformation?.[index])) return diagnostic;
    return { ...diagnostic, ...place, ...(related ? { relatedInformation: related } : {}) };
  };
  return moved;
}

/**
 * What the version of a rewritten file holds beside its transformed text. A builder program that emits declarations keeps the
 * errors of an emit at their place in the source, so there a file whose source moved is another version, and is emitted again.
 * `options` are the compiler options, read by name as every option this module reads.
 */
export function versionedSources(options: object, record: SessionFileMap | undefined): string {
  const { declaration, composite } = options as Record<string, unknown>;
  if (record === undefined || (declaration !== true && composite !== true)) return '';
  return ['', record.originalText, ...(record.copied ?? []).map((copy) => copy.text)].join('\0');
}

/**
 * A builder program keeps what `getBindAndCheckDiagnostics` answers and writes it in the buildinfo as offsets, which it reads
 * back on the file without asking again. An offset of a rewritten file is one of the transformed text, so its errors are not
 * given to it to report: it keeps one hidden marker, and reads them from `getProgramDiagnostics`, which it asks at every build
 * and keeps nowhere. A build that does not rewrite the file sees another version of it, checks it, and drops the marker.
 *
 * A file that is not rewritten keeps its errors in the cache: a program this module did not wrap, such as the one of plain
 * `tsc`, does not check that file again and reads them there. A place they name in a rewritten file is moved to the source,
 * and every place they name in another file is cached under the path of its source text (`underSourcePath`).
 */
function holdOutOfCache(program: ProgramShape, records: ReadonlyMap<string, SessionFileMap>, moved: (diagnostic: DiagnosticShape) => DiagnosticShape): void {
  const bind = program.getBindAndCheckDiagnostics.bind(program);
  const read = program.getProgramDiagnostics.bind(program);
  const byPath = program.getSourceFileByPath.bind(program);
  const options = program.getCompilerOptions();
  options[HIDDEN] = true;
  // The marker names its file through this one, which a build reads back and writes again as it is.
  const heldAs = (file: FileShape): FileShape => ({ fileName: file.fileName, path: file.path, resolvedPath: `${file.resolvedPath}${HELD}` });
  // Category 3 is a message. It is never reported.
  const marker = (file: FileShape): DiagnosticShape => ({ file: heldAs(file), start: 0, length: 0, messageText: '', category: 3, code: 0, skippedOn: HIDDEN });
  Object.assign(program, {
    getBindAndCheckDiagnostics: (file: FileShape, token?: unknown) => {
      const found = bind(file, token);
      // A path stays held: another project of this process can read the same file and find nothing to hold.
      if (!records.has(file.fileName) || found.length === 0) return found.map((item) => underSourcePath(file, moved(item)));
      heldFiles.add(file.resolvedPath ?? '');
      return [marker(file)];
    },
    getProgramDiagnostics: (file: FileShape) => {
      const held = heldFiles.has(file.resolvedPath ?? '') ? bind(file).filter((item) => !item.skippedOn || !options[item.skippedOn]) : [];
      return [...held, ...read(file)].map(moved);
    },
    getSourceFileByPath: (path: string) => {
      if (!path.endsWith(HELD)) return byPath(path);
      const file = byPath(path.slice(0, -HELD.length));
      if (file === undefined) return undefined;
      heldFiles.add(file.resolvedPath ?? '');
      return heldAs(file);
    },
  });
}

/** `file`, whose text is the source one, under the path of that text. */
const asSource = (file: FileShape): FileShape =>
  Object.assign(Object.create(file) as FileShape, { resolvedPath: `${file.resolvedPath}${SOURCE}`, neoSource: true });

/**
 * A related place in another file is cached without a check of that file at the next build: one that rewrites it would read
 * the offsets on the generated text. So the place names the source text, in every program, also one that rewrites nothing.
 * A declaration file is never rewritten, and an error of `owner` naming `owner` is checked again when `owner` changes.
 */
function underSourcePath(owner: FileShape, diagnostic: DiagnosticShape): DiagnosticShape {
  const named = (info: DiagnosticShape): DiagnosticShape => {
    const { file } = info;
    if (file === undefined || file.neoSource === true || file.isDeclarationFile === true || file.fileName === owner.fileName) return info;
    return { ...info, file: asSource(file) };
  };
  const related = diagnostic.relatedInformation?.map(named);
  if (!related?.some((item, index) => item !== diagnostic.relatedInformation?.[index])) return diagnostic;
  return { ...diagnostic, relatedInformation: related };
}

/**
 * A place a builder program cached on a source text, of a declaration error or of a related information, is read back under the
 * same path: the builder writes it again as it is, and a later build that rewrites the file reads it on the source text too.
 * `textOf` gives the file of the source text of a rewritten file, and the file of the program for any other.
 */
function readBackOnSource(program: ProgramShape, textOf: (name: string) => FileShape | undefined): void {
  const byPath = program.getSourceFileByPath.bind(program);
  Object.assign(program, {
    getSourceFileByPath: (path: string) => {
      if (!path.endsWith(SOURCE)) return byPath(path);
      const file = byPath(path.slice(0, -SOURCE.length));
      if (file === undefined) return undefined;
      const source = textOf(file.fileName);
      // Not rewritten by this build: its text is the source one.
      return source === file ? asSource(file) : source;
    },
  });
}

/**
 * A program that rewrites no file reads the places an earlier build cached on a source text, and caches its own the same way:
 * a later build may rewrite a file they name. Nothing else of it changes.
 */
export function cacheSourcePlaces(program: object): void {
  const target = program as ProgramShape;
  const bind = target.getBindAndCheckDiagnostics.bind(target);
  readBackOnSource(target, (name) => target.getSourceFile(name));
  Object.assign(program, {
    getBindAndCheckDiagnostics: (file: FileShape, token?: unknown) => bind(file, token).map((item) => underSourcePath(file, item)),
  });
}

/**
 * Makes every error `program` answers one of the source: `records` holds the files it reads rewritten. The program object stays
 * the same one. No layout is read before a first error.
 */
export function composeSourceDiagnostics(program: object, records: ReadonlyMap<string, SessionFileMap>, create: CreateSource): void {
  const target = program as ProgramShape;
  const fileOf = sourceFiles(target, records, create);
  const moved = mapper(records, fileOf);
  const syntactic = target.getSyntacticDiagnostics.bind(target);
  const semantic = target.getSemanticDiagnostics.bind(target);
  const declaration = target.getDeclarationDiagnostics.bind(target);
  const emit = target.emit.bind(target);
  holdOutOfCache(target, records, moved);
  readBackOnSource(target, fileOf);
  Object.assign(program, {
    getSyntacticDiagnostics: (file?: FileShape, token?: unknown) => syntactic(file, token).map(moved),
    getSemanticDiagnostics: (file?: FileShape, token?: unknown) => semantic(file, token).map(moved),
    getDeclarationDiagnostics: (file?: FileShape, token?: unknown) => declaration(file, token).map(moved),
    emit: (...args: unknown[]) => {
      const result = emit(...args);
      return { ...result, diagnostics: result.diagnostics.map(moved) };
    },
  });
}
