// Prints the newest published stable TypeScript 7.1 patch: the weekly workflow `typescript-7-1-newest.yml` installs it.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** A stable version of the 7.1 line: no pre-release, no other minor. */
const STABLE_7_1 = /^7\.1\.(\d+)$/;

/** The newest stable 7.1 patch of `versions`, the patches compared as numbers. Throws when there is none. */
export function newestPatch(versions) {
  const patches = versions.flatMap((version) => STABLE_7_1.exec(version)?.[1] ?? []).map(Number);
  if (patches.length === 0) throw new Error('newest-typescript-patch: no stable TypeScript 7.1 is published');
  return `7.1.${Math.max(...patches)}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const published = JSON.parse(execFileSync('npm', ['view', 'typescript', 'versions', '--json'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
  console.log(newestPatch(published));
}
