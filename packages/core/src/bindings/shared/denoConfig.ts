import * as path from 'node:path';
import { diskFiles } from '../../app/diskFiles';

const NAMES = ['deno.json', 'deno.jsonc'];

export function isDenoConfig(file: string): boolean {
  return NAMES.includes(path.basename(file));
}

/** The nearest `deno.json` or `deno.jsonc` from `cwd` upward, with `/`, or `undefined`. */
export function findDenoConfig(cwd: string): string | undefined {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const found = NAMES.map((name) => path.join(dir, name)).find((file) => diskFiles.exists(file));
    if (found !== undefined) return found.replace(/\\/g, '/');
    if (path.dirname(dir) === dir) return undefined;
  }
}
