import { copyFileSync } from 'node:fs';
import path from 'node:path';
import { packOnce, readCandidate } from '../../../scripts/ci/lib/candidate.mjs';

/**
 * Puts the archives of the product in `dest`: those of the candidate whose manifest is `candidatePath` (their bytes,
 * copied under their own file names), or, with none, one `pnpm pack` of each of `names` under `<repo>/packages`, from
 * the build on disk. Returns where they came from.
 */
export function placeArchives(dest: string, candidatePath: string | undefined, repo: string, names: readonly string[]): 'candidate' | 'packed' {
  if (candidatePath === undefined || candidatePath === '') {
    for (const name of names) packOnce(path.join(repo, 'packages', name), dest);
    return 'packed';
  }
  for (const pkg of readCandidate(candidatePath).packages) copyFileSync(pkg.file, path.join(dest, path.basename(pkg.file)));
  return 'candidate';
}
