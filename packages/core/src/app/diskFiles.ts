import { statSync } from 'node:fs';
import type { SourceFiles } from '../compiler';
import { cachedFileExists, readText } from '../model/mappedFiles';

/**
 * The files of the disk, and of a runtime cache under their names: `read` is `undefined` for a file that is not there, `exists`
 * is true for a file and not for a directory.
 */
export const diskFiles: SourceFiles = {
  read: (fileName) => {
    try {
      return readText(fileName);
    } catch {
      return undefined;
    }
  },
  exists: (fileName) => {
    try {
      return statSync(fileName).isFile();
    } catch {
      return cachedFileExists(fileName);
    }
  },
};
