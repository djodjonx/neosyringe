import type * as ts from 'typescript';
import * as defaultTs from 'typescript';
import type { Syntax } from './compiler';
import { createSyntax } from './bindings/typescript-classic/syntax';

// The public surface of `@djodjonx/neosyringe-core/context`: one name per line of scripts/ci/lib/core-exports.json.
export {
  SUPPORTED_TYPESCRIPT,
  checkTypeScript,
  isPrerelease,
  parseVersion,
  satisfies,
  unsupportedTypeScriptMessage,
} from './typescriptSupport';

/**
 * Singleton that holds the active TypeScript instance.
 *
 * In LSP/IDE context, the IDE passes its own TypeScript module via the plugin
 * init function. Injecting it here ensures all AST operations (isCallExpression,
 * forEachChild, etc.) use the same instance that created the AST nodes — required
 * for type-guard checks to work correctly across module boundaries.
 *
 * In CLI/build-plugin context, the setter is never called and the local
 * TypeScript dependency is used as the default.
 *
 * The project root is not held here: an analysis gets it from its caller, in an `AnalysisContext`.
 *
 * @remarks
 * **Test isolation:** Call `TSContext.reset()` in `afterEach` or `afterAll` to
 * restore the default between tests. This prevents cross-test pollution when tests
 * set a custom TypeScript instance.
 */
export class TSContext {
  private static _ts: typeof ts | undefined;

  static get ts(): typeof ts {
    return this._ts ?? defaultTs;
  }

  static set ts(instance: typeof ts) {
    this._ts = instance;
  }

  /**
   * The reads on the syntax tree, over the active TypeScript module. It follows `TSContext.ts` on each call and holds nothing:
   * a caller keeps the result in a local or a field, never at module scope.
   */
  static syntax(): Syntax {
    return createSyntax(this.ts);
  }

  /**
   * Resets the singleton to its default state.
   * Clears any custom TypeScript instance.
   * Use in `afterEach` / `afterAll` blocks to prevent cross-test pollution.
   */
  static reset(): void {
    this._ts = undefined;
  }
}
