import { writeFileSync } from 'node:fs';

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

export function watchedEdit({ file, content, arm, done }: WatchedEdit): Promise<void> {
  arm();
  writeFileSync(file, content);
  return done;
}
