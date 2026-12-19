import { readFileSync, statSync } from 'node:fs';
import type { SourceFiles } from '../compiler';

/** The files of the disk: `read` is `undefined` for a file that is not there, `exists` is true for a file and not for a directory. */
export const diskFiles: SourceFiles = {
  read: (fileName) => {
    try {
      return readFileSync(fileName, 'utf8');
    } catch {
      return undefined;
    }
  },
  exists: (fileName) => {
    try {
      return statSync(fileName).isFile();
    } catch {
      return false;
    }
  },
};
