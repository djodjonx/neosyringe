import type { ts } from '../shared/plainFacts';
import type { Syntax, SourceFileRef } from '../../compiler';
import { child } from '../shared/syntaxReads';

/** The `expression` of a node that always has one (a call, a parenthesised or cast expression, a computed name). */
export function expressionOf(syntax: Syntax, node: ts.Node): ts.Expression {
  return child<ts.Expression>(syntax, node, 'expression') as ts.Expression;
}

/** The source file a node sits in. */
export function sourceFileOf(syntax: Syntax, node: ts.Node): SourceFileRef {
  return syntax.sourceFileOf(node);
}

/** `key: value` with an identifier key: its name and its initializer. `undefined` for any other property shape. */
export function plainAssignment(syntax: Syntax, prop: ts.ObjectLiteralElementLike): { name: string; initializer: ts.Expression } | undefined {
  if (!syntax.is(prop, 'PropertyAssignment')) return undefined;
  const key = child(syntax, prop, 'name');
  const initializer = child<ts.Expression>(syntax, prop, 'initializer');
  if (key === undefined || !syntax.is(key, 'Identifier') || initializer === undefined) return undefined;
  return { name: syntax.literalTextOf(key) ?? '', initializer };
}

export function isFunctionLiteral(syntax: Syntax, node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
  return syntax.is(node, 'ArrowFunction') || syntax.is(node, 'FunctionExpression');
}

/** `ts.forEachChild` through the port; the visit result is ignored by both. */
export function eachChild(syntax: Syntax, node: ts.Node, visit: (node: ts.Node) => void): void {
  syntax.forEachChild(node, (next) => visit(next as ts.Node));
}
