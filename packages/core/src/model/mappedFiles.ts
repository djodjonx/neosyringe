import { existsSync, readFileSync, statSync } from 'node:fs';

/**
 * The files a runtime keeps in a cache under names a program cannot use: a JSR module of Deno is a hashed file, an npm package
 * a folder named by its version. A program names each one as in an installed project,
 * `<root>/node_modules/.deno/<package>@<version>/node_modules/<package>/<path>`, and every read by such a name goes through
 * here. A name holds its package and version, so what is mapped never changes and entries only accumulate. A name the disk has
 * (a `node_modules` that Deno made) is read from the disk.
 */

const MARK = '/node_modules/.deno/';

/** One file: where it is and the URL a program imports it by, or its text when no file holds it. */
type Cached = { readonly file: string; readonly url?: string } | { readonly text: string };

const files = new Map<string, Cached>();
/** A package folder of the program: the folder that holds its files, and the one name its files have. */
const folders = new Map<string, { readonly real: string; readonly canonical: string }>();

const slashed = (name: string): string => name.replace(/\\/g, '/');

export function mapFile(name: string, file: string, url: string): void {
  files.set(name, { file, url });
}

export function mapText(name: string, text: string): void {
  files.set(name, { text });
}

/** `canonical` is another name of `real` when `name` is a link to it, as `node_modules` links a dependency. */
export function mapFolder(name: string, real: string, canonical: string = name): void {
  folders.set(name, { real, canonical });
}

/** The package folder a name sits in, `<id>/node_modules/<package>` or the hoisted `node_modules/<package>`, and the rest. */
function folderOf(name: string): { folder: string; below: string } | undefined {
  const at = name.indexOf(MARK);
  if (at < 0) return undefined;
  const parts = name.slice(at + MARK.length).split('/');
  const first = parts[0] === 'node_modules' ? 1 : 2;
  if (parts[first - 1] !== 'node_modules') return undefined;
  const end = first + (parts[first]?.startsWith('@') === true ? 2 : 1);
  if (parts.length < end) return undefined;
  const below = parts.slice(end).join('/');
  return { folder: `${name.slice(0, at + MARK.length)}${parts.slice(0, end).join('/')}`, below: below === '' ? '' : `/${below}` };
}

function cached(name: string): (Cached & { readonly canonical: string }) | undefined {
  const wanted = slashed(name);
  const file = files.get(wanted);
  if (file !== undefined) return { ...file, canonical: wanted };
  const at = folderOf(wanted);
  const folder = at === undefined ? undefined : folders.get(at.folder);
  return at === undefined || folder === undefined ? undefined : { file: `${folder.real}${at.below}`, canonical: `${folder.canonical}${at.below}` };
}

/** The one name of a file of the cache, whatever link named it. */
export function canonicalCacheName(name: string): string | undefined {
  return cached(name)?.canonical;
}

/** The URL a program imports the file by: a name of the cache is one no program has. A file of jsr.io has a URL. */
export function urlOfCacheName(name: string): string | undefined {
  const hit = files.get(slashed(name));
  return hit !== undefined && 'file' in hit ? hit.url : undefined;
}

export function cachedFileExists(name: string): boolean {
  const hit = cached(name);
  if (hit === undefined) return false;
  if ('text' in hit) return true;
  try {
    return statSync(hit.file).isFile();
  } catch {
    return false;
  }
}

export function cachedText(name: string): string | undefined {
  const hit = cached(name);
  if (hit === undefined) return undefined;
  if ('text' in hit) return hit.text;
  try {
    return readFileSync(hit.file, 'utf8');
  } catch {
    return undefined;
  }
}

/** A name that only the cache has: nothing can watch it, nor open it. */
export function isCacheName(name: string): boolean {
  return cached(name) !== undefined && !existsSync(name);
}

export function fileExists(name: string): boolean {
  return existsSync(name) || cachedFileExists(name);
}

/** The text of a file of the disk or of the cache. Throws what the disk throws when neither has it. */
export function readText(name: string): string {
  try {
    return readFileSync(name, 'utf8');
  } catch (error) {
    const text = cachedText(name);
    if (text === undefined) throw error;
    return text;
  }
}
