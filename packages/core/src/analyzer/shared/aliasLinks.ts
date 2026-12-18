import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import type { TokenResolverService } from './TokenResolverService';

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
 * a class. `undefined` when the checker cannot tell (no type argument, an abstract or generic shape without a
 * construct signature): the pair is then not checked.
 */
export function valueTypeOfToken(
  checker: ts.TypeChecker,
  tokens: TokenResolverService,
  expression: ts.Expression,
): ts.Type | undefined {
  const resolved = tokens.resolveToInitializer(expression) ?? expression;
  if (tokens.isUseInterfaceCall(resolved) || tokens.isUsePropertyCall(resolved)) {
    const argument = resolved.typeArguments?.[0];
    return argument === undefined ? undefined : checker.getTypeFromTypeNode(argument);
  }
  const constructor = checker.getTypeAtLocation(expression);
  const signature = constructor.getConstructSignatures()[0];
  return signature?.getReturnType();
}

/** The two type names of an alias whose target does not have the value of its token, or `undefined` when it does. */
export function aliasTypeMismatch(
  checker: ts.TypeChecker,
  tokens: TokenResolverService,
  token: ts.Expression,
  target: ts.Expression,
): { expected: string; actual: string } | undefined {
  const expected = valueTypeOfToken(checker, tokens, token);
  const actual = valueTypeOfToken(checker, tokens, target);
  if (expected === undefined || actual === undefined) return undefined;
  if (checker.isTypeAssignableTo(actual, expected)) return undefined;
  return { expected: checker.typeToString(expected), actual: checker.typeToString(actual) };
}

/** The `useExisting` initializer of an injection object literal. */
export function aliasTargetNode(obj: ts.ObjectLiteralExpression): ts.Expression | undefined {
  for (const prop of obj.properties) {
    if (!TSContext.ts.isPropertyAssignment(prop) || !TSContext.ts.isIdentifier(prop.name)) continue;
    if (prop.name.text === 'useExisting') return prop.initializer;
  }
  return undefined;
}

/** The text of a type-mismatch of an alias: the same as a provider that does not fit its interface token. */
export function aliasMismatchMessage(mismatch: { expected: string; actual: string }): string {
  return `Type mismatch: Provider '${mismatch.actual}' is not assignable to token type '${mismatch.expected}'.`;
}
