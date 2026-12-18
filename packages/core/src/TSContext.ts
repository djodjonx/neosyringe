import { AsyncLocalStorage } from 'node:async_hooks';
import type * as ts from 'typescript';
import * as defaultTs from 'typescript';

// The public surface of `@djodjonx/neosyringe-core/context`: one name per line of scripts/ci/lib/core-exports.json.
export {
  SUPPORTED_TYPESCRIPT,
  checkTypeScript,
  isPrerelease,
  parseVersion,
  satisfies,
  unsupportedTypeScriptMessage,
} from './typescriptSupport';

const projectRootStore = new AsyncLocalStorage<string>();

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
 * @remarks
 * **Test isolation:** Call `TSContext.reset()` in `afterEach` or `afterAll` to
 * restore defaults between tests. This prevents cross-test pollution when tests
 * set a custom TypeScript instance or project root.
 */
export class TSContext {
  private static _ts: typeof ts | undefined;
  private static _projectRoot: string | undefined;

  static get ts(): typeof ts {
    return this._ts ?? defaultTs;
  }

  static set ts(instance: typeof ts) {
    this._ts = instance;
  }

  /** Project root set by the caller. Undefined when nobody set one. Does not read the process cwd. */
  static get knownProjectRoot(): string | undefined {
    return projectRootStore.getStore() ?? this._projectRoot;
  }

  static get projectRoot(): string {
    return this.knownProjectRoot ?? process.cwd();
  }

  static set projectRoot(root: string) {
    this._projectRoot = root;
  }

  /** Runs `fn` with `root` visible to `projectRoot`. The setter and `reset()` stay as they are. */
  static runWithProjectRoot<T>(root: string, fn: () => T): T {
    return projectRootStore.run(root, fn);
  }

  /**
   * Resets the singleton to its default state.
   * Clears any custom TypeScript instance and project root override.
   * Use in `afterEach` / `afterAll` blocks to prevent cross-test pollution.
   */
  static reset(): void {
    this._ts = undefined;
    this._projectRoot = undefined;
  }
}
