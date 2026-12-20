// scripts/ci/lib/typescript-pairing.mjs
// Which ts-patch major goes with which TypeScript line. An exact x.y.z outside every line has none.

/**
 * One supported TypeScript line and the ts-patch major that patches it. `tsPatch` is `undefined` for a line that takes none:
 * `tsc` 7 is a native executable and loads no ts-patch transformer.
 */
export const PAIRINGS = [
  { typescript: '~5.9.3', tsPatch: 3 },
  { typescript: '~6.0.3', tsPatch: 4 },
  { typescript: '~7.1.2', tsPatch: undefined },
];

/** The pairing of an exact `x.y.z` inside a tilde line (`~5.9.3` is `>=5.9.3 <5.10.0`). `undefined` when it sits outside every line. */
function pairingFor(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return undefined;
  const [major, minor, patch] = version.split('.').map(Number);
  for (const pairing of PAIRINGS) {
    const match = /^~(\d+)\.(\d+)\.(\d+)$/.exec(pairing.typescript);
    if (!match) continue;
    const [lineMajor, lineMinor, linePatch] = match.slice(1).map(Number);
    if (major === lineMajor && minor === lineMinor && patch >= linePatch) return pairing;
  }
  return undefined;
}

/** The line of `PAIRINGS` that holds an exact `x.y.z` (`~7.1.2`), or `undefined` when it is not supported. */
export function supportedLine(version) {
  return pairingFor(version)?.typescript;
}

/** The ts-patch major for an exact `x.y.z`. `undefined` when it is outside every line, and for a line that takes no ts-patch. */
export function tsPatchMajorFor(version) {
  return pairingFor(version)?.tsPatch;
}
