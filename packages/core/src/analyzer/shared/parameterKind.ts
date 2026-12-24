import type { Semantics, Syntax, SymbolRef, TypeRef } from '../../compiler';
import { declarationNodes } from './plainFacts';
import { child } from './syntaxReads';

/** What the type of a parameter nothing provides is, when the fix of its code does not fit it. */
export type ParameterKind = 'primitive' | 'array' | 'object-literal';

/** The types no registration of their own can provide: only a property token reaches them. */
const PRIMITIVE_FACTS = [
  'union', 'tuple', 'string', 'number', 'boolean', 'bigint', 'esSymbol', 'nonPrimitive', 'null', 'undefined', 'void', 'never',
  'stringLiteral', 'numberLiteral', 'bigintLiteral', 'booleanLiteral',
] as const;

function isPrimitiveLike(semantics: Semantics, type: TypeRef): boolean {
  if (PRIMITIVE_FACTS.some((fact) => semantics.typeIs(type, fact))) return true;
  const symbol = semantics.symbolOfType(type);
  return symbol !== undefined && (semantics.symbolIs(symbol, 'enum') || semantics.symbolIs(symbol, 'enumMember'));
}

/** A type literal written in place: not a named alias, and not a function type. */
function isTypeLiteral(semantics: Semantics, type: TypeRef): boolean {
  const symbol = semantics.symbolOfType(type);
  return symbol !== undefined
    && semantics.nameOf(symbol) === '__type'
    && semantics.aliasOf(type) === undefined
    && semantics.signaturesOf(type, 'call').length === 0
    && semantics.signaturesOf(type, 'construct').length === 0;
}

/**
 * The kind of a parameter type, `undefined` for a class, an interface or a named type. `refused`: the type has no token,
 * so an array of it cannot be read with `{ all: ... }`. Read only for an error: a healthy project asks nothing more.
 */
export function parameterKindOf(semantics: Semantics, type: TypeRef, refused: boolean): ParameterKind | undefined {
  if (semantics.typeIs(type, 'array')) {
    const element = semantics.typeArgumentsOf(type)[0];
    if (element && isTypeLiteral(semantics, element)) return 'object-literal';
    if (refused || !element || isPrimitiveLike(semantics, element) || semantics.typeIs(element, 'array')) return 'primitive';
    return 'array';
  }
  if (isPrimitiveLike(semantics, type)) return 'primitive';
  return isTypeLiteral(semantics, type) ? 'object-literal' : undefined;
}

/** The name a person knows a symbol by: the declared name of a default export, `undefined` when it has none. */
export function declaredNameOf(syntax: Syntax, semantics: Semantics, symbol: SymbolRef): string | undefined {
  const name = semantics.nameOf(symbol);
  if (name !== 'default') return name;
  for (const declaration of declarationNodes(semantics, symbol)) {
    const written = child(syntax, declaration, 'name');
    const text = written === undefined ? undefined : syntax.literalTextOf(written);
    if (text !== undefined) return text;
  }
  return undefined;
}
