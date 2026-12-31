import { defineBuilderConfig } from '@djodjonx/neosyringe';

// #region container
// -- Shared helpers --
function __neoSharedFormatToken(token: unknown): string {
    if (typeof token === 'function') return token.name || '(anonymous)';
    if (typeof token !== 'string') return String(token);
    return token.replace(/_[a-f0-9]{6,12}$/i, '');
  }
function __neoSharedInstallAsyncDispose<T extends new (...args: never[]) => { destroy: () => Promise<void> }>(ctor: T): T {
  const key = (Symbol as SymbolConstructor & { asyncDispose?: symbol }).asyncDispose;
  if (key !== undefined && !Object.prototype.hasOwnProperty.call(ctor.prototype, key)) {
    Object.defineProperty(ctor.prototype, key, { writable: true, configurable: true, value(this: { destroy: () => Promise<void> }): Promise<void> { return this.destroy(); } });
  }
  return ctor;
}

class Connection {
  static closed = 0;

  dispose(): void {
    Connection.closed += 1;
  }
}

class Repo {
  constructor(readonly connection: Connection) {}
}





type __NeoToken_e61aebddf2bf05dbbd530350<T> =
  | (abstract new (...args: never[]) => T)
  | { __brand: 'InterfaceToken'; __type: T }
  | { __brand: 'PropertyToken'; __type: T; __class: unknown; __name: string };
type __NeoValues_e61aebddf2bf05dbbd530350<T extends readonly __NeoToken_e61aebddf2bf05dbbd530350<unknown>[]> = {
  -readonly [K in keyof T]: T[K] extends __NeoToken_e61aebddf2bf05dbbd530350<infer V> ? V : never;
};
type __NeoOverrideEntry_e61aebddf2bf05dbbd530350 = readonly [__NeoToken_e61aebddf2bf05dbbd530350<unknown>, () => unknown];
type __NeoOverrideInvalid_e61aebddf2bf05dbbd530350<E> = E extends __NeoOverrideEntry_e61aebddf2bf05dbbd530350
  ? [ReturnType<E[1]>] extends [E[0] extends __NeoToken_e61aebddf2bf05dbbd530350<infer V> ? V : never] ? never : E
  : E;
type __NeoOverrideGuard_e61aebddf2bf05dbbd530350<E extends readonly __NeoOverrideEntry_e61aebddf2bf05dbbd530350[]> =
  [{ [K in keyof E]: [__NeoOverrideInvalid_e61aebddf2bf05dbbd530350<E[K]>] extends [never] ? never : K }[number]] extends [never] ? unknown : never;

class NeoServiceNotFoundError_e61aebddf2bf05dbbd530350 extends Error {
  constructor(msg: string) { super(msg); this.name = 'NeoServiceNotFoundError'; }
}

// -- Container --
class NeoContainer_e61aebddf2bf05dbbd530350 {
  static __neoInstalled?: typeof NeoContainer_e61aebddf2bf05dbbd530350;
  private instances = new Map<unknown, unknown>();
  private static readonly __neoNoListeners = new Set<(token: unknown, instance: unknown) => void>();
  private static readonly __neoNoOverrides = new Map<unknown, () => unknown>();
  private overrides: Map<unknown, () => unknown> = NeoContainer_e61aebddf2bf05dbbd530350.__neoNoOverrides;
  private resolveListeners: Set<(token: unknown, instance: unknown) => void> = NeoContainer_e61aebddf2bf05dbbd530350.__neoNoListeners;
  private _failure?: unknown;
  private _closed = false;
  private _borrowed: { add(value: object): void; has(value: unknown): boolean; delete(value: unknown): boolean } | undefined = undefined;
  private _neoBorrow(__neoHeld: unknown): void {
    if (typeof __neoHeld === 'function' || (typeof __neoHeld === 'object' && __neoHeld !== null)) {
      if (this._borrowed === undefined) this._borrowed = new WeakSet<object>();
      this._borrowed.add(__neoHeld as object);
    }
  }
  private _destroyWork?: Promise<void> | undefined;

  // -- Factories --
  

  // -- Accessors --
  
  private $a(): InstanceType<typeof Connection> {
    let __neoValue: InstanceType<typeof Connection> = this.instances.get(Connection) as InstanceType<typeof Connection>;
    if (__neoValue === undefined) {
      __neoValue = new Connection();
      this.instances.set(Connection, __neoValue);
    }
    this.notifyResolve(Connection, __neoValue);
    return __neoValue;
  }
  
  private $b(): InstanceType<typeof Repo> {
    let __neoValue: InstanceType<typeof Repo> = this.instances.get(Repo) as InstanceType<typeof Repo>;
    if (__neoValue === undefined) {
      __neoValue = new Repo(this.$a());
      this.instances.set(Repo, __neoValue);
    }
    this.notifyResolve(Repo, __neoValue);
    return __neoValue;
  }

  constructor(
    private name: string = 'NeoContainer'
  ) {}

  private _touchClosed(mark: boolean): boolean {
    if (mark) this._closed = true;
    return this._closed;
  }
  private _neoFail(code: string, detail: string, cause?: unknown): Error {
    const error = new Error(code + ': [' + this.name + '] ' + detail) as Error & { code: string; cause?: unknown };
    error.code = code;
    if (arguments.length >= 3) error.cause = cause;
    return error;
  }

  protected static __neoKeys?: Map<unknown, unknown>;

  protected static __neoKey(token: unknown): unknown {
    let __neoKeys = NeoContainer_e61aebddf2bf05dbbd530350.__neoKeys;
    if (__neoKeys === undefined) {
      const __neoList: unknown[] = ["Connection_c0ab2e01", Connection, "Repo_39a40eb8", Repo];
      __neoKeys = new Map<unknown, unknown>();
      for (let __neoI = 0; __neoI < __neoList.length; __neoI += 2) __neoKeys.set(__neoList[__neoI], __neoList[__neoI + 1]);
      if (!__neoList.includes(undefined)) NeoContainer_e61aebddf2bf05dbbd530350.__neoKeys = __neoKeys;
    }
    return __neoKeys.get(token);
  }

  public initialize(options?: { readonly signal?: { readonly aborted: boolean; readonly reason?: unknown } }): Promise<void> {
    if (this._touchClosed(false)) return Promise.reject(this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed'));
    if (this._failure !== undefined) return Promise.reject(this._failure);
    if (options?.signal?.aborted) return Promise.reject(options.signal.reason);
    return Promise.resolve();
  }

  public createScope(): NeoContainer_e61aebddf2bf05dbbd530350 {
    if (this._failure !== undefined) {
    throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
  }
  if (this._touchClosed(false)) {
    throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
  }
    return new NeoContainer_e61aebddf2bf05dbbd530350(this.name);
  }

  public override<T>(token: __NeoToken_e61aebddf2bf05dbbd530350<T>, factory: () => T): Promise<void>;
  public override(_token: unknown, _factory: () => unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public overrideMany<const E extends readonly (readonly [__NeoToken_e61aebddf2bf05dbbd530350<unknown>, () => unknown])[]>(entries: E & __NeoOverrideGuard_e61aebddf2bf05dbbd530350<E>): Promise<void>;
  public overrideMany(_entries: unknown): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  public clearOverrides(): Promise<void> {
    return Promise.reject(this._neoFail('NEO_TEST_API_DISABLED', 'test overrides are disabled'));
  }

  /**
   * Subscribes to container events — currently only 'resolve', fired with the
   * token and the resolved instance every time resolve() succeeds (whether
   * served from cache, freshly created, an override, or a parent/legacy
   * container). Returns an unsubscribe function. A listener that throws is
   * caught and ignored.
   */
  public on<K>(event: 'resolve', listener: (token: K, instance: unknown) => void): () => void;
  public on(event: 'resolve', listener: (token: unknown, instance: unknown) => void): () => void {
    if (this.resolveListeners === NeoContainer_e61aebddf2bf05dbbd530350.__neoNoListeners) this.resolveListeners = new Set();
    this.resolveListeners.add(listener);
    return () => { this.resolveListeners.delete(listener); };
  }

  private notifyResolve(token: unknown, instance: unknown): void {
    if (this.resolveListeners.size === 0) return;
    for (const listener of this.resolveListeners) {
      try {
        listener(token, instance);
      } catch {
        // A listener's own bug must never break the resolution it's observing.
      }
    }
  }

  public resolve<T>(token: __NeoToken_e61aebddf2bf05dbbd530350<T>): T;
  public resolve(token: unknown): unknown;
  public resolve(token: unknown): unknown {
    return this._resolveInternal(token);
  }

  private _resolveInternal<T>(token: unknown): T;
  private _resolveInternal(token: unknown): unknown {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    
    if (token === Connection) return this.$a();
    if (token === Repo) return this.$b();
    const __neoPrimary = NeoContainer_e61aebddf2bf05dbbd530350.__neoKey(token);
    if (__neoPrimary !== undefined) return this._resolveInternal(__neoPrimary);
    throw new NeoServiceNotFoundError_e61aebddf2bf05dbbd530350(`[${this.name}] Service not found or token not registered: ${__neoSharedFormatToken(token)}`);
  }

  public async destroy(): Promise<void> {
    if (this._destroyWork) return this._destroyWork;
    if (this._touchClosed(false)) return Promise.resolve();
    this._touchClosed(true);
    const __neoRun = this._runDestroy();
    this._destroyWork = __neoRun;
    try {
      await __neoRun;
    } finally {
      this._destroyWork = undefined;
    }
  }

  private async _runDestroy(): Promise<void> {
    const __neoSeen = new Set();
    const __neoErrors: unknown[] = [];
    const __neoLost: unknown[] = [];
    let __neoK: unknown;
    const __neoPending: unknown[] = [];
    try { const __neoG = this._neoTake(__neoK = Connection, __neoSeen); if (__neoG !== __neoSeen) { const __neoInst = __neoG as { dispose(): unknown }; const __neoR = __neoInst.dispose(); if (__neoR) this._neoPend(__neoR, __neoPending, __neoK); } } catch (__neoE) { this._neoMiss(__neoErrors, __neoLost, __neoE, __neoK); }
    for (const __neoPendingItem of __neoPending) { const [__neoHeld, __neoKey] = __neoPendingItem as [unknown, unknown]; try { await __neoHeld; } catch (__neoDisposeError) { this._neoMiss(__neoErrors, __neoLost, __neoDisposeError, __neoKey); } }
    this.instances.clear();
    this.overrides.clear();
    this.resolveListeners.clear();
    if (__neoErrors.length > 0) { const __neoDisposeFailure = new AggregateError(__neoErrors, '[' + this.name + '] disposal failed: ' + __neoLost.map(__neoSharedFormatToken).join(', ')); throw __neoDisposeFailure; }
  }

  private _neoMiss(__neoErrors: unknown[], __neoLost: unknown[], __neoError: unknown, __neoKey: unknown): void { __neoErrors.push(__neoError); __neoLost.push(__neoKey); }
  private _neoTake(__neoKey: unknown, __neoSeen: Set<unknown>): unknown {
    const __neoInst = this.instances.get(__neoKey);
    if (__neoInst === undefined && !this.instances.has(__neoKey)) return __neoSeen;
    if (__neoInst != null) {
      const __neoN = __neoSeen.size;
      if (this._borrowed?.has(__neoInst) || __neoSeen.add(__neoInst).size === __neoN) return __neoSeen;
    }
    return __neoInst;
  }

  private _neoPend(__neoResult: unknown, __neoPending: unknown[], __neoKey: unknown): void {
    if (__neoResult && typeof (__neoResult as { then?: unknown }).then === 'function') {
      const __neoHeld = Promise.resolve(__neoResult);
      void __neoHeld.then(undefined, () => {});
      __neoPending.push([__neoHeld, __neoKey]);
    }
  }

  public resolveAll<T>(token: __NeoToken_e61aebddf2bf05dbbd530350<T>): T[];
  public resolveAll(token: unknown): unknown[];
  public resolveAll(token: unknown): unknown[] {
    return this._resolveAllInternal(token);
  }

  public resolveMany<const T extends readonly __NeoToken_e61aebddf2bf05dbbd530350<unknown>[]>(tokens: T): __NeoValues_e61aebddf2bf05dbbd530350<T>;
  public resolveMany(tokens: readonly __NeoToken_e61aebddf2bf05dbbd530350<unknown>[]): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    const __neoTokens = [...tokens];
    const __neoValues: unknown[] = [];
    for (const __neoToken of __neoTokens) __neoValues.push(this.resolve(__neoToken));
    return __neoValues;
  }

  private _resolveAllInternal<T>(token: unknown): T[];
  private _resolveAllInternal(token: unknown): unknown[] {
    if (this._failure !== undefined) throw this._neoFail('NEO_CONTAINER_FAILED', 'container initialization failed', this._failure);
    if (this._touchClosed(false)) throw this._neoFail('NEO_CONTAINER_DESTROYED', 'container is destroyed');
    
    return [];
  }

  // Debug data stripped at build time (see the plugin's `debug` option)
  public get _graph() { return []; }
  public get _dependencyGraph() { return []; }
}
type NeoContainer_e61aebddf2bf05dbbd530350AsyncDisposal = SymbolConstructor extends { readonly asyncDispose: infer K extends symbol } ? { [P in K]: () => Promise<void> } : Record<never, never>;
interface NeoContainer_e61aebddf2bf05dbbd530350 extends NeoContainer_e61aebddf2bf05dbbd530350AsyncDisposal {}

export const container = /* @__PURE__ */ new (NeoContainer_e61aebddf2bf05dbbd530350.__neoInstalled ??= __neoSharedInstallAsyncDispose(NeoContainer_e61aebddf2bf05dbbd530350))("ScopedApp");
// #endregion container

// One scope per unit of work: same recipes, empty caches, no copied instances.
export async function run() {
  // #region use
  const scope = container.createScope();
  await scope.initialize(); // only needed when the graph has async work
  const a = scope.resolve(Repo);
  // #endregion use
  const first = scope;
  const second = container.createScope();
  const b = second.resolve(Repo);
  const isolated = a !== b && a.connection !== b.connection;
  const stable = first.resolve(Repo) === a;

  await first.destroy();
  const closedAfterFirst = Connection.closed;
  await first.destroy();
  const closedAfterSecondCall = Connection.closed;

  let afterDestroy = 'no error';
  try {
    first.resolve(Repo);
  } catch (error) {
    afterDestroy = error instanceof Error ? error.message : String(error);
  }

  await second.destroy();
  await container.destroy();
  return { isolated, stable, closedAfterFirst, closedAfterSecondCall, afterDestroy, closedTotal: Connection.closed };
}
