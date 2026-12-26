import type { ts } from './plainFacts';
import type { Semantics, Syntax, TypeRef } from '../../compiler';
import type { TokenResolverService } from './TokenResolverService';
import { children } from './syntaxReads';

/**
 * How a token is written where it is registered or used: by its class, or by `useInterface<T>()`. For a class with type parameters
 * both are one token id, and a built container still tells them apart: the class by its constructor, the interface token by its
 * key. A resolve, or a factory dependency, written the way no registration is, throws at run time.
 */
export type TokenSpelling = 'class' | 'interface';

export interface SpellingReads {
  syntax: Syntax;
  semantics: Semantics;
  tokens: TokenResolverService;
}

function isGenericClass(semantics: Semantics, type: TypeRef): boolean {
  const symbol = semantics.symbolOfType(type);
  return symbol !== undefined && semantics.symbolIs(symbol, 'class') && semantics.typeArgumentsOf(type).length > 0;
}

/** The spelling of an expression that names a class with type parameters. `undefined` for any other token. */
export function genericSpellingOf({ syntax, semantics, tokens }: SpellingReads, expression: ts.Expression): TokenSpelling | undefined {
  const value = tokens.resolveToInitializer(expression) ?? expression;
  if (tokens.isUseInterfaceCall(value)) {
    const [written] = children<ts.TypeNode>(syntax, value, 'typeArguments');
    return written !== undefined && isGenericClass(semantics, semantics.typeFromTypeNode(written)) ? 'interface' : undefined;
  }
  const [construct] = semantics.signaturesOf(semantics.typeAt(expression), 'construct');
  return construct !== undefined && isGenericClass(semantics, semantics.returnTypeOf(construct)) ? 'class' : undefined;
}

/** What the message of a token written the way no registration is says. */
export function otherSpellingMessage(name: string, written: TokenSpelling): string {
  const [registered, used] = written === 'interface'
    ? [`the class ${name}`, `useInterface<${name}>() is written here`]
    : [`useInterface<${name}>()`, `the class ${name} is written here`];
  return `NEO_MISSING_PROVIDER: '${name}' is registered by ${registered}, and ${used}`;
}
