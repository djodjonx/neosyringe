import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

/** True when a relative path leaves its root (`..`) or names another drive or root. */
function leaves(relative: string): boolean {
  return relative === '..' || relative.startsWith('..' + path.sep) || relative.startsWith('../') || path.isAbsolute(relative);
}

/**
 * The real path of a file, or of its nearest existing parent plus the names below it. A file that does not exist yet
 * (a path a test or a generated container names) still resolves the links of the directory it sits in.
 */
export function canonicalPath(file: string): string {
  const resolved = path.resolve(file);
  const missing: string[] = [];
  let current = resolved;
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) return resolved;
    missing.push(path.basename(current));
    current = parent;
  }
  let real: string;
  try {
    real = realpathSync(current);
  } catch {
    return resolved;
  }
  for (const part of missing.reverse()) real = path.join(real, part);
  return real;
}

/**
 * `path.relative(root, file)`, with the links of both paths resolved when the plain spelling leaves the root. A project
 * root reached through a symlink (macOS `/var` is `/private/var`, a linked checkout) and a file a bundler spells by its
 * real path are the same project: the identity must not depend on which spelling each tool used. A file that is outside
 * the root in both spellings keeps the plain relative path.
 */
export function relativeToRoot(root: string, file: string): string {
  const plain = path.relative(root, file);
  if (!leaves(plain)) return plain;
  const real = path.relative(canonicalPath(root), canonicalPath(file));
  return leaves(real) ? plain : real;
}
