import type { ts } from '../shared/plainFacts';
import type { Semantics, Syntax } from '../../compiler';
import { resolveNeoMarkerOf } from '../shared/markerProvenance';

/**
 * Utility functions for identifying specific call expressions in the AST.
 *
 * These utilities help identify NeoSyringe-specific function calls like
 * defineBuilderConfig, definePartialConfig, and declareContainerTokens.
 *
 * @example
 * ```typescript
 * if (CallExpressionUtils.isDefineBuilderConfig(syntax, node, semantics)) {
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
   * @param semantics - The reads of the checker: the call is matched by where its callee comes from, never by its name
   * @returns True if the call is defineBuilderConfig
   *
   * @example
   * ```typescript
   * const node = ...; // defineBuilderConfig({ ... })
   * CallExpressionUtils.isDefineBuilderConfig(syntax, node, semantics); // true
   * ```
   */
  static isDefineBuilderConfig(syntax: Syntax, node: ts.CallExpression, semantics: Semantics): boolean {
    return resolveNeoMarkerOf(syntax, semantics, node) === 'defineBuilderConfig';
  }

  /**
   * Checks if a call expression is `definePartialConfig(...)`.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @param semantics - The reads of the checker: the call is matched by where its callee comes from, never by its name
   * @returns True if the call is definePartialConfig
   *
   * @example
   * ```typescript
   * const node = ...; // definePartialConfig({ ... })
   * CallExpressionUtils.isDefinePartialConfig(syntax, node, semantics); // true
   * ```
   */
  static isDefinePartialConfig(syntax: Syntax, node: ts.CallExpression, semantics: Semantics): boolean {
    return resolveNeoMarkerOf(syntax, semantics, node) === 'definePartialConfig';
  }

  /**
   * Checks if a call expression is `declareContainerTokens<T>()`.
   *
   * Used to declare tokens provided by legacy containers.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @param semantics - The reads of the checker: the call is matched by where its callee comes from, never by its name
   * @returns True if the call is declareContainerTokens
   *
   * @example
   * ```typescript
   * const node = ...; // declareContainerTokens<{ ILogger: ILogger }>()
   * CallExpressionUtils.isDeclareContainerTokens(syntax, node, semantics); // true
   * ```
   */
  static isDeclareContainerTokens(syntax: Syntax, node: ts.CallExpression, semantics: Semantics): boolean {
    return resolveNeoMarkerOf(syntax, semantics, node) === 'declareContainerTokens';
  }

  /**
   * Checks if a call expression is any NeoSyringe config call.
   *
   * @param syntax - The reads on the syntax tree
   * @param node - The call expression to check
   * @param semantics - The reads of the checker: the call is matched by where its callee comes from, never by its name
   * @returns True if the call is a NeoSyringe config function
   */
  static isConfigCall(syntax: Syntax, node: ts.CallExpression, semantics: Semantics): boolean {
    return this.isDefineBuilderConfig(syntax, node, semantics) ||
           this.isDefinePartialConfig(syntax, node, semantics) ||
           this.isDeclareContainerTokens(syntax, node, semantics);
  }
}
