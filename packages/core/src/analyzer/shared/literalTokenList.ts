import type { ts } from './plainFacts';
import type { Syntax } from '../../compiler';
import { child, children } from './syntaxReads';

/**
 * The tokens of a `resolveMany` call, when the call states them.
 * `literal`: every element is written in the call (an array literal, with spreads of array literals), in call order.
 * `dynamic`: some part is not (a variable, a call, a spread of a variable, a hole), and `node` is that part.
 */
export type LiteralTokenList =
  | { readonly kind: 'literal'; readonly elements: readonly ts.Expression[] }
  | { readonly kind: 'dynamic'; readonly node: ts.Expression };

function unwrap(syntax: Syntax, expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    syntax.is(current, 'AsExpression')
    || syntax.is(current, 'SatisfiesExpression')
    || syntax.is(current, 'ParenthesizedExpression')
    || syntax.is(current, 'TypeAssertionExpression')
    || syntax.is(current, 'NonNullExpression')
  ) {
    const inner = child<ts.Expression>(syntax, current, 'expression');
    if (inner === undefined) break;
    current = inner;
  }
  return current;
}

/**
 * Does not follow variables: a `const` array can still be mutated before the call, so its text says nothing about
 * what the call resolves.
 */
export function literalTokenList(syntax: Syntax, expression: ts.Expression): LiteralTokenList {
  const array = unwrap(syntax, expression);
  if (!syntax.is(array, 'ArrayLiteralExpression')) return { kind: 'dynamic', node: array };
  const pending: ts.Expression[] = [...children<ts.Expression>(syntax, array, 'elements')].reverse();
  const elements: ts.Expression[] = [];
  for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
    if (syntax.is(current, 'OmittedExpression')) return { kind: 'dynamic', node: current };
    if (!syntax.is(current, 'SpreadElement')) {
      elements.push(current);
      continue;
    }
    const spread = child<ts.Expression>(syntax, current, 'expression');
    if (spread === undefined) continue;
    const value = unwrap(syntax, spread);
    if (!syntax.is(value, 'ArrayLiteralExpression')) return { kind: 'dynamic', node: value };
    const innerElements = children<ts.Expression>(syntax, value, 'elements');
    for (let index = innerElements.length - 1; index >= 0; index -= 1) {
      const inner = innerElements[index];
      if (inner !== undefined) pending.push(inner);
    }
  }
  return { kind: 'literal', elements };
}
