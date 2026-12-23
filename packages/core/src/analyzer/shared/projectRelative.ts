import path from 'node:path';
import { canonicalPath } from '../../model/canonicalPath';

/** True when a relative path leaves its root (`..`) or names another drive or root. */
function leaves(relative: string): boolean {
  return relative === '..' || relative.startsWith('..' + path.sep) || relative.startsWith('../') || path.isAbsolute(relative);
}

export { canonicalPath } from '../../model/canonicalPath';

/** The answers of one analysis call, keyed by root and file. Undefined outside a call: nothing outlives it. */
let memo: Map<string, Map<string, string>> | undefined;

/**
 * Runs `read` with `relativeToRoot` answering each `(root, file)` once. The memo is released when the outermost call
 * returns, so a link that moves between two analyses is read again by the next one. A nested call shares the memo.
 */
export function withOriginMemo<T>(read: () => T): T {
  const outermost = memo === undefined;
  if (outermost) memo = new Map();
  try {
    return read();
  } finally {
    if (outermost) memo = undefined;
  }
}

/**
 * `path.relative(root, file)`, with the links of both paths resolved when the plain spelling leaves the root. A project
 * root reached through a symlink (the temporary folder of macOS, a linked checkout) and a file a bundler spells by its
 * real path are the same project: the identity must not depend on which spelling each tool used. A file that is outside
 * the root in both spellings keeps the plain relative path.
 */
export function relativeToRoot(root: string, file: string): string {
  if (memo === undefined) return relativeOnDisk(root, file);
  // Two maps, not one key made of both texts: building that key costs more than the answer it finds.
  let ofRoot = memo.get(root);
  if (ofRoot === undefined) memo.set(root, (ofRoot = new Map()));
  let answer = ofRoot.get(file);
  if (answer === undefined) ofRoot.set(file, (answer = relativeOnDisk(root, file)));
  return answer;
}

/** `relativeToRoot` with no memo. */
function relativeOnDisk(root: string, file: string): string {
  const plain = path.relative(root, file);
  if (!leaves(plain)) return plain;
  const real = path.relative(canonicalPath(root), canonicalPath(file));
  return leaves(real) ? plain : real;
}
