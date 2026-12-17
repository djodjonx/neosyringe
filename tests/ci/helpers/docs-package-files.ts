import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { extractTarball } from '../../../scripts/ci/lib/tarball-proof.mjs';
import { recordOf } from './json';

/** A non-private package under `<root>/packages`: its published name and its folder name. */
export interface PublishedPackage {
  name: string;
  dir: string;
}

/** The non-private packages of `<root>/packages`, read from their manifests. */
export function publishedPackages(root: string): PublishedPackage[] {
  const found: PublishedPackage[] = [];
  for (const dir of readdirSync(path.join(root, 'packages')).sort()) {
    let manifest: Record<string, unknown>;
    try {
      manifest = recordOf(readFileSync(path.join(root, 'packages', dir, 'package.json'), 'utf8'), dir);
    } catch {
      continue;
    }
    if (manifest.private === true || typeof manifest.name !== 'string') continue;
    found.push({ name: manifest.name, dir });
  }
  return found;
}

/** The user pages of a repository root: `docs/guide/*.md`, `docs/guide/setup/*.md`, `docs/api/*.md`, `docs/tools/*.md`, `docs/recipes/*.md` and `docs/index.md`. */
export function userPages(root: string): string[] {
  const pages: string[] = [];
  for (const dir of ['guide', 'guide/setup', 'api', 'tools', 'recipes']) {
    let entries: string[] = [];
    try {
      entries = readdirSync(path.join(root, 'docs', dir)).sort();
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.endsWith('.md')) pages.push(`docs/${dir}/${entry}`);
    }
  }
  if (existsSync(path.join(root, 'docs/index.md'))) pages.push('docs/index.md');
  return pages;
}

/** The files of each unpacked archive of `archives` (the `.tgz` files), by package name: paths relative to the package root. */
export function shippedFiles(archives: string, scratch: string): Map<string, Set<string>> {
  const shipped = new Map<string, Set<string>>();
  for (const [index, file] of readdirSync(archives).filter((entry) => entry.endsWith('.tgz')).sort().entries()) {
    const dest = path.join(scratch, String(index));
    mkdirSync(dest, { recursive: true });
    const unpacked = extractTarball(path.join(archives, file), dest);
    const manifest = recordOf(readFileSync(path.join(unpacked, 'package.json'), 'utf8'), file);
    if (typeof manifest.name !== 'string') continue;
    shipped.set(manifest.name, new Set(filesUnder(unpacked, unpacked)));
  }
  return shipped;
}

function filesUnder(dir: string, base: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...filesUnder(full, base));
    else found.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return found;
}

const CITATION = /node_modules\/(@djodjonx\/[a-z0-9-]+)\/([^\s"'`)\]>,;]+)/g;

/**
 * One `page:line name file` per citation `node_modules/<published package>/<file>` of a user page (code fences included)
 * whose file the archive of that package does not hold. `shipped` maps a package name to the files of its archive.
 */
export function citationMisses(root: string, shipped: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const misses: string[] = [];
  for (const page of userPages(root)) {
    const lines = readFileSync(path.join(root, page), 'utf8').split('\n');
    for (const [index, text] of lines.entries()) {
      for (const match of text.matchAll(CITATION)) {
        const name = match[1] ?? '';
        const files = shipped.get(name);
        if (files === undefined) continue;
        const file = (match[2] ?? '').replace(/[.:]+$/, '').replace(/\/+$/, '');
        if (file === '' || files.has(file)) continue;
        misses.push(`${page}:${index + 1} ${name} ${file}`);
      }
    }
  }
  return misses;
}
