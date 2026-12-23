import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as ts from 'typescript';
import { diskFiles } from '../../app/diskFiles';
import { canonicalCacheName, mapFile, mapFolder, mapText } from '../../model/mappedFiles';
import { createDenoInfo, type DenoInfo, type DenoModule, type DenoNpmPackage } from './denoInfo';
import { resolveName } from './resolution';
import type { ClassicOptions, ClassicResolutionMode, Compiler } from './types';

/**
 * The imports of a Deno project, resolved to what `deno info` answers: the import map, `jsr:` and `npm:`. The compiler still
 * resolves a relative import and, inside an npm package, the whole of the package (`exports`, types): the graph gives it the
 * folder of each package.
 */

const JSR = /^https:\/\/jsr\.io\/(@[^/]+)\/([^/]+)\/([^/]+)\/(.+)$/;
const NPM = /^npm:\/?((?:@[^/]+\/)?[^/@]+)@([^/]+)(\/.*)?$/;
/** No file has this name: an npm package is resolved as from a file beside its folder. */
const BESIDE = '__neosyringe__.ts';
const NONE: ts.ResolvedModuleWithFailedLookupLocations = { resolvedModule: undefined };

type Dependency = NonNullable<DenoModule['dependencies']>[number];

const slashed = (file: string): string => file.replace(/\\/g, '/');
/** A module of a file is kept under its path: two spellings of one URL are one file. */
const keyOf = (url: string): string => (url.startsWith('file:') ? slashed(fileURLToPath(url)) : url);

function resolvedAs(name: string, external: boolean): ts.ResolvedModuleWithFailedLookupLocations {
  const extension = (/\.d\.[cm]?ts$/.exec(name)?.[0] ?? path.extname(name)) as ts.Extension;
  return { resolvedModule: { resolvedFileName: name, extension, isExternalLibraryImport: external } as ts.ResolvedModuleFull };
}

export class DenoGraph {
  readonly #compiler: Compiler;
  readonly #root: string;
  readonly #fileNames: readonly string[];
  readonly #ask: (files: readonly string[]) => DenoInfo[];
  readonly #modules = new Map<string, DenoModule>();
  readonly #redirects = new Map<string, string>();
  readonly #npm = new Map<string, DenoNpmPackage>();
  /** The text each file had when Deno was asked about it. */
  readonly #asked = new Map<string, string | undefined>();
  /** The URL of each file of a JSR package, by the name the program gives it. */
  readonly #urlOf = new Map<string, string>();

  constructor(compiler: Compiler, root: string, fileNames: readonly string[]) {
    this.#compiler = compiler;
    this.#root = slashed(root);
    this.#fileNames = fileNames.map(slashed);
    this.#ask = createDenoInfo(root);
  }

  /** `host` reads what the program reads: overlays of a session included. */
  resolve(
    specifier: string,
    fromFile: string,
    options: ClassicOptions,
    { mode, host }: { mode?: ClassicResolutionMode; host?: ts.ModuleResolutionHost },
  ): ts.ResolvedModuleWithFailedLookupLocations {
    const from = slashed(fromFile);
    const jsr = this.#urlOf.has(from);
    if (!jsr && from.includes('/node_modules/')) return this.#byCompiler(specifier, from, options, mode);
    // A compiler host answers that a folder of the cache is not there: between two files of a JSR package, the cache is asked.
    if (/^\.\.?(\/|$)/.test(specifier)) return this.#byCompiler(specifier, from, options, mode, jsr ? undefined : host);
    const to = this.#targetOf(this.#dependencyOf(from, specifier));
    return to === undefined ? NONE : this.#resolvedTo(to, options, mode);
  }

  /** The reason of Deno for an import that goes nowhere. An `https:` import is not read, and is no failure. */
  failureOf(fromFile: string, specifier: string): string | undefined {
    if (/^https?:/.test(specifier)) return undefined;
    const dependency = this.#dependencyOf(slashed(fromFile), specifier);
    const refused = dependency?.type?.error ?? dependency?.code?.error;
    if (refused !== undefined) return refused;
    const to = this.#targetOf(dependency);
    if (to === undefined || (/^https?:/.test(to) && !JSR.test(to))) return undefined;
    const error = this.#modules.get(keyOf(to))?.error;
    if (error !== undefined) return error;
    if (!to.startsWith('npm:') || this.#packageOf(to) !== undefined) return undefined;
    // One npm package that does not resolve leaves every one of them unresolved.
    const first = [...this.#modules.values()].find((module) => module.specifier.startsWith('npm:') && module.error !== undefined);
    return first?.error ?? `Deno resolved no npm package for ${to}`;
  }

  #byCompiler(specifier: string, from: string, options: ClassicOptions, mode: ClassicResolutionMode, host?: ts.ModuleResolutionHost): ts.ResolvedModuleWithFailedLookupLocations {
    const own: ts.ModuleResolutionHost = {
      fileExists: diskFiles.exists,
      readFile: diskFiles.read,
      realpath: (name) => canonicalCacheName(name) ?? name,
    };
    return resolveName(this.#compiler, specifier, from, { options, host: host ?? own, mode });
  }

  #dependencyOf(from: string, specifier: string): Dependency | undefined {
    const url = this.#urlOf.get(from);
    const find = (): Dependency | undefined => this.#modules.get(url ?? from)?.dependencies?.find((item) => item.specifier === specifier);
    const known = find();
    if (known !== undefined || url !== undefined) return known;
    const text = diskFiles.read(from);
    if (this.#asked.has(from) && this.#asked.get(from) === text) return undefined;
    // The first question holds every file of the project, a later one the file that changed.
    const files = this.#asked.size === 0 ? [...new Set([...this.#fileNames, from])] : [from];
    for (const answer of this.#ask(files)) this.#keep(answer);
    for (const file of files) this.#asked.set(file, diskFiles.read(file));
    return find();
  }

  #targetOf(dependency: Dependency | undefined): string | undefined {
    let to = dependency?.type?.specifier ?? dependency?.code?.specifier;
    for (let hop = 0; hop < 10 && to !== undefined && this.#redirects.has(to); hop += 1) to = this.#redirects.get(to);
    return to;
  }

  #packageOf(to: string): { id: string; pack: DenoNpmPackage; below: string } | undefined {
    const named = NPM.exec(to);
    const id = this.#modules.get(to)?.npmPackage ?? `${named?.[1] ?? ''}@${named?.[2] ?? ''}`;
    const pack = this.#npm.get(id);
    return pack === undefined ? undefined : { id, pack, below: named?.[3] ?? '' };
  }

  #resolvedTo(to: string, options: ClassicOptions, mode: ClassicResolutionMode): ts.ResolvedModuleWithFailedLookupLocations {
    if (to.startsWith('npm:')) {
      const found = this.#packageOf(to);
      if (found === undefined) return NONE;
      const beside = `${this.#folderOf(found.id, found.pack).slice(0, -found.pack.name.length)}${BESIDE}`;
      return this.#byCompiler(`${found.pack.name}${found.below}`, beside, options, mode);
    }
    if (to.startsWith('file:')) {
      const file = keyOf(to);
      return diskFiles.exists(file) ? resolvedAs(file, file.includes('/node_modules/')) : NONE;
    }
    const jsr = JSR.exec(to);
    const name = jsr === null ? undefined : `${this.#jsrFolder(jsr)}/${jsr[4]}`;
    return name !== undefined && this.#urlOf.has(name) ? resolvedAs(name, true) : NONE;
  }

  #store(id: string): string {
    return `${this.#root}/node_modules/.deno/${id.replaceAll('/', '+')}/node_modules`;
  }

  /** The folder of a package in the program: the one Deno made in `node_modules`, else the same place with no file. */
  #folderOf(id: string, pack: DenoNpmPackage): string {
    const real = slashed(pack.localPath ?? '');
    return real.startsWith(`${this.#root}/node_modules/`) ? real : `${this.#store(id)}/${pack.name}`;
  }

  #jsrFolder([, scope, name, version]: RegExpExecArray): string {
    return `${this.#store(`${scope}+${name}@${version}`)}/${scope}/${name}`;
  }

  #keep(answer: DenoInfo): void {
    for (const [from, to] of Object.entries(answer.redirects ?? {})) this.#redirects.set(from, to);
    for (const module of answer.modules) this.#keepModule(module);
    const added = Object.entries(answer.npmPackages ?? {});
    for (const [id, pack] of added) this.#npm.set(id, pack);
    for (const [id, pack] of added) this.#mapPackage(id, pack);
  }

  #keepModule(module: DenoModule): void {
    this.#modules.set(keyOf(module.specifier), module);
    const jsr = JSR.exec(module.specifier);
    if (jsr === null || module.local === undefined) return;
    const folder = this.#jsrFolder(jsr);
    mapFile(`${folder}/${jsr[4]}`, slashed(module.local), module.specifier);
    mapText(`${folder}/package.json`, JSON.stringify({ name: `${jsr[1]}/${jsr[2]}`, version: jsr[3] }));
    this.#urlOf.set(`${folder}/${jsr[4]}`, module.specifier);
  }

  /** The folders Deno would make: the package, a link to each dependency, and the types of a package hoisted for all. */
  #mapPackage(id: string, pack: DenoNpmPackage): void {
    if (pack.localPath === undefined) return;
    const folder = this.#folderOf(id, pack);
    mapFolder(folder, slashed(pack.localPath));
    if (pack.name.startsWith('@types/')) mapFolder(`${this.#root}/node_modules/.deno/node_modules/${pack.name}`, slashed(pack.localPath), folder);
    for (const dependency of pack.dependencies) {
      const other = this.#npm.get(dependency);
      if (other?.localPath === undefined || other.name === pack.name) continue;
      mapFolder(`${this.#store(id)}/${other.name}`, slashed(other.localPath), this.#folderOf(dependency, other));
    }
  }
}
