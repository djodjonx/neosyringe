import type { TokenId } from '../analyzer/types';
import { FACTORY_NAME_SANITIZER } from '../analyzer/shared/constants';

/**
 * The names of the per-service members of a generated class: the creator, the two accessors, the reader of a multi token. A
 * statement that calls a member and the member itself take the name from one `MemberNames`, so they cannot drift apart.
 *
 * {@link READABLE_NAMES} carry the token id (the build with `debug: true`, the reference emitter, the exported builders).
 * {@link shortNames} write a short name for every member: see there.
 */
export interface MemberNames {
  /** The creator of a registration, or of one contribution of a multi token. */
  factory(tokenId: TokenId, index?: number): string;
  /** The accessor that reads without the resolve event, or that of one contribution. */
  direct(tokenId: TokenId, index?: number): string;
  /** The accessor that reads and fires the resolve event. */
  read(tokenId: TokenId): string;
  /** The reader of a multi token. */
  list(tokenId: TokenId): string;
}

function sanitized(tokenId: TokenId): string {
  return tokenId.replace(FACTORY_NAME_SANITIZER, '_');
}

/** Today's names: they hold the token id. */
export const READABLE_NAMES: MemberNames = {
  factory: (tokenId, index) => (index === undefined ? `create_${sanitized(tokenId)}` : `create_${sanitized(tokenId)}_${index}`),
  direct: (tokenId, index) => (index === undefined ? `_direct_${sanitized(tokenId)}` : `_direct_${sanitized(tokenId)}_${index}`),
  read: (tokenId) => `_get_${sanitized(tokenId)}`,
  list: (tokenId) => `_list_${sanitized(tokenId)}`,
};

/**
 * The marker of a short name. No fixed member of a generated class, of the shared life base or of a helper starts with it
 * (`_ic`, `_mock`, `_obs`, `_scope`, `_close`, ... all start with `_` or a letter), so a short name never equals one, in any
 * profile, mode or option.
 */
const SHORT_MARK = '$';

const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
/** The characters after the head of a name, base 62. */
const TAIL = `${DIGITS}${LETTERS}`;

/**
 * The first character after the marker says what the member is: each kind owns a set of heads, and the sets are disjoint.
 * The kind is in the name so the size script sorts a member without the token. The three kinds a graph has one member of
 * per service own 20 heads each, so a graph of 1240 services stays at three characters.
 */
const HEADS = {
  read: LETTERS.slice(0, 20),
  direct: LETTERS.slice(20, 40),
  factory: `${LETTERS.slice(40)}${DIGITS.slice(0, 8)}`,
  list: `${DIGITS.slice(8)}_$`,
} as const;
type Kind = keyof typeof HEADS;

function tailOf(value: number): string {
  let text = '';
  for (let rest = value; rest > 0; rest = Math.floor(rest / TAIL.length)) text = `${TAIL[rest % TAIL.length]}${text}`;
  return text;
}

/** The `count`th name of a kind: one head, and the base 62 digits of what the heads do not hold. Distinct counts, distinct names. */
function nameOf(kind: Kind, count: number): string {
  const heads = HEADS[kind];
  return `${SHORT_MARK}${heads[count % heads.length]}${tailOf(Math.floor(count / heads.length))}`;
}

/** True for a name `shortNames` wrote, or a static of the creator that it wrote ({@link staticNames}, {@link rawName}). */
export function isShortName(name: string): boolean {
  return name.startsWith(SHORT_MARK);
}

/** What a short name is a member of, `undefined` for any other name. A static of a declaration is `policy`, the body of an observed creator is `raw`. */
export function memberKindOf(name: string): Kind | 'policy' | 'raw' | undefined {
  if (!isShortName(name)) return undefined;
  const inner = name.slice(1);
  const suffix = inner.indexOf(SHORT_MARK, 1);
  if (suffix !== -1) return inner[suffix + 1] === 'w' ? 'raw' : 'policy';
  const head = inner[0] ?? '';
  for (const kind of Object.keys(HEADS) as Kind[]) if (HEADS[kind].includes(head)) return kind;
  return undefined;
}

/**
 * Short names, one per member, set by the order in which the emitters ask for them. The same graph asks in the same order,
 * so it gets the same names. A name is the marker, a head letter of its kind and the base 62 digits of the number of
 * members of that kind asked for before it: `$a`, `$b`, ..., `$ab`. Two members never share a name.
 */
export function shortNames(): MemberNames {
  const given = new Map<string, string>();
  const counts: Record<Kind, number> = { factory: 0, direct: 0, read: 0, list: 0 };
  const pick = (kind: Kind, tokenId: TokenId, index: number | undefined): string => {
    const key = `${kind}\u0000${tokenId}\u0000${index ?? ''}`;
    const known = given.get(key);
    if (known !== undefined) return known;
    const name = nameOf(kind, counts[kind]);
    counts[kind] += 1;
    given.set(key, name);
    return name;
  };
  return {
    factory: (tokenId, index) => pick('factory', tokenId, index),
    direct: (tokenId, index) => pick('direct', tokenId, index),
    read: (tokenId) => pick('read', tokenId, undefined),
    list: (tokenId) => pick('list', tokenId, undefined),
  };
}

/** The body of an observed creator, kept beside the creator that wraps it. `factoryId` is the name of that creator. */
export function rawName(factoryId: string): string {
  return isShortName(factoryId) ? `${factoryId}${SHORT_MARK}w` : `_neoRaw_${factoryId}`;
}

/**
 * The three statics of a declared factory, from the name of its creator: the field of its policy, the method that builds
 * it, and the read of its context. A short creator gives short statics: its name, the marker and one letter. The marker is
 * then inside the name, where the head of no short name has it.
 */
export function staticNames(factoryId: string): { field: string; get: string; read: string } {
  if (isShortName(factoryId)) {
    return { field: `${factoryId}${SHORT_MARK}p`, get: `${factoryId}${SHORT_MARK}g`, read: `${factoryId}${SHORT_MARK}r` };
  }
  return { field: `__neoPolicy_${factoryId}`, get: `__neoPolicy_${factoryId}Get`, read: `__neoRead_${factoryId}` };
}
