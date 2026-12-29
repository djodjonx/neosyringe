import type { NodeRef, Semantics, Syntax } from '../../compiler';
import { declarationNodes } from './plainFacts';
import { child, children } from './syntaxReads';
import type { TokenResolverService } from './TokenResolverService';

/** The text of a type on one line. */
const written = (syntax: Syntax, node: NodeRef): string => syntax.textOf(node).replace(/\s+/g, ' ');

/** The first reference of a written type that has type arguments. A union is read member by member. */
function genericReference(syntax: Syntax, type: NodeRef | undefined): { name: NodeRef; given: readonly NodeRef[] } | undefined {
  if (type === undefined) return undefined;
  const name = child(syntax, type, syntax.is(type, 'ImportType') ? 'qualifier' : 'typeName');
  // A type with no name has members only when it is a union.
  if (name === undefined) {
    return children(syntax, type, 'types').map((member) => genericReference(syntax, member)).find((reference) => reference !== undefined);
  }
  const given = children(syntax, type, 'typeArguments');
  return given.length === 0 ? undefined : { name, given };
}

/**
 * `Repo<O>` of a type written with type arguments, `undefined` for any other: what a message calls an interface token,
 * whose id says `Repo` for every argument. `T | undefined` of an optional parameter is read as `T`.
 */
export function typeLabelOf(syntax: Syntax, type: NodeRef | undefined): string | undefined {
  const reference = genericReference(syntax, type);
  if (reference === undefined) return undefined;
  const given = reference.given.map((argument) => written(syntax, argument));
  return `${written(syntax, reference.name).split('.').at(-1)}<${given.join(', ')}>`;
}

/** A union other than `T | undefined` has an id of its own: the label of one member is the name of another token. */
function isUnion(semantics: Semantics, type: NodeRef): boolean {
  const read = semantics.typeFromTypeNode(type);
  return semantics.typeIs(read, 'union') && semantics.partsOf(read).filter((part) => !semantics.typeIs(part, 'undefined')).length > 1;
}

/**
 * What the reading of a dependency records: the label of {@link typeLabelOf}, none for a union and none through a `type`
 * alias, whose arguments need not be those of the token (`Id<Order>` is `Order`).
 */
export function readingLabelOf(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  type: NodeRef | undefined,
): string | undefined {
  const reference = genericReference(syntax, type);
  if (type === undefined || reference === undefined || isUnion(semantics, type)) return undefined;
  const symbol = semantics.symbolAt(child(syntax, reference.name, 'right') ?? reference.name);
  const alias = symbol !== undefined
    && declarationNodes(semantics, tokens.resolveSymbol(symbol)).some((declaration) => syntax.is(declaration, 'TypeAliasDeclaration'));
  return alias ? undefined : typeLabelOf(syntax, type);
}

type TokenExpression = Parameters<TokenResolverService['resolveToInitializer']>[0];

/** The `T` of `useInterface<T>()`, when the expression is that call or a variable that holds it. */
function interfaceTypeOf(syntax: Syntax, tokens: TokenResolverService, token: TokenExpression): NodeRef | undefined {
  const resolved = tokens.resolveToInitializer(token) ?? token;
  return tokens.isUseInterfaceCall(resolved) ? children(syntax, resolved, 'typeArguments')[0] : undefined;
}

/** The label of a token expression, when it is `useInterface<T>()` or a variable that holds it. */
export function typeLabelOfToken(syntax: Syntax, tokens: TokenResolverService, token: TokenExpression): string | undefined {
  return typeLabelOf(syntax, interfaceTypeOf(syntax, tokens, token));
}

/** {@link readingLabelOf} of a token expression. */
export function readingLabelOfToken(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  token: TokenExpression,
): string | undefined {
  return readingLabelOf(syntax, semantics, tokens, interfaceTypeOf(syntax, tokens, token));
}

/** The `typeLabel` of a registration, for the definition that holds it. */
export function typeLabelField(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  { isInterfaceToken, resolvedTokenNode }: { isInterfaceToken?: boolean; resolvedTokenNode: TokenExpression },
): { typeLabel?: string; unionTypeLabel?: true } {
  const type = isInterfaceToken ? interfaceTypeOf(syntax, tokens, resolvedTokenNode) : undefined;
  const typeLabel = typeLabelOf(syntax, type);
  if (type === undefined || typeLabel === undefined) return {};
  return isUnion(semantics, type) ? { typeLabel, unionTypeLabel: true } : { typeLabel };
}
