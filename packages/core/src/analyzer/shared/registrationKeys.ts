import type { ts } from './plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import type { LocatedError } from '../types';
import { child, children, parent as parentOf } from './syntaxReads';

/**
 * The keys an alias (`useExisting`) cannot carry, in the order the message lists them. An alias owns nothing: the
 * target keeps its provider, its lifecycle, its owner and its dependencies.
 */
export const ALIAS_FORBIDDEN = ['provider', 'useFactory', 'useValue', 'lifecycle', 'ownership', 'multi', 'dependencies'] as const;

/**
 * The ten keys of the `Injection` union (packages/neosyringe/src/types.ts), the one list of the registration keys the
 * build knows. A key outside it is refused at the key.
 */
export const REGISTRATION_KEYS: readonly string[] = ['token', 'useExisting', 'scoped', ...ALIAS_FORBIDDEN];

/** Edit distance of two names, insertions, deletions and substitutions counted once. */
function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let row = 1; row <= a.length; row++) {
    const current = [row];
    for (let column = 1; column <= b.length; column++) {
      const same = a[row - 1] === b[column - 1] ? 0 : 1;
      current[column] = Math.min((previous[column] ?? 0) + 1, (current[column - 1] ?? 0) + 1, (previous[column - 1] ?? 0) + same);
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/** The known key closest to `name` (letter case ignored), or `undefined` when none is close. */
export function closestRegistrationKey(name: string): string | undefined {
  return closestName(name, REGISTRATION_KEYS);
}

/** The one of `candidates` closest to `name` (letter case ignored), or `undefined` when none is close. */
export function closestName(name: string, candidates: readonly string[]): string | undefined {
  const wanted = name.toLowerCase();
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const known of candidates) {
    const gap = distance(wanted, known.toLowerCase());
    if (gap < bestDistance) {
      best = known;
      bestDistance = gap;
    }
  }
  return best !== undefined && bestDistance <= 2 && bestDistance < name.length ? best : undefined;
}

/** One `NEO_CONFIG_UNSUPPORTED` per identifier key of the registration `obj` that is not a registration key, at the key. */
export function unknownKeyErrors(
  syntax: Syntax,
  obj: ts.ObjectLiteralExpression,
  sourceFile: SourceFileRef,
): LocatedError[] {
  const errors: LocatedError[] = [];
  for (const prop of children(syntax, obj, 'properties')) {
    if (!syntax.is(prop, 'PropertyAssignment')) continue;
    const key = child<ts.Identifier>(syntax, prop, 'name');
    if (key === undefined || !syntax.is(key, 'Identifier')) continue;
    const name = syntax.literalTextOf(key) ?? '';
    if (REGISTRATION_KEYS.includes(name)) continue;
    const close = closestRegistrationKey(name);
    const suggestion = close === undefined ? '' : ` Did you mean '${close}'?`;
    errors.push({
      type: 'unsupported',
      code: 'NEO_CONFIG_UNSUPPORTED',
      message: `NEO_CONFIG_UNSUPPORTED: unknown registration key '${name}'.${suggestion} Known keys: ${REGISTRATION_KEYS.join(', ')}.`,
      node: key,
      sourceFile,
    });
  }
  return errors;
}

/** True when `node` is the name of a property of the registration `obj`: where `unknownKeyErrors` reports. */
export function isRegistrationKeyNode(syntax: Syntax, node: ts.Node, obj: ts.Node): boolean {
  const parent = parentOf(syntax, node);
  return syntax.is(node, 'Identifier')
    && parent !== undefined
    && syntax.is(parent, 'PropertyAssignment')
    && child(syntax, parent, 'name') === node
    && parentOf(syntax, parent) === obj;
}
