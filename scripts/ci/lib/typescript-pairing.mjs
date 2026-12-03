// scripts/ci/lib/typescript-pairing.mjs
// Which ts-patch major goes with which TypeScript line. An exact x.y.z outside every line has none.

/** One supported TypeScript line and the ts-patch major that patches it. */
export const PAIRINGS = [
  { typescript: '~5.9.3', tsPatch: 3 },
  { typescript: '~6.0.3', tsPatch: 4 },
];

/**
 * The ts-patch major for an exact `x.y.z` inside a tilde line (`~5.9.3` is `>=5.9.3 <5.10.0`).
 * `undefined` when `version` is not an exact x.y.z, or sits outside every line.
 */
export function tsPatchMajorFor(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return undefined;
  const [major, minor, patch] = version.split('.').map(Number);
  for (const pairing of PAIRINGS) {
    const match = /^~(\d+)\.(\d+)\.(\d+)$/.exec(pairing.typescript);
    if (!match) continue;
    const [lineMajor, lineMinor, linePatch] = match.slice(1).map(Number);
    if (major === lineMajor && minor === lineMinor && patch >= linePatch) return pairing.tsPatch;
  }
  return undefined;
}
