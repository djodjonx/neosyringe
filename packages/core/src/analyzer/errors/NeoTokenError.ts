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

export class NeoTokenError extends Error {
  readonly code: NeoTokenErrorCode;
  /** Set on a refusal that sits at a token expression, not at the registration around it. */
  readonly reason?: string;
  /** The token expression the error is about. Only set together with {@link reason}. */
  readonly node?: ts.Node;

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
