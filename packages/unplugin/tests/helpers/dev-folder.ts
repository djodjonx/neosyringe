import { rmSync } from 'node:fs';

export interface DevFolder {
  enter(): void;
  leave(): void;
}

export interface DevFolders {
  open(dir: string): DevFolder;
  cleanup(): void;
}

/** The working folder of the dev server tests: a test enters its project folder, `cleanup` runs after every test. */
export function devFolders(): DevFolders {
  const dirs: string[] = [];
  let before: string | undefined;
  // Raised by `cleanup`: a handle of an earlier round, held by a timed out test, no longer moves the process.
  let round = 0;
  return {
    open(dir) {
      dirs.push(dir);
      const home = (before ??= process.cwd());
      const opened = round;
      const move = (to: string): void => {
        if (opened === round) process.chdir(to);
      };
      return {
        enter: () => move(dir),
        leave: () => move(home),
      };
    },
    cleanup() {
      round += 1;
      // Back first: a folder cannot be removed from under the process.
      if (before !== undefined) process.chdir(before);
      before = undefined;
      for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    },
  };
}
