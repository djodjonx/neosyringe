import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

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
