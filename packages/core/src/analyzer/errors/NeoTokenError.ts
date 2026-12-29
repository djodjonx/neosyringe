import type * as ts from 'typescript';

/**
 * Identity error raised while a token descriptor is built or claimed.
 * `code` is the stable machine contract. The message names the reason.
 */
export type NeoTokenErrorCode =
  | 'NEO_TOKEN_COLLISION'
  | 'NEO_TOKEN_UNSUPPORTED'
  | 'NEO_TOKEN_BOUNDARY_UNSUPPORTED';

/**
 * The reason of an interface token the build cannot follow to its `useInterface<T>()` call: read by destructuring,
 * from a static class member, or a member a later spread may overwrite. The class-value fallback would give it the id of the token type, one
 * id for every interface, so it is refused. The one reason that carries the token expression it was read from.
 */
export const INTERFACE_TOKEN_UNFOLLOWED = 'interface-token-unfollowed';

/** The reason of a type that is no token because no declaration names it: a mapped, inferred or function type, an intersection. */
export const UNNAMED_TYPE = 'unnamed-type';

/** True for a refusal an interface declared over the type removes. The message holds no more than the code and the form. */
export function isUnnamedType(error: NeoTokenError): boolean {
  return /^NEO_TOKEN_UNSUPPORTED: (?:anonymous-object|intersection)$/.test(error.message);
}

export class NeoTokenError extends Error {
  readonly code: NeoTokenErrorCode;
  /** Set on a refusal that sits at a token expression, not at the registration around it. */
  readonly reason?: string;
  /** The token expression the error is about. Only set together with {@link reason}. */
  readonly node?: ts.Node;
  /** The expression a registration was reading when the refusal was raised, when {@link readingAt} ran the read. */
  causedAt?: ts.Expression;
  /** Set on a boundary refusal whose fix is not the tokens manifest. Not {@link reason}: the error stays at the registration. */
  boundaryReason?: 'workspace-link' | 'contract-version';

  constructor(code: NeoTokenErrorCode, message: string, at?: { reason: string; node?: ts.Node }) {
    super(message);
    this.name = 'NeoTokenError';
    this.code = code;
    if (at) {
      this.reason = at.reason;
      this.node = at.node;
    }
  }
}

/** Runs `read`, the id of the `T` of `useInterface<T>()`. The refusal of an unnamed type names what is `written`: the caller knows no more of it. */
export function readingArgument<T>(written: () => string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (!(error instanceof NeoTokenError) || !isUnnamedType(error)) throw error;
    throw new NeoTokenError(
      error.code,
      `${error.message} '${written()}': it is or holds a type that no interface or class declares, so the token has no name`,
      { reason: UNNAMED_TYPE },
    );
  }
}

/** Runs `read`, and records on its refusal the expression it read. */
export function readingAt<T>(at: ts.Expression, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof NeoTokenError) error.causedAt = at;
    throw error;
  }
}
