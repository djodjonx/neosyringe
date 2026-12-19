import type { ts } from '../shared/plainFacts';
import type { Syntax } from '../../compiler';
import { child, children, isKind } from '../shared/syntaxReads';

/**
 * Finds a named property assignment inside an object literal expression.
 * Returns `undefined` if the property is not found or is not an assignment.
 */
export function findProperty(
  syntax: Syntax,
  obj: ts.ObjectLiteralExpression,
  name: string
): ts.PropertyAssignment | undefined {
  for (const prop of children<ts.ObjectLiteralElementLike>(syntax, obj, 'properties')) {
    if (!isKind<ts.PropertyAssignment>(syntax, prop, 'PropertyAssignment')) continue;
    const propName = child(syntax, prop, 'name');
    if (propName !== undefined && syntax.is(propName, 'Identifier') && syntax.literalTextOf(propName) === name) {
      return prop;
    }
  }
  return undefined;
}

/**
 * Returns `true` if the object literal contains a named property assignment.
 */
export function hasProperty(syntax: Syntax, obj: ts.ObjectLiteralExpression, name: string): boolean {
  return findProperty(syntax, obj, name) !== undefined;
}

/**
 * Finds the `token` property assignment inside an injection object literal.
 * Returns the `PropertyAssignment` (not just the value) so the node is always
 * in the current source file — never a node from an imported declaration.
 */
export function findTokenAssignment(syntax: Syntax, node: ts.Node): ts.PropertyAssignment | undefined {
  if (!isKind<ts.ObjectLiteralExpression>(syntax, node, 'ObjectLiteralExpression')) return undefined;
  return findProperty(syntax, node, 'token');
}
