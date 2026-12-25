/**
 * The one TypeScript range every tool names, and the check that reads a version against it.
 * No import of `typescript`: this module loads when the installed compiler does not.
 */

export const SUPPORTED_TYPESCRIPT = '~5.9.3 || ~6.0.3 || ~7.1.2';

export type TypeScriptSupport = 'ok' | 'unsupported' | 'unknown';

type Version = readonly [number, number, number];

/** A pre-release tag right after the numeric core (`5.0.0-beta.1`). Build metadata (`5.0.0+sha`) is not one. */
const PRERELEASE = /^\s*[=v^~<>]*\d+(?:\.\d+){0,2}-/;

export function isPrerelease(text: string): boolean {
  return PRERELEASE.test(text);
}

/** `5.9.3`, `v5.9`, `5`, `5.0.0-beta.1`: the numeric core, missing parts are 0. `undefined` when there is none. */
export function parseVersion(text: string): Version | undefined {
  const match = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?\s*$/.exec(text);
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) {
    const delta = (a[i] ?? 0) - (b[i] ?? 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

/** Operators whose partial operand (`5`, `5.1`) means the same as that operand filled with zeros, or is handled below. */
const PARTIAL_OPERATORS: readonly string[] = ['>=', '<', '^'];

/**
 * True, false, or `undefined` when the comparator is not one this satisfier reads: a pre-release operand, and a partial
 * operand (`5`, `5.1`) with any operator but `>=`, `<` and `^`. In semver `~5` is `<6.0.0`, `<=5` is `<6.0.0` and
 * `>5` is `>=6.0.0`: reading them as `5.0.0` would give the opposite answer.
 */
function satisfiesComparator(version: Version, comparator: string): boolean | undefined {
  const match = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(comparator);
  const operator = match?.[1] ?? '';
  const operand = match?.[2] ?? '';
  if (operand === '*' || operand.toLowerCase() === 'x') return operator === '' ? true : undefined;
  if (isPrerelease(operand)) return undefined;
  const target = parseVersion(operand);
  if (!target) return undefined;
  const parts = operand.replace(/^\s*v/, '').split('+')[0]?.split('.').length ?? 3;
  if (parts < 3 && !PARTIAL_OPERATORS.includes(operator)) return undefined;
  switch (operator) {
    case '>=': return compare(version, target) >= 0;
    case '>': return compare(version, target) > 0;
    case '<=': return compare(version, target) <= 0;
    case '<': return compare(version, target) < 0;
    case '^': {
      // The first non-zero part is bumped; a partial operand (`^0`, `^0.0`) stops at its last given part.
      const upper: Version =
        target[0] > 0 ? [target[0] + 1, 0, 0]
          : parts === 1 ? [1, 0, 0]
            : target[1] > 0 ? [0, target[1] + 1, 0]
              : parts === 2 ? [0, 1, 0]
                : [0, 0, target[2] + 1];
      return compare(version, target) >= 0 && compare(version, upper) < 0;
    }
    case '~': return compare(version, target) >= 0 && compare(version, [target[0], target[1] + 1, 0]) < 0;
    default: return compare(version, target) === 0;
  }
}

/**
 * Whether `version` satisfies `range`: comparators (`>=`, `>`, `<=`, `<`, `=`, `^`, `~`, exact) joined by spaces (and)
 * and `||` (or). `undefined` when either side is not something this reads (`workspace:*`, a hyphen range, a tag,
 * a pre-release): the caller reports `unknown`, never a guess.
 */
export function satisfies(version: string, range: string): boolean | undefined {
  const parsed = parseVersion(version);
  if (!parsed || isPrerelease(version)) return undefined;
  const alternatives = range.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').split('||').map((part) => part.trim());
  let sawUnknown = false;
  for (const alternative of alternatives) {
    if (alternative === '') return true;
    let all = true;
    for (const comparator of alternative.split(/\s+/)) {
      const result = satisfiesComparator(parsed, comparator);
      if (result === undefined) {
        sawUnknown = true;
        all = false;
        break;
      }
      if (!result) all = false;
    }
    if (all) return true;
  }
  return sawUnknown ? undefined : false;
}

/** A pre-release of TypeScript 7 or later whose `x.y.z` is outside the range: no binding reads it. */
function isPrereleaseOutside(version: string, range: string): boolean {
  const core = isPrerelease(version) ? parseVersion(version) : undefined;
  return core !== undefined && core[0] >= 7 && satisfies(core.join('.'), range) === false;
}

/**
 * `satisfies` true is `ok`, false is `unsupported`, and a version this cannot compare is `unknown`. One exception: a pre-release
 * of major 7 or more outside the range is `unsupported`.
 */
export function supportIn(version: string, range: string): TypeScriptSupport {
  const verdict = satisfies(version, range);
  if (verdict === true) return 'ok';
  if (verdict === false || isPrereleaseOutside(version, range)) return 'unsupported';
  return 'unknown';
}

/** `supportIn` against the range of the product. */
export function checkTypeScript(version: string): TypeScriptSupport {
  return supportIn(version, SUPPORTED_TYPESCRIPT);
}

export function unsupportedTypeScriptMessage(version: string): string {
  return `NEO_TYPESCRIPT_UNSUPPORTED: NeoSyringe supports typescript ${SUPPORTED_TYPESCRIPT}; found ${version}. Install a supported version: npm install -D "typescript@${SUPPORTED_TYPESCRIPT}".`;
}

/** The hosts that read TypeScript 7.1 through a compiler binding of their own, and say so when they cannot. */
export type NativeOnlyHost = 'bundler-plugin' | 'vscode-extension';

const NATIVE_ONLY: Record<NativeOnlyHost, { name: string; use: string }> = {
  'bundler-plugin': {
    name: 'bundler plugin or `neosyringe-check build`',
    use: 'use @djodjonx/neosyringe-plugin with Vite, Rollup, webpack or esbuild, or run `neosyringe-check build` in a project that builds with tsc only.',
  },
  'vscode-extension': { name: 'VS Code extension', use: 'install "NeoSyringe" (djodjonx.neosyringe-vscode): https://djodjonx.github.io/neosyringe/tools/graph#vs-code-extension' },
};

/** The refusal of a host that cannot run on TypeScript 7.1 (the tsc guard, the ts-patch transformer, tsserver) and names the one that can. */
export function nativeOnlyMessage(host: NativeOnlyHost, version: string): string {
  const { name, use } = NATIVE_ONLY[host];
  return `NEO_TYPESCRIPT_UNSUPPORTED: typescript ${version} runs through the NeoSyringe ${name} only: ${use}`;
}
