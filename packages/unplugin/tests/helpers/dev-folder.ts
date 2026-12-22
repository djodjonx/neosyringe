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
  return {
    open(dir) {
      dirs.push(dir);
      let previous = process.cwd();
      return {
        enter() {
          previous = process.cwd();
          process.chdir(dir);
        },
        leave() {
          process.chdir(previous);
        },
      };
    },
    cleanup() {
      for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    },
  };
}
