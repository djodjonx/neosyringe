// The scope helpers of the pilot. They ask a scope for two methods only, so they work on the full and the minimal profile.
// Node-free: nothing here imports `node:*`, the same code could serve a browser entry.

// #region scope-contract
export interface ManagedScope {
  initialize(options?: { signal?: AbortSignal }): Promise<void>;
  destroy(): Promise<void>;
}
// #endregion scope-contract

export interface ScopeFactory<S extends ManagedScope> {
  createScope(): S;
}

/**
 * One unit of work in one scope: create, initialize, run, destroy. `destroy()` runs after a failed `initialize()` too.
 * A cleanup failure after a work failure is an `AggregateError` whose `cause` is the work error. The scope must not be
 * used after `work` resolves: `work` has to finish everything that reads it.
 */
export async function withScope<S extends ManagedScope, T>(
  owner: ScopeFactory<S>,
  work: (scope: S) => T | PromiseLike<T>,
): Promise<T> {
  const scope = owner.createScope();
  let result!: T;
  let failed = false;
  let workError: unknown;
  try {
    await scope.initialize();
    result = await work(scope);
  } catch (error) {
    failed = true;
    workError = error;
  }
  try {
    await scope.destroy();
  } catch (cleanupError) {
    if (failed) {
      throw new AggregateError([workError, cleanupError], 'work and cleanup failed', { cause: workError });
    }
    throw cleanupError;
  }
  if (failed) throw workError;
  return result;
}

// #region using-scope
/**
 * Same contract as `withScope`, for a unit of work that can be cancelled: the signal reaches `initialize` and `run`, and an
 * aborted signal stops the work before the scope exists or before `run` starts. `create` runs before the `try`: when it
 * throws there is no scope to close.
 */
export async function usingScope<S extends ManagedScope, T>(
  create: () => S,
  run: (scope: S, signal: AbortSignal) => T | PromiseLike<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  const scope = create();
  let value!: T;
  let failed = false;
  let failure: unknown;
  try {
    await scope.initialize({ signal });
    signal.throwIfAborted();
    value = await run(scope, signal);
  } catch (error) {
    failed = true;
    failure = error;
  }
  try {
    await scope.destroy();
  } catch (cleanup) {
    if (failed) throw new AggregateError([failure, cleanup], 'request and cleanup failed', { cause: failure });
    throw cleanup;
  }
  if (failed) throw failure;
  return value;
}
// #endregion using-scope
