import type { ts } from '../shared/plainFacts';
import type { Syntax } from '../../compiler';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';
import { child, isKind } from '../shared/syntaxReads';
import type { Semantics } from '../../compiler';

/**
 * Utility functions for identifying specific call expressions in the AST.
 *
 * These utilities help identify NeoSyringe-specific function calls like
 * defineBuilderConfig, definePartialConfig, and declareContainerTokens.
 *
 * @example
 * ```typescript
 * if (CallExpressionUtils.isDefineBuilderConfig(syntax, node)) {
 *   // Handle defineBuilderConfig call
 * }
 * ```
 */
export class CallExpressionUtils {
  /**
   * Checks if a call expression is `defineBuilderConfig(...)`.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @returns True if the call is defineBuilderConfig
   *
   * @example
   * ```typescript
   * const node = ...; // defineBuilderConfig({ ... })
   * CallExpressionUtils.isDefineBuilderConfig(syntax, node); // true
   * ```
   */
  static isDefineBuilderConfig(syntax: Syntax, node: ts.CallExpression, semantics?: Semantics): boolean {
    if (semantics && typeof semantics.symbolAt === 'function') {
      return resolveNeoMarkerOf(syntax, semantics, node) === 'defineBuilderConfig';
    }
    const expression = child<ts.Expression>(syntax, node, 'expression');
    return isKind<ts.Identifier>(syntax, expression, 'Identifier') && syntax.literalTextOf(expression) === 'defineBuilderConfig';
  }

  /**
   * Checks if a call expression is `definePartialConfig(...)`.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @returns True if the call is definePartialConfig
   *
   * @example
   * ```typescript
   * const node = ...; // definePartialConfig({ ... })
   * CallExpressionUtils.isDefinePartialConfig(syntax, node); // true
   * ```
   */
  static isDefinePartialConfig(syntax: Syntax, node: ts.CallExpression, semantics?: Semantics): boolean {
    if (semantics && typeof semantics.symbolAt === 'function') {
      return resolveNeoMarkerOf(syntax, semantics, node) === 'definePartialConfig';
    }
    const expression = child<ts.Expression>(syntax, node, 'expression');
    return isKind<ts.Identifier>(syntax, expression, 'Identifier') && syntax.literalTextOf(expression) === 'definePartialConfig';
  }

  /**
   * Checks if a call expression is `declareContainerTokens<T>()`.
   *
   * Used to declare tokens provided by legacy containers.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @returns True if the call is declareContainerTokens
   *
   * @example
   * ```typescript
   * const node = ...; // declareContainerTokens<{ ILogger: ILogger }>()
   * CallExpressionUtils.isDeclareContainerTokens(syntax, node); // true
   * ```
   */
  static isDeclareContainerTokens(syntax: Syntax, node: ts.CallExpression, semantics?: Semantics): boolean {
    if (semantics && typeof semantics.symbolAt === 'function') {
      return resolveNeoMarkerOf(syntax, semantics, node) === 'declareContainerTokens';
    }
    const expression = child<ts.Expression>(syntax, node, 'expression');
    return isKind<ts.Identifier>(syntax, expression, 'Identifier') &&
           syntax.literalTextOf(expression) === 'declareContainerTokens';
  }

  /**
   * Checks if a call expression is any NeoSyringe config call.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @returns True if the call is a NeoSyringe config function
   */
  static isConfigCall(syntax: Syntax, node: ts.CallExpression, semantics?: Semantics): boolean {
    return this.isDefineBuilderConfig(syntax, node, semantics) ||
           this.isDefinePartialConfig(syntax, node, semantics) ||
           this.isDeclareContainerTokens(syntax, node, semantics);
  }
}
