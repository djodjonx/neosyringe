import * as path from 'node:path';

/**
 * A cache of values by key, each kept for one revision. `getOrCompute(key, revision, compute)` returns the stored value while
 * the revision of that key is the same, and computes it again when it moved. A revision that repeats is the same files: the
 * session moves a revision only when a file the view reaches changed. Entries may hold checker-bound objects: the owner
 * clears the cache when the session ends.
 */
export class RevisionCache<T> {
  readonly #entries = new Map<string, { revision: string; value: T }>();

  getOrCompute(key: string, revision: string, compute: () => T): T {
    const known = this.#entries.get(key);
    if (known?.revision === revision) return known.value;
    const value = compute();
    this.#entries.set(key, { revision, value });
    return value;
  }

  clear(): void {
    this.#entries.clear();
  }
}

/** What a watcher event asks of the session. A reason is recorded with every invalidation. */
export interface WatchInvalidation {
  kind: 'files' | 'environment';
  reason: string;
}

export type WatchEvent = 'create' | 'update' | 'delete';

const CONFIG_FILE = /^(?:(?:ts|js)config(?:\..+)?\.json|deno\.jsonc?|deno\.lock)$/;

/** A file whose edit can change how every module resolves or which options apply, without being a source file. */
export function isEnvironmentFile(file: string): boolean {
  const name = path.posix.basename(file.replace(/\\/g, '/'));
  return name === 'package.json' || CONFIG_FILE.test(name);
}

/**
 * Creation, deletion, a package.json, a tsconfig, a deno.json or its lock change what a module resolves to: the whole environment.
 * An edit of a file the session holds changes that file. An edit of a file it does not hold may be a
 * resolution input (a manifest, a declaration found later), so it counts as the environment.
 */
export function classifyWatchChange(
  file: string,
  event: WatchEvent,
  context: { known: (file: string) => boolean },
): WatchInvalidation {
  if (isEnvironmentFile(file)) {
    return { kind: 'environment', reason: path.posix.basename(file.replace(/\\/g, '/')) === 'package.json' ? 'package-json' : 'config' };
  }
  if (event === 'create') return { kind: 'environment', reason: 'create' };
  if (event === 'delete') return { kind: 'environment', reason: 'delete' };
  if (context.known(file)) return { kind: 'files', reason: 'update' };
  return { kind: 'environment', reason: 'unknown-file' };
}
