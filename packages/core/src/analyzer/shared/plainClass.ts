import type { Semantics, SymbolRef, Syntax, TypeRef } from '../../compiler';
import { declarationNodes, type ts } from './plainFacts';
import { child, children } from './syntaxReads';
import { isKind } from './nodeKinds';

/**
 * A class that one declaration of a TypeScript file says whole, with no `extends`: no merge, no base class and no JavaScript
 * rule adds to it. Its construct signatures return it, and it has the members it writes, so neither is asked of the compiler.
 */
export interface PlainClass {
  readonly symbol: SymbolRef;
  readonly declaration: ts.ClassDeclaration;
}

/** The plain class `type` is the static side or an instance of, or `undefined` for every other type. */
export function plainClassOf(syntax: Syntax, semantics: Semantics, type: TypeRef): PlainClass | undefined {
  const symbol = semantics.symbolOfType(type);
  if (!symbol || !semantics.symbolIs(symbol, 'class')) return undefined;
  const declarations = declarationNodes(semantics, symbol);
  const declaration = declarations[0];
  if (declarations.length !== 1 || !declaration || !isKind(syntax, declaration, 'ClassDeclaration')) return undefined;
  if (!/\.(?:tsx?|[cm]ts)$/.test(syntax.fileNameOf(syntax.sourceFileOf(declaration)))) return undefined;
  const extending = children(syntax, declaration, 'heritageClauses').some((clause) => syntax.tokenOf(clause) === 'ExtendsKeyword');
  return extending ? undefined : { symbol, declaration };
}

/** True when a member of the class, static, instance or parameter property, may be `name`: written so, or computed. */
export function mayDeclare(syntax: Syntax, declaration: ts.ClassDeclaration, name: string): boolean {
  const named = (member: ts.Node): boolean => {
    const key = child(syntax, member, 'name');
    return key !== undefined && (syntax.is(key, 'ComputedPropertyName') || syntax.literalTextOf(key) === name);
  };
  return children<ts.ClassElement>(syntax, declaration, 'members').some((member) =>
    syntax.is(member, 'Constructor') ? children<ts.ParameterDeclaration>(syntax, member, 'parameters').some(named) : named(member));
}
