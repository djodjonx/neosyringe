// The version ranges the tests of tests/ci read in the manifests of examples/: no semver package.

type Triple = readonly [number, number, number];

function parseVersion(text: string): Triple | undefined {
  const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
  return found === null ? undefined : [Number(found[1]), Number(found[2]), Number(found[3])];
}

function atLeast(version: Triple, floor: Triple): boolean {
  for (let at = 0; at < 3; at++) {
    if ((version[at] ?? 0) !== (floor[at] ?? 0)) return (version[at] ?? 0) > (floor[at] ?? 0);
  }
  return true;
}

/** Whether `version` is in `range`: `x.y.z`, `^x.y.z` or `~x.y.z` only, undefined for anything else. */
export function satisfies(version: string, range: string): boolean | undefined {
  const found = /^([\^~]?)(\d+\.\d+\.\d+)$/.exec(range);
  const floor = found === null ? undefined : parseVersion(found[2] ?? '');
  const actual = parseVersion(version);
  if (found === null || floor === undefined || actual === undefined) return undefined;
  const [major, minor] = floor;
  if (found[1] === '') return actual.join('.') === floor.join('.');
  if (found[1] === '~') return actual[0] === major && actual[1] === minor && atLeast(actual, floor);
  if (major > 0) return actual[0] === major && atLeast(actual, floor);
  if (minor > 0) return actual[0] === 0 && actual[1] === minor && atLeast(actual, floor);
  return actual.join('.') === floor.join('.');
}
