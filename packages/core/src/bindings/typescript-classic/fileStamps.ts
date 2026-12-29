import type * as ts from 'typescript';

/** What a session knows of the files of the program it built. */
export interface ProgramFiles {
  readonly every: readonly ts.SourceFile[];
  /** The key of each file the session holds. */
  readonly keys: ReadonlyMap<ts.SourceFile, string>;
  /** The keys each file imports. */
  readonly edges: ReadonlyMap<string, ReadonlySet<string>>;
  /** The keys a file imports with no edge to them: who imports one is not known. */
  readonly unfollowed: ReadonlySet<string>;
  /** Whether a file can type a file that does not import it: a script, a `declare module 'x'`, a `declare global`. */
  readonly typesEveryFile: (source: ts.SourceFile) => boolean;
  /** The program reuses nothing of the one before: its resolutions may all be others. */
  readonly rebuilt: boolean;
}

/** The files each file is imported by. */
function importersOf(edges: ProgramFiles['edges']): Map<string, string[]> {
  const importers = new Map<string, string[]>();
  for (const [key, imported] of edges) {
    for (const target of imported) {
      const known = importers.get(target);
      if (known) known.push(key);
      else importers.set(target, [key]);
    }
  }
  return importers;
}

/**
 * The stamp of each file of the programs of one session. A file keeps its stamp from one program to the next while its parse, the
 * parses of what it reaches through its imports and those of the files that type every file are the same: the answers over it hold.
 */
export class FileStamps {
  #stamps = new Map<ts.SourceFile, object>();
  #keys: ReadonlyMap<ts.SourceFile, string> = new Map();

  clear(): void {
    this.#stamps.clear();
    this.#keys = new Map();
  }

  /** What gives the stamp of a file of the program `files` describes. */
  read(files: ProgramFiles): (file: object) => object {
    const { every, keys, typesEveryFile } = files;
    const stamps = new Map<ts.SourceFile, object>();
    const changed = new Set<string>();
    let everything = files.rebuilt;
    for (const source of every) {
      const known = this.#stamps.get(source);
      stamps.set(source, known ?? {});
      if (known !== undefined) continue;
      const key = keys.get(source);
      // A new parse of a file the session holds no key for, such as one of a package: what imports it is not known.
      if (key === undefined) everything = true;
      else changed.add(key);
    }
    // A parse that left the program: its file changed, or is gone.
    for (const source of this.#stamps.keys()) {
      if (stamps.has(source)) continue;
      const key = this.#keys.get(source);
      if (key === undefined || typesEveryFile(source)) everything = true;
      else changed.add(key);
    }
    everything ||= this.#reach(files, changed);
    for (const source of every) {
      const key = keys.get(source);
      if (everything || (key !== undefined && changed.has(key))) stamps.set(source, {});
    }
    this.#stamps = stamps;
    this.#keys = keys;
    // A file the program does not list gets a stamp of its own each time: nothing is kept for it.
    return (file) => stamps.get(file as ts.SourceFile) ?? {};
  }

  /**
   * Adds to `changed` what imports it, however far. True when the answers of any file may differ: one of them types every file, or
   * is imported with no edge.
   */
  #reach({ every, keys, edges, unfollowed, typesEveryFile }: ProgramFiles, changed: Set<string>): boolean {
    const importers = importersOf(edges);
    // A set visits what is added while it is walked.
    for (const key of changed) for (const importer of importers.get(key) ?? []) changed.add(importer);
    return [...changed].some((key) => unfollowed.has(key)) || every.some((source) => {
      const key = keys.get(source);
      return key !== undefined && changed.has(key) && typesEveryFile(source);
    });
  }
}
