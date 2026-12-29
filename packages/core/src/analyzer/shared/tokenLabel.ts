import type { NodeRef, Syntax } from '../../compiler';
import { child, children } from './syntaxReads';
import type { TokenResolverService } from './TokenResolverService';

/** The text of a type on one line. */
const written = (syntax: Syntax, node: NodeRef): string => syntax.textOf(node).replace(/\s+/g, ' ');

/**
 * `Repo<O>` of a type written with type arguments, `undefined` for any other: what a message calls an interface token,
 * whose id says `Repo` for every argument. `T | undefined` of an optional parameter is read as `T`.
 */
export function typeLabelOf(syntax: Syntax, type: NodeRef | undefined): string | undefined {
  if (type === undefined) return undefined;
  const name = child(syntax, type, syntax.is(type, 'ImportType') ? 'qualifier' : 'typeName');
  // A type with no name has members only when it is a union.
  if (name === undefined) {
    return children(syntax, type, 'types').map((member) => typeLabelOf(syntax, member)).find((label) => label !== undefined);
  }
  const given = children(syntax, type, 'typeArguments').map((argument) => written(syntax, argument));
  return given.length === 0 ? undefined : `${written(syntax, name).split('.').at(-1)}<${given.join(', ')}>`;
}

/** The label of a token expression, when it is `useInterface<T>()` or a variable that holds it. */
export function typeLabelOfToken(
  syntax: Syntax,
  tokens: TokenResolverService,
  token: Parameters<TokenResolverService['resolveToInitializer']>[0],
): string | undefined {
  const resolved = tokens.resolveToInitializer(token) ?? token;
  return tokens.isUseInterfaceCall(resolved) ? typeLabelOf(syntax, children(syntax, resolved, 'typeArguments')[0]) : undefined;
}

/** The `typeLabel` of a registration, for the definition that holds it. */
export function typeLabelField(
  syntax: Syntax,
  tokens: TokenResolverService,
  { isInterfaceToken, resolvedTokenNode }: { isInterfaceToken?: boolean; resolvedTokenNode: Parameters<TokenResolverService['resolveToInitializer']>[0] },
): { typeLabel?: string } {
  const typeLabel = isInterfaceToken ? typeLabelOfToken(syntax, tokens, resolvedTokenNode) : undefined;
  return typeLabel === undefined ? {} : { typeLabel };
}
