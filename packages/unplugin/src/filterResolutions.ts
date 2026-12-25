import { realpathSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { optionsFingerprint, type SourceFiles } from '@djodjonx/neosyringe-core/context';

/**
 * The module resolutions the import filter keeps. A kept one is reused only while every lookup that decided it still answers
 * the same: no watcher event is needed to see a change.
 */

/** What one resolution looked at. */
interface Lookups {
  /** Files asked for, and whether each one was there. */
  files: Map<string, boolean>;
  /** Texts of the `package.json` read. */
  manifests: Map<string, string | undefined>;
  folders: Map<string, boolean>;
  /** The real path of what was there: a link retargeted keeps the same texts. */
  targets: Map<string, string>;
}

interface Kept {
  result: string | undefined;
  lookups: Lookups;
  /**
   * The one build the answer is reused in, when the binding does not say which folders it asked for (the classic one): a folder
   * that appears can change it, and nothing here would name that folder. `undefined`: reused while the lookups hold.
   */
  build: number | undefined;
}

export interface FilterResolutions {
  /** By compiler options, importing file and specifier. */
  kept: Map<string, Kept>;
  /** A number per compiler options value, and per object of options already read. */
  optionsByValue: Map<string, number>;
  optionsByObject: WeakMap<object, number>;
  build: number;
}

export interface ResolutionRequest {
  specifier: string;
  from: string;
  options: unknown;
  files: SourceFiles;
  resolve: (files: SourceFiles) => string | undefined;
  /** Once per resolution asked of the compiler, with the (specifier, importer, options) it is for. */
  onResolve?: (pair: string) => void;
}

export function createFilterResolutions(): FilterResolutions {
  return { kept: new Map(), optionsByValue: new Map(), optionsByObject: new WeakMap(), build: 0 };
}

/** Options are compared by value: a project with no tsconfig gives a new object at each call. */
function optionsId(resolutions: FilterResolutions, options: unknown): number {
  const object = typeof options === 'object' && options !== null ? options : undefined;
  const known = object && resolutions.optionsByObject.get(object);
  if (known !== undefined) return known;
  const value = String(optionsFingerprint(options));
  const id = resolutions.optionsByValue.get(value) ?? resolutions.optionsByValue.size;
  resolutions.optionsByValue.set(value, id);
  if (object) resolutions.optionsByObject.set(object, id);
  return id;
}

function isFolder(name: string): boolean {
  try {
    return statSync(name).isDirectory();
  } catch {
    return false;
  }
}

function targetOf(name: string): string {
  try {
    return realpathSync(name);
  } catch {
    return '';
  }
}

/** `files`, with every answer written in `lookups`. */
function recording(files: SourceFiles, lookups: Lookups): SourceFiles {
  return {
    read: (fileName) => {
      const text = files.read(fileName);
      if (path.basename(fileName) === 'package.json') lookups.manifests.set(fileName, text);
      else lookups.files.set(fileName, text !== undefined);
      return text;
    },
    exists: (fileName) => {
      const there = files.exists(fileName);
      lookups.files.set(fileName, there);
      return there;
    },
    directoryExists: (name) => {
      const there = isFolder(name);
      lookups.folders.set(name, there);
      return there;
    },
  };
}

function stillHolds({ lookups }: Kept, files: SourceFiles): boolean {
  for (const [name, there] of lookups.files) if (files.exists(name) !== there) return false;
  for (const [name, text] of lookups.manifests) if (files.read(name) !== text) return false;
  for (const [name, there] of lookups.folders) if (isFolder(name) !== there) return false;
  for (const [name, target] of lookups.targets) if (targetOf(name) !== target) return false;
  return true;
}

/** Records the real path of what the lookups found, once the compiler has answered. */
function recordTargets(lookups: Lookups): void {
  const there = [
    ...[...lookups.files].filter(([, found]) => found).map(([name]) => name),
    ...[...lookups.manifests].filter(([, text]) => text !== undefined).map(([name]) => name),
    ...[...lookups.folders].filter(([, found]) => found).map(([name]) => name),
  ];
  for (const name of there) lookups.targets.set(name, targetOf(name));
}

/** The kept answer of a request while its lookups hold, else what the compiler answers now. */
export function keptResolution(resolutions: FilterResolutions, request: ResolutionRequest): string | undefined {
  const id = optionsId(resolutions, request.options);
  const key = `${id}\0${request.from}\0${request.specifier}`;
  const known = resolutions.kept.get(key);
  if (known && (known.build === undefined || known.build === resolutions.build) && stillHolds(known, request.files)) return known.result;
  const lookups: Lookups = { files: new Map(), manifests: new Map(), folders: new Map(), targets: new Map() };
  request.onResolve?.(`${request.specifier} from ${request.from} (options ${id})`);
  const result = request.resolve(recording(request.files, lookups));
  // A resolution that looked at nothing through `files` (a Deno project) cannot be checked again.
  if (lookups.files.size + lookups.manifests.size + lookups.folders.size === 0) {
    resolutions.kept.delete(key);
    return result;
  }
  const build = lookups.folders.size === 0 ? resolutions.build : undefined;
  recordTargets(lookups);
  resolutions.kept.set(key, { result, lookups, build });
  return result;
}
