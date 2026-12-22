import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** The one part of `server.watcher` the helper uses. */
export interface ChangeWatcher {
  on(event: 'change', listener: (file: string) => void): unknown;
  off(event: 'change', listener: (file: string) => void): unknown;
}

export interface WatchedEdit {
  watcher: ChangeWatcher;
  file: string;
  content: string;
  /** Called before `content` is written: from then on `done` may resolve. */
  arm: () => void;
  done: Promise<void>;
  /** The longest each wait may last. */
  boundMs: number;
  everyMs: number;
}

/**
 * Writes `content` to `file` once the watcher observes the file. It first rewrites the current content every
 * `everyMs` until a `change` event names the file: a write made before the file is watched is never reported. It
 * then rewrites `content` until `done`: chokidar drops a `change` that follows the previous one too closely.
 */
export function watchedEdit({ watcher, file, content, arm, done, boundMs, everyMs }: WatchedEdit): Promise<void> {
  const target = path.resolve(file);
  return new Promise((resolve, reject) => {
    let rewrite: ReturnType<typeof setInterval> | undefined;
    let bound: ReturnType<typeof setTimeout> | undefined;
    const clearTimers = (): void => {
      clearInterval(rewrite);
      clearTimeout(bound);
    };
    const stop = (): void => {
      clearTimers();
      watcher.off('change', onChange);
    };
    // A test timeout does not stop this: a write that throws rejects, it is never left to the timer.
    const fail = (error: unknown): void => {
      stop();
      reject(error);
    };
    const repeat = (text: string, missing: string): void => {
      clearTimers();
      bound = setTimeout(() => fail(new Error(`${missing} within ${boundMs} ms`)), boundMs);
      const write = (): void => {
        try {
          writeFileSync(file, text);
        } catch (error) {
          fail(error);
        }
      };
      rewrite = setInterval(write, everyMs);
      write();
    };
    function onChange(changed: string): void {
      if (path.resolve(changed) !== target) return;
      watcher.off('change', onChange);
      arm();
      repeat(content, `no watchChange after writing ${file}`);
      done.then(() => {
        stop();
        resolve();
      }, fail);
    }
    // Read before the listener is added: a missing file rejects and leaves nothing behind.
    const current = readFileSync(file, 'utf8');
    watcher.on('change', onChange);
    repeat(current, `no change event for ${file}`);
  });
}
