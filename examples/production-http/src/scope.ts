// Stub for the red run: the exact signatures of scope.ts, no behaviour.

// #region scope-contract
export interface ManagedScope {
  initialize(options?: { signal?: AbortSignal }): Promise<void>;
  destroy(): Promise<void>;
}
// #endregion scope-contract

export interface ScopeFactory<S extends ManagedScope> {
  createScope(): S;
}

export function withScope<S extends ManagedScope, T>(
  _owner: ScopeFactory<S>,
  _work: (scope: S) => T | PromiseLike<T>,
): Promise<T> {
  return Promise.resolve(undefined as T);
}

// #region using-scope
export function usingScope<S extends ManagedScope, T>(
  _create: () => S,
  _run: (scope: S, signal: AbortSignal) => T | PromiseLike<T>,
  _signal: AbortSignal,
): Promise<T> {
  return Promise.resolve(undefined as T);
}
// #endregion using-scope
