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
  /** The build a "not found" may be reused in, when the binding does not say which folders it asked for. */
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

/** The folders the `paths` and `baseUrl` of the options can lead a bare specifier to. */
function aliasTargets(specifier: string, options: unknown): string[] {
  const { paths, baseUrl, pathsBasePath } = (options ?? {}) as { paths?: Record<string, string[]>; baseUrl?: string; pathsBasePath?: string };
  const base = baseUrl ?? pathsBasePath;
  if (base === undefined) return [];
  const targets = baseUrl === undefined ? [] : [path.resolve(baseUrl, specifier)];
  for (const [pattern, substitutions] of Object.entries(paths ?? {})) {
    const [prefix = '', suffix = ''] = pattern.split('*');
    const matches = pattern.includes('*') ? specifier.startsWith(prefix) && specifier.endsWith(suffix) : specifier === pattern;
    if (!matches) continue;
    const matched = specifier.slice(prefix.length, specifier.length - suffix.length);
    for (const substitution of substitutions) targets.push(path.resolve(base, substitution.replace('*', matched)));
  }
  return targets;
}

/**
 * The folders whose creation can change an answer. The classic binding asks the disk about folders itself, and looks at no file
 * of a folder that is not there: they are named from the specifier.
 */
function candidateFolders(specifier: string, from: string, options: unknown): Set<string> {
  const folders = new Set<string>();
  const add = (target: string): void => {
    folders.add(target);
    folders.add(path.dirname(target));
  };
  const own = path.dirname(path.resolve(from));
  if (specifier.startsWith('.') || path.isAbsolute(specifier)) {
    add(path.resolve(own, specifier));
    return folders;
  }
  const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
  const typesName = name.startsWith('@') ? name.slice(1).replace('/', '__') : name;
  for (let at = own; ; at = path.dirname(at)) {
    const modules = path.join(at, 'node_modules');
    for (const folder of [modules, path.join(modules, name), path.join(modules, specifier), path.join(modules, '@types', typesName)]) folders.add(folder);
    if (path.dirname(at) === at) break;
  }
  for (const target of aliasTargets(specifier, options)) add(target);
  return folders;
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

/** Records the folders named from the specifier and the real paths, once the compiler has answered. */
function complete(lookups: Lookups, request: ResolutionRequest): void {
  for (const folder of candidateFolders(request.specifier, request.from, request.options)) lookups.folders.set(folder, isFolder(folder));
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
  const build = result === undefined && lookups.folders.size === 0 ? resolutions.build : undefined;
  complete(lookups, request);
  resolutions.kept.set(key, { result, lookups, build });
  return result;
}
