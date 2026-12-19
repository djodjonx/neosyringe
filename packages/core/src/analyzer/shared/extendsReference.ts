import type { ts } from './plainFacts';
import { declarationNodes, valueDeclarationNode } from './plainFacts';
import type { Syntax } from '../../compiler';
import { child } from './syntaxReads';
import type { Semantics, SymbolRef } from '../../compiler';

/**
 * Name of a partial listed in `extends`.
 * An identifier keeps its text. A property access (`P.part`, `N.nested.part`)
 * uses the variable that declares the partial, the same symbol walk as
 * `ConfigParser.parsePartialConfig`. Any other declaration is not a ref.
 */
export function extendsReferenceName(syntax: Syntax, semantics: Semantics, element: ts.Expression): string | undefined {
  if (syntax.is(element, 'Identifier')) return syntax.literalTextOf(element);
  if (!syntax.is(element, 'PropertyAccessExpression')) return undefined;
  const located = child<ts.Node>(syntax, element, 'name');
  if (located === undefined) return undefined;
  const symbol = semantics.symbolAt(located);
  if (!symbol) return undefined;
  const resolved = resolveAlias(semantics, symbol);
  const declaration = valueDeclarationNode(semantics, resolved) ?? declarationNodes(semantics, resolved)[0];
  if (declaration && syntax.is(declaration, 'VariableDeclaration')) {
    const name = child(syntax, declaration, 'name');
    if (name !== undefined && syntax.is(name, 'Identifier')) return syntax.literalTextOf(name);
  }
  return undefined;
}

/** Text of an `extends` element, as the consumer wrote it (`P.part`, `p`, `part`). */
export function extendsCaptureText(syntax: Syntax, element: ts.Expression): string | undefined {
  if (syntax.is(element, 'Identifier') || syntax.is(element, 'PropertyAccessExpression')) {
    return syntax.textOf(element);
  }
  return undefined;
}

function resolveAlias(semantics: Semantics, symbol: SymbolRef): SymbolRef {
  let current = symbol;
  let depth = 0;
  while (semantics.symbolIs(current, 'alias')) {
    if (depth++ > 20) break;
    current = semantics.aliasedSymbol(current);
  }
  return current;
}
