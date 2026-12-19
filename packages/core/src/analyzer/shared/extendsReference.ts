import type * as ts from 'typescript';
import { TSContext } from '../../TSContext';
import type { Syntax } from '../../compiler';
import { child } from './syntaxReads';

/**
 * Name of a partial listed in `extends`.
 * An identifier keeps its text. A property access (`P.part`, `N.nested.part`)
 * uses the variable that declares the partial, the same symbol walk as
 * `ConfigParser.parsePartialConfig`. Any other declaration is not a ref.
 */
export function extendsReferenceName(syntax: Syntax, checker: ts.TypeChecker, element: ts.Expression): string | undefined {
  if (syntax.is(element, 'Identifier')) return syntax.literalTextOf(element);
  if (!syntax.is(element, 'PropertyAccessExpression')) return undefined;
  const located = child<ts.Node>(syntax, element, 'name');
  if (located === undefined) return undefined;
  const symbol = checker.getSymbolAtLocation(located);
  if (!symbol) return undefined;
  const resolved = resolveAlias(checker, symbol);
  const declaration = resolved.valueDeclaration ?? resolved.declarations?.[0];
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

function resolveAlias(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
  let current = symbol;
  let depth = 0;
  while (current.flags & TSContext.ts.SymbolFlags.Alias) {
    if (depth++ > 20) break;
    current = checker.getAliasedSymbol(current);
  }
  return current;
}
