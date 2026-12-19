import type { ts } from './plainFacts';
import type { Syntax } from '../../compiler';
import { child, children } from './syntaxReads';
import type { TokenResolverService } from './TokenResolverService';
import type { Semantics, TypeRef } from '../../compiler';

export {
  aliasPlanOf,
  linkAliases,
  orderingDependencies,
  type AliasLinks,
  type AliasPlan,
  type Key,
} from '../../model/aliasPlan';

// ---------------------------------------------------------------------------------------------------------------
// The value a token carries
// ---------------------------------------------------------------------------------------------------------------

/**
 * The type a token expression stands for: the `T` of `useInterface<T>()` or `useProperty<T>(...)`, the instance type of
 * a class. `undefined` when the semantics cannot tell (no type argument, an abstract or generic shape without a
 * construct signature): the pair is then not checked.
 */
export function valueTypeOfToken(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  expression: ts.Expression,
): TypeRef | undefined {
  const resolved = tokens.resolveToInitializer(expression) ?? expression;
  if (tokens.isUseInterfaceCall(resolved) || tokens.isUsePropertyCall(resolved)) {
    const argument = children<ts.TypeNode>(syntax, resolved, 'typeArguments')[0];
    return argument === undefined ? undefined : semantics.typeFromTypeNode(argument);
  }
  const constructor = semantics.typeAt(expression);
  const signature = semantics.signaturesOf(constructor, 'construct')[0];
  return signature === undefined ? undefined : semantics.returnTypeOf(signature);
}

/** The two type names of an alias whose target does not have the value of its token, or `undefined` when it does. */
export function aliasTypeMismatch(
  syntax: Syntax,
  semantics: Semantics,
  tokens: TokenResolverService,
  token: ts.Expression,
  target: ts.Expression,
): { expected: string; actual: string } | undefined {
  const expected = valueTypeOfToken(syntax, semantics, tokens, token);
  const actual = valueTypeOfToken(syntax, semantics, tokens, target);
  if (expected === undefined || actual === undefined) return undefined;
  if (semantics.isAssignable(actual, expected)) return undefined;
  return { expected: semantics.typeText(expected), actual: semantics.typeText(actual) };
}

/** The `useExisting` initializer of an injection object literal. */
export function aliasTargetNode(syntax: Syntax, obj: ts.ObjectLiteralExpression): ts.Expression | undefined {
  for (const prop of children(syntax, obj, 'properties')) {
    if (!syntax.is(prop, 'PropertyAssignment')) continue;
    const name = child(syntax, prop, 'name');
    if (name === undefined || !syntax.is(name, 'Identifier')) continue;
    if (syntax.literalTextOf(name) === 'useExisting') return child<ts.Expression>(syntax, prop, 'initializer');
  }
  return undefined;
}

/** The text of a type-mismatch of an alias: the same as a provider that does not fit its interface token. */
export function aliasMismatchMessage(mismatch: { expected: string; actual: string }): string {
  return `Type mismatch: Provider '${mismatch.actual}' is not assignable to token type '${mismatch.expected}'.`;
}
